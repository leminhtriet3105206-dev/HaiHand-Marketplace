// ============================================================================
// Cụm chức năng: Quản trị (admin)
// Product Analytics tính TRỰC TIẾP từ dữ liệu thật: analytics_events (bỏ synthetic),
// orders, posts, users. Không còn đọc các bảng analytics_* do pipeline Python ghi sẵn.
// Dữ liệu được đọc bằng find() có projection rồi tổng hợp trong Node, kèm cache ngắn.
// ============================================================================
const mongoose = require('mongoose');

const VN_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 86400000;
const SESSION_GAP_MS = 30 * 60 * 1000;
const SEARCH_CLICK_WINDOW_MS = 30 * 60 * 1000;
const MAX_EVENTS = Math.max(1000, Number(process.env.ANALYTICS_MAX_EVENTS) || 300000);

const FUNNEL_STEPS = [
  { key: 'product_view', label: 'Xem sản phẩm' },
  { key: 'add_to_cart', label: 'Thêm vào giỏ' },
  { key: 'checkout_start', label: 'Bắt đầu thanh toán' },
  { key: 'order_placed', label: 'Đặt hàng' },
  { key: 'payment_success', label: 'Thanh toán thành công' },
];

const EVENT_LABELS = {
  page_view: 'Xem trang',
  product_view: 'Xem sản phẩm',
  product_impression: 'Hiển thị sản phẩm',
  search: 'Tìm kiếm',
  search_result_click: 'Bấm kết quả tìm kiếm',
  filter_apply: 'Lọc danh sách',
  add_to_cart: 'Thêm vào giỏ',
  remove_from_cart: 'Bỏ khỏi giỏ',
  favorite_add: 'Yêu thích',
  favorite_remove: 'Bỏ yêu thích',
  follow_shop: 'Theo dõi shop',
  unfollow_shop: 'Bỏ theo dõi shop',
  chat_start: 'Bắt đầu chat',
  checkout_start: 'Bắt đầu thanh toán',
  payment_method_select: 'Chọn phương thức thanh toán',
  signup: 'Đăng ký',
  order_placed: 'Đặt hàng',
  payment_success: 'Thanh toán thành công',
  payment_failed: 'Thanh toán thất bại',
  order_cancelled: 'Hủy đơn',
  seller_applied: 'Đăng ký bán hàng',
  product_created: 'Đăng sản phẩm',
};

const RFM_LABELS = ['Champions', 'Khách trung thành', 'Tiềm năng', 'Mới', 'Có nguy cơ rời bỏ', 'Ngủ đông/Đã mất'];

// ---------------------------------------------------------------------------
// Ngày giờ (mọi tổng hợp theo ngày/giờ dùng Asia/Ho_Chi_Minh)
// ---------------------------------------------------------------------------
function vnDateKey(date) {
  return new Date(new Date(date).getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

function vnDayStart(dateKey) {
  return new Date(`${dateKey}T00:00:00+07:00`);
}

/** weekday: 0 = Thứ 2 ... 6 = Chủ nhật (khớp lưới heatmap của trang admin) */
function vnWeekdayHour(date) {
  const d = new Date(new Date(date).getTime() + VN_OFFSET_MS);
  return { weekday: (d.getUTCDay() + 6) % 7, hour: d.getUTCHours() };
}

function vnWeekStart(date) {
  const key = vnDateKey(date);
  const { weekday } = vnWeekdayHour(date);
  return new Date(vnDayStart(key).getTime() - weekday * DAY_MS);
}

function listDateKeys(fromKey, toKey) {
  const out = [];
  for (let t = vnDayStart(fromKey).getTime(); t <= vnDayStart(toKey).getTime(); t += DAY_MS) {
    out.push(vnDateKey(new Date(t)));
  }
  return out;
}

/** Khoảng [start, end) theo giờ VN cho from..to (bao gồm cả ngày `to`) + kỳ trước cùng độ dài. */
function resolveRange({ from, to }) {
  const start = vnDayStart(from);
  const end = new Date(vnDayStart(to).getTime() + DAY_MS);
  const lengthMs = end - start;
  const prevStart = new Date(start.getTime() - lengthMs);
  const prevFrom = vnDateKey(prevStart);
  const prevTo = vnDateKey(new Date(start.getTime() - DAY_MS));
  return { from, to, start, end, prevStart, prevEnd: start, prevFrom, prevTo, days: Math.round(lengthMs / DAY_MS) };
}

// ---------------------------------------------------------------------------
// Tiện ích
// ---------------------------------------------------------------------------
const round = (n, d = 2) => Number((Number(n) || 0).toFixed(d));
const pct = (num, den, d = 2) => (den > 0 ? round((num / den) * 100, d) : 0);
const idStr = (v) => (v === null || v === undefined || v === '' ? '' : String(v));

function delta(current, previous) {
  if (!previous) return current ? null : 0; // null = kỳ trước bằng 0, không tính được %
  return round(((current - previous) / previous) * 100, 1);
}

function getInternalHosts() {
  const hosts = new Set(['localhost', '127.0.0.1']);
  const raw = [
    'https://hai-hand.vercel.app',
    'https://haihand-marketplace.vercel.app',
    ...(process.env.CORS_ORIGINS || '').split(','),
    ...(process.env.FRONTEND_URL || '').split(','),
  ];
  for (const r of raw) {
    try {
      if (r.trim()) hosts.add(new URL(r.trim()).hostname.toLowerCase());
    } catch {
      /* bỏ qua */
    }
  }
  return hosts;
}

const SOURCE_ALIASES = { fb: 'facebook', 'fb.me': 'facebook', 'fb.com': 'facebook', 'm.me': 'facebook', messenger: 'facebook', instagram: 'facebook' };

/** direct | google | facebook | zalo | other (giống analytics/sessions.py; domain nội bộ = direct) */
function normalizeSource(raw, internalHosts = getInternalHosts()) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || ['direct', 'none', 'null', '(direct)'].includes(s)) return 'direct';
  let host = s.replace(/^[a-z]+:\/\//, '').split('/')[0].split('?')[0].split(':')[0];
  if (internalHosts.has(host) || host.endsWith('.vercel.app') || host.endsWith('.onrender.com')) return 'direct';
  host = host.replace(/^(www|m|l|lm|mobile)\./, '');
  if (SOURCE_ALIASES[host]) return SOURCE_ALIASES[host];
  for (const name of ['google', 'facebook', 'zalo']) {
    if (host === name || host.startsWith(`${name}.`) || `.${host}.`.includes(`.${name}.`)) return name;
  }
  return 'other';
}

function normalizeDevice(raw) {
  return ['mobile', 'tablet', 'desktop'].includes(raw) ? raw : 'other';
}

function normalizeQuery(q) {
  return String(q || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 100);
}

function maskEmail(email) {
  if (!email || typeof email !== 'string') return 'Ẩn danh';
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  return `${parts[0].slice(0, 1) || '*'}***@${parts[1]}`;
}

function toObjectIds(ids) {
  return [...new Set(ids.map(idStr))]
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));
}

function orderBuyer(o) {
  return idStr(o.buyer || o.buyerId);
}

function isCancelled(o) {
  return String(o.status || '').toLowerCase() === 'cancelled';
}

function orderLines(o) {
  if (Array.isArray(o.orderItems) && o.orderItems.length) {
    return o.orderItems.map((it) => ({
      productId: idStr(it.productId),
      quantity: Math.max(1, Number(it.quantity) || 1),
      revenue: (Number(it.price) || 0) * Math.max(1, Number(it.quantity) || 1),
    }));
  }
  if (Array.isArray(o.items)) {
    return o.items.map((id) => ({ productId: idStr(id), quantity: 1, revenue: 0 }));
  }
  return [];
}

// ---------------------------------------------------------------------------
// Dựng phiên từ sự kiện
// ---------------------------------------------------------------------------
function buildActorResolver(events) {
  const anonToUser = new Map();
  for (const ev of events) {
    if (ev.userId && ev.anonymousId && !anonToUser.has(ev.anonymousId)) {
      anonToUser.set(ev.anonymousId, idStr(ev.userId));
    }
  }
  return (ev) => {
    if (ev.userId) return `u:${idStr(ev.userId)}`;
    const linked = anonToUser.get(ev.anonymousId);
    return linked ? `u:${linked}` : `a:${ev.anonymousId || 'unknown'}`;
  };
}

/**
 * Gán mỗi sự kiện vào một phiên: dùng sessionId của client; nếu thiếu/'unknown' (sự kiện server
 * không kèm header) thì cắt phiên theo anonymousId với khoảng nghỉ 30 phút.
 * Thiết bị lấy từ sự kiện client đầu tiên; nguồn lấy từ page_view đầu tiên.
 */
function buildSessions(events, actorOf, internalHosts = getInternalHosts()) {
  const sessions = new Map();
  const auto = new Map();
  for (const ev of events) {
    const ts = new Date(ev.ts).getTime();
    let sid = ev.sessionId;
    if (!sid || sid === 'unknown') {
      const key = ev.anonymousId || actorOf(ev);
      const st = auto.get(key);
      if (st && ts - st.last <= SESSION_GAP_MS) {
        st.last = ts;
        sid = st.sid;
      } else {
        sid = `${key}_auto_${ts}`;
        auto.set(key, { sid, last: ts });
      }
    }
    ev._sid = sid;
    ev._actor = actorOf(ev);
    let s = sessions.get(sid);
    if (!s) {
      s = { id: sid, start: ts, end: ts, actor: ev._actor, userId: null, pageViews: 0, interactions: 0, count: 0, names: new Set(), device: null, source: null, landing: null, events: [] };
      sessions.set(sid, s);
    }
    s.end = Math.max(s.end, ts);
    s.count += 1;
    s.names.add(ev.name);
    s.events.push(ev);
    if (ev.userId) {
      s.userId = idStr(ev.userId);
      s.actor = `u:${s.userId}`;
    }
    const ctx = ev.context || {};
    const isClient = ctx.area !== 'server';
    if (isClient && !s.device) s.device = normalizeDevice(ctx.device);
    if (ev.name === 'page_view') {
      s.pageViews += 1;
      const props = ev.props || {};
      if (!s.landing) s.landing = props.path || ctx.path || '/';
      if (s.source === null) s.source = normalizeSource(props.utm_source || props.referrer, internalHosts);
    } else if (isClient && ev.name !== 'product_impression') {
      s.interactions += 1;
    }
  }
  for (const s of sessions.values()) {
    if (!s.device) s.device = 'other';
    if (!s.source) s.source = 'direct';
  }
  return sessions;
}

function filterSessions(sessions, { device = 'all', source = 'all' } = {}) {
  return [...sessions.values()].filter(
    (s) => (device === 'all' || s.device === device) && (source === 'all' || s.source === source)
  );
}

function inRange(ts, start, end) {
  const t = new Date(ts).getTime();
  return t >= start.getTime() && t < end.getTime();
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------
function createProductAnalyticsService({ getCollection, now = () => new Date(), cacheTtlMs = 30000 } = {}) {
  const col = typeof getCollection === 'function' ? getCollection : (name) => mongoose.connection.collection(name);
  const cache = new Map();

  async function cached(key, ttl, fn, { bypass = false } = {}) {
    const hit = cache.get(key);
    const t = Date.now();
    if (!bypass && hit && t - hit.at < ttl) return hit.value;
    const value = await fn();
    cache.set(key, { at: t, value });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    return value;
  }

  async function fetchEvents(start, end, names) {
    const filter = { ts: { $gte: start, $lt: end }, synthetic: { $ne: true } };
    if (names) filter.name = { $in: names };
    const docs = await col('analytics_events')
      .find(filter, { projection: { _id: 0, name: 1, ts: 1, anonymousId: 1, sessionId: 1, userId: 1, props: 1, context: 1 } })
      .sort({ ts: 1 })
      .limit(MAX_EVENTS + 1)
      .toArray();
    const truncated = docs.length > MAX_EVENTS;
    if (truncated) docs.length = MAX_EVENTS;
    return { events: docs, truncated };
  }

  async function fetchOrders(filter) {
    return col('orders')
      .find(filter, {
        projection: { buyer: 1, buyerId: 1, sellerId: 1, seller: 1, totalPrice: 1, platformFee: 1, status: 1, paymentStatus: 1, paymentMethod: 1, orderItems: 1, items: 1, createdAt: 1 },
      })
      .toArray();
  }

  async function countDocs(name, filter) {
    try {
      return await col(name).countDocuments(filter);
    } catch {
      return 0;
    }
  }

  /** Người mua đã có đơn trước `before` (để phân biệt khách mới / quay lại). */
  async function buyersWithOrdersBefore(buyerIds, before) {
    const ids = toObjectIds(buyerIds);
    if (!ids.length) return new Set();
    const docs = await col('orders')
      .find({ createdAt: { $lt: before }, $or: [{ buyer: { $in: ids } }, { buyerId: { $in: ids } }] }, { projection: { buyer: 1, buyerId: 1 } })
      .toArray();
    return new Set(docs.map(orderBuyer));
  }

  async function loadPosts(ids) {
    const oids = toObjectIds(ids);
    if (!oids.length) return new Map();
    const docs = await col('posts')
      .find({ _id: { $in: oids } }, { projection: { title: 1, name: 1, category: 1, price: 1, images: 1, image: 1, status: 1 } })
      .toArray();
    return new Map(docs.map((p) => [idStr(p._id), p]));
  }

  // ---------------- Tổng quan ----------------
  function trafficKpis(events, sessions, range) {
    const pageViews = sessions.reduce((s, x) => s + x.pageViews, 0);
    const withPv = sessions.filter((s) => s.pageViews > 0);
    const bounced = withPv.filter((s) => s.pageViews === 1 && s.interactions === 0).length;
    const engaged = sessions.filter((s) => s.count > 1);
    const avgDurationSec = engaged.length
      ? Math.round(engaged.reduce((t, s) => t + (s.end - s.start), 0) / engaged.length / 1000)
      : 0;
    const viewSessions = sessions.filter((s) => s.names.has('product_view')).length;
    const orderSessions = sessions.filter((s) => s.names.has('order_placed')).length;

    const dayActors = new Map();
    for (const ev of events) {
      const k = vnDateKey(ev.ts);
      if (!dayActors.has(k)) dayActors.set(k, new Set());
      dayActors.get(k).add(ev._actor);
    }
    const dayKeys = listDateKeys(range.from, range.to);
    const avgDau = dayKeys.length
      ? Math.round(dayKeys.reduce((t, k) => t + (dayActors.get(k)?.size || 0), 0) / dayKeys.length)
      : 0;
    const visitors = new Set(events.map((e) => e._actor));
    return {
      avgDau,
      visitors: visitors.size,
      loggedInVisitors: [...visitors].filter((a) => a.startsWith('u:')).length,
      totalSessions: sessions.length,
      pageViews,
      pagesPerSession: sessions.length ? round(pageViews / sessions.length) : 0,
      avgDurationSec,
      bounceRate: pct(bounced, withPv.length),
      conversionRate: pct(orderSessions, viewSessions),
    };
  }

  function businessKpis(orders, signups, newListings) {
    const valid = orders.filter((o) => !isCancelled(o));
    const gmv = valid.reduce((t, o) => t + (Number(o.totalPrice) || 0), 0);
    const buyers = new Set(valid.map(orderBuyer).filter(Boolean));
    return {
      orders: valid.length,
      cancelledOrders: orders.length - valid.length,
      cancelRate: pct(orders.length - valid.length, orders.length),
      gmv: Math.round(gmv),
      platformFee: Math.round(valid.reduce((t, o) => t + (Number(o.platformFee) || 0), 0)),
      aov: valid.length ? Math.round(gmv / valid.length) : 0,
      buyers: buyers.size,
      paidOrders: valid.filter((o) => ['escrow', 'released'].includes(o.paymentStatus)).length,
      signups,
      newListings,
    };
  }

  async function overview(params) {
    const range = resolveRange(params);
    const mauStart = new Date(range.end.getTime() - 30 * DAY_MS);
    const fetchStart = new Date(Math.min(range.prevStart.getTime(), mauStart.getTime()));
    const [{ events: allEvents, truncated }, orders, signups, prevSignups, listings, prevListings] = await Promise.all([
      fetchEvents(fetchStart, range.end),
      fetchOrders({ createdAt: { $gte: range.prevStart, $lt: range.end } }),
      countDocs('users', { createdAt: { $gte: range.start, $lt: range.end } }),
      countDocs('users', { createdAt: { $gte: range.prevStart, $lt: range.prevEnd } }),
      countDocs('posts', { createdAt: { $gte: range.start, $lt: range.end } }),
      countDocs('posts', { createdAt: { $gte: range.prevStart, $lt: range.prevEnd } }),
    ]);

    const actorOf = buildActorResolver(allEvents);
    const sessionsAll = buildSessions(allEvents, actorOf);
    const filt = { device: params.device, source: params.source };
    const keep = new Set(filterSessions(sessionsAll, filt).map((s) => s.id));
    const events = allEvents.filter((e) => keep.has(e._sid));

    const curEvents = events.filter((e) => inRange(e.ts, range.start, range.end));
    const prevEvents = events.filter((e) => inRange(e.ts, range.prevStart, range.prevEnd));
    const sessionsIn = (evs) => {
      const ids = new Set(evs.map((e) => e._sid));
      return [...ids].map((id) => sessionsAll.get(id));
    };
    const curSessions = sessionsIn(curEvents).filter((s) => inRange(s.start, range.start, range.end));
    const prevSessions = sessionsIn(prevEvents).filter((s) => inRange(s.start, range.prevStart, range.prevEnd));

    const cur = trafficKpis(curEvents, curSessions, range);
    const prev = trafficKpis(prevEvents, prevSessions, { from: range.prevFrom, to: range.prevTo });
    const mau = new Set(events.filter((e) => inRange(e.ts, mauStart, range.end)).map((e) => e._actor)).size;

    const curOrders = orders.filter((o) => inRange(o.createdAt, range.start, range.end));
    const prevOrders = orders.filter((o) => inRange(o.createdAt, range.prevStart, range.prevEnd));
    const biz = businessKpis(curOrders, signups, listings);
    const prevBiz = businessKpis(prevOrders, prevSignups, prevListings);

    // Chuỗi theo ngày
    const byDay = new Map(listDateKeys(range.from, range.to).map((k) => [k, { date: k, actors: new Set(), logged: new Set(), sessions: 0, pageViews: 0, orders: 0, gmv: 0 }]));
    for (const ev of curEvents) {
      const d = byDay.get(vnDateKey(ev.ts));
      if (!d) continue;
      d.actors.add(ev._actor);
      if (ev._actor.startsWith('u:')) d.logged.add(ev._actor);
      if (ev.name === 'page_view') d.pageViews += 1;
    }
    for (const s of curSessions) {
      const d = byDay.get(vnDateKey(s.start));
      if (d) d.sessions += 1;
    }
    for (const o of curOrders) {
      if (isCancelled(o)) continue;
      const d = byDay.get(vnDateKey(o.createdAt));
      if (d) {
        d.orders += 1;
        d.gmv += Number(o.totalPrice) || 0;
      }
    }
    const dailySeries = [...byDay.values()].map((d) => ({
      date: d.date,
      dau: d.actors.size,
      loggedInDau: d.logged.size,
      anonymousDau: d.actors.size - d.logged.size,
      sessions: d.sessions,
      pageViews: d.pageViews,
      orders: d.orders,
      gmv: Math.round(d.gmv),
    }));

    const countBy = (list, keyFn) => {
      const m = new Map();
      for (const x of list) m.set(keyFn(x), (m.get(keyFn(x)) || 0) + 1);
      return [...m.entries()].map(([key, sessions]) => ({ key, sessions })).sort((a, b) => b.sessions - a.sessions);
    };
    const heat = new Map();
    for (const s of curSessions) {
      const { weekday, hour } = vnWeekdayHour(s.start);
      heat.set(`${weekday}-${hour}`, (heat.get(`${weekday}-${hour}`) || 0) + 1);
    }
    const landing = new Map();
    for (const s of curSessions) {
      if (!s.landing) continue;
      const l = landing.get(s.landing) || { path: s.landing, sessions: 0, bounces: 0 };
      l.sessions += 1;
      if (s.pageViews === 1 && s.interactions === 0) l.bounces += 1;
      landing.set(s.landing, l);
    }
    const landingPages = [...landing.values()]
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 10)
      .map((l) => ({ ...l, bounceRate: pct(l.bounces, l.sessions) }));

    const kpis = { ...cur, latestMau: mau, ...biz };
    const previous = { ...prev, ...prevBiz };
    const deltas = {};
    for (const k of ['avgDau', 'visitors', 'totalSessions', 'pagesPerSession', 'avgDurationSec', 'bounceRate', 'conversionRate', 'orders', 'gmv', 'aov', 'buyers', 'signups', 'newListings', 'cancelRate', 'platformFee']) {
      deltas[k] = delta(kpis[k], previous[k]);
    }

    const suggestions = [];
    if (cur.totalSessions === 0) {
      suggestions.push('Chưa ghi nhận phiên truy cập nào trong kỳ. Sự kiện chỉ được ghi khi khách bấm đồng ý theo dõi trên web, hãy kiểm tra banner đồng ý cookie.');
    }
    if (cur.bounceRate > 55) suggestions.push(`Tỷ lệ thoát ${cur.bounceRate}% (>55%): xem lại tốc độ tải và nội dung màn hình đầu của các trang vào nhiều nhất.`);
    const mobile = curSessions.filter((s) => s.device === 'mobile').length;
    if (curSessions.length >= 20 && mobile / curSessions.length >= 0.55) {
      suggestions.push(`Mobile chiếm ${Math.round((mobile / curSessions.length) * 100)}% phiên: ưu tiên kiểm tra nút Mua ngay và giỏ hàng trên di động.`);
    }
    if (deltas.gmv !== null && deltas.gmv <= -20 && prevBiz.gmv > 0) suggestions.push(`GMV giảm ${Math.abs(deltas.gmv)}% so với kỳ trước.`);

    return {
      range: { from: range.from, to: range.to, days: range.days },
      previousRange: { from: range.prevFrom, to: range.prevTo },
      truncated,
      kpis,
      previous,
      deltas,
      dailySeries,
      devices: countBy(curSessions, (s) => s.device),
      sources: countBy(curSessions, (s) => s.source),
      heatmap: [...heat.entries()].map(([k, sessions]) => {
        const [weekday, hour] = k.split('-').map(Number);
        return { weekday, hour, sessions };
      }),
      landingPages,
      suggestions,
    };
  }

  // ---------------- Phễu ----------------
  function funnelCounts(sessions) {
    const counts = FUNNEL_STEPS.map(() => 0);
    let cart = 0;
    let abandoned = 0;
    for (const s of sessions) {
      for (let i = 0; i < FUNNEL_STEPS.length; i += 1) {
        if (!s.names.has(FUNNEL_STEPS[i].key)) break;
        counts[i] += 1;
      }
      if (s.names.has('add_to_cart')) {
        cart += 1;
        if (!s.names.has('order_placed')) abandoned += 1;
      }
    }
    return { counts, cart, abandoned };
  }

  async function funnel(params) {
    const range = resolveRange(params);
    const [{ events, truncated }, { events: prevEvents }] = await Promise.all([
      fetchEvents(range.start, range.end),
      fetchEvents(range.prevStart, range.prevEnd, [...FUNNEL_STEPS.map((s) => s.key), 'page_view']),
    ]);
    const sessionsAll = [...buildSessions(events, buildActorResolver(events)).values()];
    const prevAll = [...buildSessions(prevEvents, buildActorResolver(prevEvents)).values()];
    const filt = { device: params.device, source: params.source };
    const pick = (list) => list.filter((s) => (filt.device === 'all' || s.device === filt.device) && (filt.source === 'all' || s.source === filt.source));

    const { counts, cart, abandoned } = funnelCounts(pick(sessionsAll));
    const prevCounts = funnelCounts(pick(prevAll)).counts;
    const first = counts[0];
    let biggestDropStep = null;
    let biggestDropPct = 0;
    const steps = FUNNEL_STEPS.map((st, i) => {
      const prevStep = i > 0 ? counts[i - 1] : counts[i];
      const dropPct = i > 0 && prevStep > 0 ? round(100 - (counts[i] / prevStep) * 100) : 0;
      if (i > 0 && dropPct > biggestDropPct) {
        biggestDropPct = dropPct;
        biggestDropStep = st.label;
      }
      return {
        ...st,
        sessions: counts[i],
        previousSessions: prevCounts[i],
        pctFromPrev: pct(counts[i], prevStep),
        pctFromStart: pct(counts[i], first),
        dropPct,
      };
    });

    const comparison = [];
    for (const [dim, values] of [['device', ['mobile', 'desktop', 'tablet']], ['source', ['direct', 'google', 'facebook', 'zalo', 'other']]]) {
      for (const v of values) {
        const c = funnelCounts(sessionsAll.filter((s) => s[dim] === v)).counts;
        if (!c[0] && !c[1]) continue;
        comparison.push({ segment: `${dim}:${v}`, views: c[0], addToCart: c[1], checkout: c[2], orders: c[3], paid: c[4], conversionRate: pct(c[3], c[0]) });
      }
    }

    const cartAbandonmentRate = pct(abandoned, cart);
    const suggestions = [];
    if (biggestDropStep) suggestions.push(`Rơi nhiều nhất ở bước "${biggestDropStep}" (${biggestDropPct}%): kiểm tra UX, phí vận chuyển hoặc thông tin ở bước này.`);
    if (cart >= 5 && cartAbandonmentRate > 65) suggestions.push(`Tỷ lệ bỏ giỏ ${cartAbandonmentRate}%: cân nhắc nhắc giỏ hàng hoặc ưu đãi phí ship.`);

    return {
      range: { from: range.from, to: range.to, days: range.days },
      previousRange: { from: range.prevFrom, to: range.prevTo },
      segment: filt.device !== 'all' ? `device:${filt.device}` : filt.source !== 'all' ? `source:${filt.source}` : 'all',
      truncated,
      steps,
      overallConversion: pct(counts[3], first),
      previousConversion: pct(prevCounts[3], prevCounts[0]),
      biggestDropStep,
      biggestDropPct,
      cartSessions: cart,
      abandonedCartSessions: abandoned,
      cartAbandonmentRate,
      comparison,
      suggestions,
    };
  }

  // ---------------- Sản phẩm ----------------
  const PRODUCT_SORTS = new Set(['views', 'viewers', 'addToCart', 'cartRate', 'conversion', 'favorites', 'orders', 'units', 'revenue']);

  async function products(params) {
    const range = resolveRange(params);
    const names = ['product_view', 'add_to_cart', 'remove_from_cart', 'favorite_add', 'chat_start', 'page_view'];
    const [{ events, truncated }, orders] = await Promise.all([
      fetchEvents(range.start, range.end, names),
      fetchOrders({ createdAt: { $gte: range.start, $lt: range.end } }),
    ]);
    const actorOf = buildActorResolver(events);
    const sessions = buildSessions(events, actorOf);
    const keep = new Set(filterSessions(sessions, params).map((s) => s.id));

    const map = new Map();
    const get = (pid) => {
      if (!map.has(pid)) map.set(pid, { productId: pid, views: 0, viewerSet: new Set(), addToCart: 0, removeFromCart: 0, favorites: 0, chats: 0, orders: 0, units: 0, revenue: 0, eventCategory: '' });
      return map.get(pid);
    };
    for (const ev of events) {
      if (!keep.has(ev._sid)) continue;
      const pid = idStr(ev.props?.productId);
      if (!pid) continue;
      const p = get(pid);
      if (ev.name === 'product_view') {
        p.views += 1;
        p.viewerSet.add(ev._actor);
        if (ev.props.category && !p.eventCategory) p.eventCategory = ev.props.category;
      } else if (ev.name === 'add_to_cart') p.addToCart += 1;
      else if (ev.name === 'remove_from_cart') p.removeFromCart += 1;
      else if (ev.name === 'favorite_add') p.favorites += 1;
      else if (ev.name === 'chat_start') p.chats += 1;
    }
    for (const o of orders) {
      if (isCancelled(o)) continue;
      const seen = new Set();
      for (const line of orderLines(o)) {
        if (!line.productId) continue;
        const p = get(line.productId);
        if (!seen.has(line.productId)) {
          p.orders += 1;
          seen.add(line.productId);
        }
        p.units += line.quantity;
        p.revenue += line.revenue;
      }
    }

    const posts = await loadPosts([...map.keys()]);
    const rows = [...map.values()].map((p) => {
      const post = posts.get(p.productId);
      const viewers = p.viewerSet.size;
      return {
        productId: p.productId,
        title: post ? post.title || post.name || 'Sản phẩm' : '(Đã xóa hoặc không tìm thấy)',
        category: (post && post.category) || p.eventCategory || 'Khác',
        price: post ? Number(post.price) || 0 : 0,
        image: post ? (Array.isArray(post.images) && post.images[0]) || post.image || '' : '',
        status: post ? post.status || '' : 'missing',
        views: p.views,
        viewers,
        addToCart: p.addToCart,
        removeFromCart: p.removeFromCart,
        favorites: p.favorites,
        chats: p.chats,
        orders: p.orders,
        units: p.units,
        revenue: Math.round(p.revenue),
        cartRate: p.views ? round(Math.min(1, p.addToCart / p.views), 4) : 0,
        conversion: viewers ? round(Math.min(1, p.orders / viewers), 4) : 0,
      };
    });

    const totalViewers = rows.reduce((t, r) => t + r.viewers, 0);
    const totalOrdersFromViewed = rows.filter((r) => r.viewers > 0).reduce((t, r) => t + r.orders, 0);
    const avgConv = totalViewers ? totalOrdersFromViewed / totalViewers : 0;
    const viewed = rows.filter((r) => r.views > 0).map((r) => r.views).sort((a, b) => a - b);
    const q = (p) => (viewed.length ? viewed[Math.min(viewed.length - 1, Math.floor(p * viewed.length))] : 0);
    const p75 = q(0.75);
    const median = q(0.5);
    const highViewLowBuy = rows
      .filter((r) => r.views >= Math.max(10, p75) && r.conversion < avgConv / 2)
      .sort((a, b) => b.views - a.views)
      .slice(0, 10);
    const potentialProducts = rows
      .filter((r) => r.orders >= 1 && r.viewers > 0 && r.views <= median && r.conversion >= avgConv * 1.5)
      .sort((a, b) => b.conversion - a.conversion)
      .slice(0, 10);

    const cats = new Map();
    for (const r of rows) {
      const c = cats.get(r.category) || { category: r.category, products: 0, views: 0, viewers: 0, addToCart: 0, orders: 0, units: 0, revenue: 0 };
      c.products += 1;
      c.views += r.views;
      c.viewers += r.viewers;
      c.addToCart += r.addToCart;
      c.orders += r.orders;
      c.units += r.units;
      c.revenue += r.revenue;
      cats.set(r.category, c);
    }
    const categoryStats = [...cats.values()]
      .map((c) => ({ ...c, cartRate: pct(c.addToCart, c.views), conversionRate: pct(c.orders, c.viewers) }))
      .sort((a, b) => b.views - a.views || b.revenue - a.revenue);

    const sortField = PRODUCT_SORTS.has(params.sort) ? params.sort : 'views';
    const dir = params.order === 'asc' ? 1 : -1;
    const sorted = [...rows].sort((a, b) => ((a[sortField] || 0) - (b[sortField] || 0)) * dir || b.views - a.views);

    const viewedIds = toObjectIds(rows.filter((r) => r.views > 0).map((r) => r.productId));
    const [activeListings, activeWithoutViews] = await Promise.all([
      countDocs('posts', { status: 'active' }),
      countDocs('posts', { status: 'active', _id: { $nin: viewedIds } }),
    ]);

    const suggestions = [];
    if (highViewLowBuy.length) suggestions.push(`${highViewLowBuy.length} sản phẩm xem nhiều nhưng ít mua (nổi bật: ${highViewLowBuy[0].title}): nhắc người bán xem lại giá, ảnh và mô tả.`);
    if (potentialProducts.length) suggestions.push(`${potentialProducts.length} sản phẩm chuyển đổi cao nhưng ít lượt xem: nên đẩy lên vị trí nổi bật.`);
    if (activeListings && activeWithoutViews / activeListings > 0.5) suggestions.push(`${activeWithoutViews}/${activeListings} tin đang bán chưa có lượt xem nào trong kỳ.`);

    return {
      range: { from: range.from, to: range.to, days: range.days },
      truncated,
      sort: sortField,
      totals: {
        productsWithActivity: rows.length,
        views: rows.reduce((t, r) => t + r.views, 0),
        addToCart: rows.reduce((t, r) => t + r.addToCart, 0),
        orders: rows.reduce((t, r) => t + r.orders, 0),
        units: rows.reduce((t, r) => t + r.units, 0),
        revenue: rows.reduce((t, r) => t + r.revenue, 0),
        activeListings,
        activeWithoutViews,
      },
      products: sorted.slice(0, Math.min(500, Number(params.limit) || 50)),
      highViewLowBuy,
      potentialProducts,
      categoryStats,
      suggestions,
    };
  }

  // ---------------- Tìm kiếm ----------------
  async function search(params) {
    const range = resolveRange(params);
    const names = ['search', 'search_result_click', 'product_view', 'add_to_cart', 'order_placed', 'page_view'];
    const [{ events, truncated }, { events: prevEvents }] = await Promise.all([
      fetchEvents(range.start, range.end, names),
      fetchEvents(range.prevStart, range.prevEnd, ['search']),
    ]);
    const sessions = buildSessions(events, buildActorResolver(events));
    const keep = filterSessions(sessions, params);

    const queries = new Map();
    const daily = new Map(listDateKeys(range.from, range.to).map((k) => [k, { date: k, searches: 0, zeroResults: 0 }]));
    const searchers = new Set();
    let known = 0;
    for (const s of keep) {
      const evs = s.events;
      for (let i = 0; i < evs.length; i += 1) {
        const ev = evs[i];
        if (ev.name !== 'search') continue;
        const query = normalizeQuery(ev.props?.query);
        if (!query) continue;
        const t0 = new Date(ev.ts).getTime();
        let clicked = false;
        let converted = false;
        for (let j = i + 1; j < evs.length; j += 1) {
          const nx = evs[j];
          const dt = new Date(nx.ts).getTime() - t0;
          if (nx.name === 'search' || dt > SEARCH_CLICK_WINDOW_MS) break;
          if (nx.name === 'product_view' || nx.name === 'search_result_click') clicked = true;
          if (nx.name === 'add_to_cart' || nx.name === 'order_placed') converted = true;
        }
        const rc = ev.props?.resultCount;
        const hasCount = typeof rc === 'number';
        if (hasCount) known += 1;
        const zero = hasCount && rc === 0;
        const q = queries.get(query) || { query, count: 0, clicks: 0, zeroResults: 0, conversions: 0, resultSum: 0, resultN: 0 };
        q.count += 1;
        if (clicked) q.clicks += 1;
        if (zero) q.zeroResults += 1;
        if (converted) q.conversions += 1;
        if (hasCount) {
          q.resultSum += rc;
          q.resultN += 1;
        }
        queries.set(query, q);
        searchers.add(ev._actor);
        const d = daily.get(vnDateKey(ev.ts));
        if (d) {
          d.searches += 1;
          if (zero) d.zeroResults += 1;
        }
      }
    }
    const list = [...queries.values()].map((q) => ({
      query: q.query,
      count: q.count,
      clicks: q.clicks,
      zeroResults: q.zeroResults,
      conversions: q.conversions,
      avgResults: q.resultN ? round(q.resultSum / q.resultN, 1) : null,
      ctr: pct(q.clicks, q.count),
      zeroResultRate: pct(q.zeroResults, q.count),
      conversionRate: pct(q.conversions, q.count),
    }));
    const total = list.reduce((t, q) => t + q.count, 0);
    const clicks = list.reduce((t, q) => t + q.clicks, 0);
    const zero = list.reduce((t, q) => t + q.zeroResults, 0);
    const prevTotal = prevEvents.filter((e) => normalizeQuery(e.props?.query)).length;
    const sessionsWithSearch = keep.filter((s) => s.names.has('search')).length;

    const topQueries = [...list].sort((a, b) => b.count - a.count).slice(0, 50);
    const zeroResultQueries = list.filter((q) => q.zeroResults > 0).sort((a, b) => b.zeroResults - a.zeroResults).slice(0, 30);
    const lowCtrQueries = list.filter((q) => q.count >= 3 && q.zeroResults < q.count && q.ctr < 20).sort((a, b) => b.count - a.count).slice(0, 20);

    const suggestions = [];
    if (zeroResultQueries.length) suggestions.push(`"${zeroResultQueries[0].query}" có ${zeroResultQueries[0].zeroResults} lượt tìm không ra kết quả: cân nhắc bổ sung nguồn hàng hoặc từ đồng nghĩa.`);
    if (total >= 20 && pct(clicks, total) < 30) suggestions.push(`Chỉ ${pct(clicks, total)}% lượt tìm có bấm xem sản phẩm: xem lại thứ tự kết quả tìm kiếm.`);

    return {
      range: { from: range.from, to: range.to, days: range.days },
      truncated,
      kpis: {
        totalSearches: total,
        previousSearches: prevTotal,
        searchesDelta: delta(total, prevTotal),
        uniqueQueries: list.length,
        searchers: searchers.size,
        searchSessionShare: pct(sessionsWithSearch, keep.length),
        avgCtr: pct(clicks, total),
        zeroResultRate: pct(zero, total),
        conversionRate: pct(list.reduce((t, q) => t + q.conversions, 0), total),
        resultCountCoverage: pct(known, total),
      },
      daily: [...daily.values()],
      topQueries,
      zeroResultQueries,
      lowCtrQueries,
      suggestions,
    };
  }

  // ---------------- Khách hàng (RFM từ đơn thật) ----------------
  function scoreQuintile(items, valueFn, higherIsBetter = true) {
    const n = items.length;
    const sorted = [...items].sort((a, b) => (higherIsBetter ? valueFn(a) - valueFn(b) : valueFn(b) - valueFn(a)));
    const scores = new Map();
    sorted.forEach((it, i) => {
      const score = n < 5 ? Math.floor((i * 4) / Math.max(1, n - 1)) + 1 : Math.floor((i * 5) / n) + 1;
      scores.set(it, Math.min(5, Math.max(1, score)));
    });
    return scores;
  }

  function rfmLabel(r, f) {
    if (r >= 4 && f >= 4) return 'Champions';
    if (f >= 4) return 'Khách trung thành';
    if (r >= 4 && f <= 2) return 'Tiềm năng';
    if (r <= 2 && f >= 3) return 'Có nguy cơ rời bỏ';
    if (r <= 2 && f <= 2) return 'Ngủ đông/Đã mất';
    return 'Mới';
  }

  async function customers(params) {
    const range = resolveRange(params);
    const windowStart = new Date(range.end.getTime() - 365 * DAY_MS);
    const orders = (await fetchOrders({ createdAt: { $gte: windowStart, $lt: range.end } })).filter((o) => !isCancelled(o));
    const ref = Math.min(range.end.getTime(), now().getTime());

    const byBuyer = new Map();
    for (const o of orders) {
      const b = orderBuyer(o);
      if (!b) continue;
      const c = byBuyer.get(b) || { userId: b, frequency: 0, monetary: 0, lastOrderAt: null, firstOrderAt: null, inRangeOrders: 0, inRangeSpend: 0 };
      const t = new Date(o.createdAt);
      c.frequency += 1;
      c.monetary += Number(o.totalPrice) || 0;
      if (!c.lastOrderAt || t > c.lastOrderAt) c.lastOrderAt = t;
      if (!c.firstOrderAt || t < c.firstOrderAt) c.firstOrderAt = t;
      if (inRange(t, range.start, range.end)) {
        c.inRangeOrders += 1;
        c.inRangeSpend += Number(o.totalPrice) || 0;
      }
      byBuyer.set(b, c);
    }
    const list = [...byBuyer.values()];
    for (const c of list) c.recencyDays = Math.max(0, Math.floor((ref - c.lastOrderAt.getTime()) / DAY_MS));
    const rS = scoreQuintile(list, (c) => c.recencyDays, false);
    const fS = scoreQuintile(list, (c) => c.frequency);
    const mS = scoreQuintile(list, (c) => c.monetary);
    for (const c of list) {
      c.r = rS.get(c);
      c.f = fS.get(c);
      c.m = mS.get(c);
      c.rfmLabel = rfmLabel(c.r, c.f);
    }

    // Khách mới / quay lại trong kỳ
    const active = list.filter((c) => c.inRangeOrders > 0);
    const before = await buyersWithOrdersBefore(active.map((c) => c.userId), range.start);
    const newBuyers = active.filter((c) => !before.has(c.userId) && c.firstOrderAt >= range.start);
    const returningBuyers = active.length - newBuyers.length;

    const users = await (async () => {
      const ids = toObjectIds(list.map((c) => c.userId));
      if (!ids.length) return new Map();
      const docs = await col('users').find({ _id: { $in: ids } }, { projection: { name: 1, email: 1 } }).toArray();
      return new Map(docs.map((u) => [idStr(u._id), u]));
    })();
    const present = (c) => {
      const u = users.get(c.userId);
      return {
        name: u?.name || 'Khách hàng',
        emailMasked: maskEmail(u?.email),
        rfmLabel: c.rfmLabel,
        rfmScore: `${c.r}${c.f}${c.m}`,
        frequency: c.frequency,
        monetary: Math.round(c.monetary),
        recencyDays: c.recencyDays,
        lastOrderAt: c.lastOrderAt,
        inRangeOrders: c.inRangeOrders,
        inRangeSpend: Math.round(c.inRangeSpend),
      };
    };

    const totalMonetary = list.reduce((t, c) => t + c.monetary, 0);
    const segmentProfiles = RFM_LABELS.map((label) => {
      const g = list.filter((c) => c.rfmLabel === label);
      const m = g.reduce((t, c) => t + c.monetary, 0);
      return {
        label,
        customerCount: g.length,
        recencyDays: g.length ? Math.round(g.reduce((t, c) => t + c.recencyDays, 0) / g.length) : 0,
        frequency: g.length ? round(g.reduce((t, c) => t + c.frequency, 0) / g.length, 1) : 0,
        monetary: g.length ? Math.round(m / g.length) : 0,
        revenueShare: pct(m, totalMonetary, 1),
      };
    }).filter((s) => s.customerCount > 0);

    const atRiskCustomers = list
      .filter((c) => c.rfmLabel === 'Có nguy cơ rời bỏ' || c.rfmLabel === 'Ngủ đông/Đã mất')
      .sort((a, b) => b.monetary - a.monetary)
      .slice(0, 20)
      .map(present);
    const topCustomers = [...list].sort((a, b) => b.monetary - a.monetary).slice(0, 10).map(present);

    const suggestions = [];
    const atRisk = list.filter((c) => c.rfmLabel === 'Có nguy cơ rời bỏ').length;
    if (atRisk) suggestions.push(`${atRisk} khách thuộc nhóm "Có nguy cơ rời bỏ": gửi mã giảm giá tái kích hoạt cho nhóm chi tiêu cao.`);
    if (list.length && list.length < 30) suggestions.push(`Mới có ${list.length} khách có đơn trong 365 ngày, nên phân nhóm RFM còn thô.`);

    return {
      range: { from: range.from, to: range.to, days: range.days },
      windowDays: 365,
      totalCustomers: list.length,
      kpis: {
        buyersInRange: active.length,
        newBuyers: newBuyers.length,
        returningBuyers,
        repeatPurchaseRate: pct(list.filter((c) => c.frequency >= 2).length, list.length),
        avgOrdersPerCustomer: list.length ? round(list.reduce((t, c) => t + c.frequency, 0) / list.length, 2) : 0,
        avgCustomerValue: list.length ? Math.round(totalMonetary / list.length) : 0,
      },
      rfmDistribution: segmentProfiles.map((s) => ({ label: s.label, count: s.customerCount })),
      segmentProfiles,
      atRiskCustomers,
      topCustomers,
      suggestions,
    };
  }

  // ---------------- Giữ chân (cohort theo tuần) ----------------
  async function retention(params) {
    const range = resolveRange(params);
    const WEEKS = 9;
    const lastWeek = vnWeekStart(new Date(range.end.getTime() - 1));
    const windowStart = new Date(lastWeek.getTime() - (WEEKS - 1) * 7 * DAY_MS);
    // Đọc thêm 4 tuần trước cửa sổ để loại người đã hoạt động từ trước (không phải người mới).
    const lookback = new Date(windowStart.getTime() - 28 * DAY_MS);
    const [{ events, truncated }, orders] = await Promise.all([
      fetchEvents(lookback, range.end),
      fetchOrders({ createdAt: { $gte: windowStart, $lt: range.end } }),
    ]);
    const actorOf = buildActorResolver(events);
    const weekIdx = (ts) => Math.floor((vnWeekStart(ts).getTime() - windowStart.getTime()) / (7 * DAY_MS));

    const firstSeen = new Map();
    const activeWeeks = new Map();
    for (const ev of events) {
      const a = actorOf(ev);
      const w = weekIdx(ev.ts);
      if (!firstSeen.has(a)) firstSeen.set(a, w);
      if (w < 0) continue;
      if (!activeWeeks.has(a)) activeWeeks.set(a, new Set());
      activeWeeks.get(a).add(w);
    }
    const prior = await buyersWithOrdersBefore([...new Set(orders.map(orderBuyer))], windowStart);
    const firstOrder = new Map();
    const orderWeeks = new Map();
    for (const o of orders) {
      const b = orderBuyer(o);
      if (!b || prior.has(b)) continue;
      const w = weekIdx(o.createdAt);
      if (!firstOrder.has(b) || w < firstOrder.get(b)) firstOrder.set(b, w);
      if (!orderWeeks.has(b)) orderWeeks.set(b, new Set());
      orderWeeks.get(b).add(w);
    }

    const cohorts = [];
    for (let c = 0; c < WEEKS; c += 1) {
      const members = [...firstSeen.entries()].filter(([, w]) => w === c).map(([a]) => a);
      const buyers = [...firstOrder.entries()].filter(([, w]) => w === c).map(([b]) => b);
      const eventRetention = {};
      const orderRetention = {};
      for (let k = 0; k <= 8; k += 1) {
        if (c + k >= WEEKS) {
          eventRetention[String(k)] = null;
          orderRetention[String(k)] = null;
          continue;
        }
        eventRetention[String(k)] = members.length ? pct(members.filter((a) => activeWeeks.get(a).has(c + k)).length, members.length, 1) : null;
        orderRetention[String(k)] = buyers.length ? pct(buyers.filter((b) => orderWeeks.get(b).has(c + k)).length, buyers.length, 1) : null;
      }
      const ws = new Date(windowStart.getTime() + c * 7 * DAY_MS);
      cohorts.push({ cohortWeek: vnDateKey(ws), cohortSize: members.length, orderCohortSize: buyers.length, eventRetention, orderRetention });
    }

    const avgByWeek = [];
    for (let k = 0; k <= 8; k += 1) {
      const avg = (field, sizeField) => {
        let num = 0;
        let den = 0;
        for (const c of cohorts) {
          const v = c[field][String(k)];
          if (typeof v === 'number' && c[sizeField] > 0) {
            num += (v / 100) * c[sizeField];
            den += c[sizeField];
          }
        }
        return den ? round((num / den) * 100) : null;
      };
      avgByWeek.push({ week: `Tuần ${k}`, eventRetentionAvg: avg('eventRetention', 'cohortSize'), orderRetentionAvg: avg('orderRetention', 'orderCohortSize') });
    }

    const w1 = avgByWeek[1]?.eventRetentionAvg;
    const suggestions = [];
    if (typeof w1 === 'number') {
      suggestions.push(w1 < 25 ? `Giữ chân tuần 1 trung bình ${w1}% (<25%): gửi thông báo chào mừng kèm gợi ý sản phẩm trong tuần đầu.` : `Giữ chân tuần 1 đạt ${w1}%.`);
    }

    return {
      range: { from: range.from, to: range.to, days: range.days },
      windowStart: vnDateKey(windowStart),
      truncated,
      cohorts: cohorts.filter((c) => c.cohortSize > 0 || c.orderCohortSize > 0),
      avgByWeek,
      suggestions,
    };
  }

  // ---------------- Trực tiếp ----------------
  async function realtime() {
    const t = now();
    const start30 = new Date(t.getTime() - 30 * 60 * 1000);
    const todayKey = vnDateKey(t);
    const todayStart = vnDayStart(todayKey);
    const [{ events }, todayOrders, todaySignups, todayEvents] = await Promise.all([
      fetchEvents(start30, new Date(t.getTime() + 60000)),
      fetchOrders({ createdAt: { $gte: todayStart, $lt: new Date(todayStart.getTime() + DAY_MS) } }),
      countDocs('users', { createdAt: { $gte: todayStart } }),
      countDocs('analytics_events', { ts: { $gte: todayStart }, synthetic: { $ne: true } }),
    ]);
    const actorOf = buildActorResolver(events);
    const start5 = t.getTime() - 5 * 60 * 1000;
    const active5 = new Set();
    const active30 = new Set();
    const buckets = Array.from({ length: 30 }, (_, i) => ({ minute: new Date(start30.getTime() + (i + 1) * 60000).toISOString(), events: 0, actors: new Set() }));
    const pages = new Map();
    const devices = new Map();
    for (const ev of events) {
      const a = actorOf(ev);
      const ts = new Date(ev.ts).getTime();
      active30.add(a);
      if (ts >= start5) active5.add(a);
      const idx = Math.min(29, Math.max(0, Math.floor((ts - start30.getTime()) / 60000)));
      buckets[idx].events += 1;
      buckets[idx].actors.add(a);
      if (ev.name === 'page_view') {
        const p = ev.props?.path || ev.context?.path || '/';
        pages.set(p, (pages.get(p) || 0) + 1);
      }
      if (ev.context?.area !== 'server' && ts >= start5) devices.set(a, normalizeDevice(ev.context?.device));
    }
    const deviceCounts = {};
    for (const d of devices.values()) deviceCounts[d] = (deviceCounts[d] || 0) + 1;

    const feedRaw = events.slice(-25).reverse();
    const productIds = feedRaw.map((e) => e.props?.productId).filter(Boolean);
    const posts = await loadPosts(productIds);
    const feed = feedRaw.map((e) => {
      const a = actorOf(e);
      const post = posts.get(idStr(e.props?.productId));
      return {
        ts: e.ts,
        name: e.name,
        label: EVENT_LABELS[e.name] || e.name,
        visitor: a.startsWith('u:') ? `Thành viên #${a.slice(-4)}` : `Khách #${a.slice(-4)}`,
        device: e.context?.area === 'server' ? 'server' : normalizeDevice(e.context?.device),
        path: e.props?.path || e.context?.path || '',
        detail: post ? post.title || post.name : e.props?.query ? `"${String(e.props.query).slice(0, 60)}"` : e.props?.method || '',
      };
    });
    const validToday = todayOrders.filter((o) => !isCancelled(o));
    return {
      generatedAt: t,
      activeUsers5m: active5.size,
      activeUsers30m: active30.size,
      events30m: events.length,
      perMinute: buckets.map((b) => ({ minute: b.minute, events: b.events, users: b.actors.size })),
      topPages: [...pages.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([path, views]) => ({ path, views })),
      devices: deviceCounts,
      feed,
      today: {
        date: todayKey,
        orders: validToday.length,
        gmv: Math.round(validToday.reduce((s, o) => s + (Number(o.totalPrice) || 0), 0)),
        signups: todaySignups,
        events: todayEvents,
      },
    };
  }

  const SECTIONS = { overview, traffic: overview, funnel, products, search, customers, retention };

  async function getSection(section, params = {}, { refresh = false } = {}) {
    if (section === 'realtime') {
      return cached('realtime', 5000, realtime, { bypass: refresh });
    }
    const fn = SECTIONS[section];
    if (!fn) throw new Error(`Unknown section ${section}`);
    const p = { device: 'all', source: 'all', ...params };
    const key = `${section}:${JSON.stringify(p)}`;
    const data = await cached(key, cacheTtlMs, async () => ({ ...(await fn(p)), generatedAt: now() }), { bypass: refresh });
    return data;
  }

  return { getSection, clearCache: () => cache.clear() };
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------
function toCsv(columns, rows) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
    const s =v instanceof Date ? v.toISOString() : String(v);
    return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.label)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => esc(typeof c.get === 'function' ? c.get(r) : r[c.key])).join(','));
  return `﻿${lines.join('\r\n')}`;
}

module.exports = {
  createProductAnalyticsService,
  toCsv,
  maskEmail,
  normalizeSource,
  normalizeQuery,
  vnDateKey,
  vnWeekdayHour,
  resolveRange,
  FUNNEL_STEPS,
};
