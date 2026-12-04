// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Feed trang chủ kiểu Shopee/TikTok: xếp hạng theo điểm (độ mới, độ hot, sở thích,
// chất lượng tin) + chút ngẫu nhiên có seed, rồi xen kẽ shop/danh mục cho đa dạng.
// Cùng seed + cùng bộ lọc => cùng thứ tự, nên "Xem thêm" không bị trùng hay nhảy.
// ============================================================================
const mongoose = require('mongoose');
const { Post } = require('../models/Product');
const UserEvent = require('../models/UserEvent');
const { PUBLIC_SELLER_FIELDS } = require('../utils/publicSellerFields');

const FEED = {
  MAX_CANDIDATES_NEWEST: 500, // số tin mới nhất đưa vào xếp hạng
  MAX_CANDIDATES_BEST: 100, // cộng thêm tin bán chạy nhất (có thể cũ hơn)
  SIGNAL_DAYS: 14, // cửa sổ tính lượt xem / thêm giỏ / yêu thích / mua
  AFFINITY_DAYS: 30, // cửa sổ tính sở thích danh mục của người xem
  FRESH_HALF_LIFE_HOURS: 72, // sau 3 ngày điểm độ mới còn một nửa
  NEW_BOOST_HOURS: 24, // tin đăng trong 24h được đẩy nhẹ để không bị chìm
  NEW_BOOST: 0.12,
  WEIGHTS: { fresh: 0.3, popular: 0.3, personal: 0.2, quality: 0.1, random: 0.25 },
  SELLER_GAP: 4, // cùng shop không xuất hiện lại trong 4 ô liền kề
  CATEGORY_RUN: 2, // tối đa 2 sản phẩm cùng danh mục đứng liền nhau
  LOOKAHEAD: 30, // tìm thay thế trong 30 ứng viên kế tiếp khi cần xen kẽ
  CACHE_TTL_MS: 20 * 60 * 1000,
  CACHE_MAX: 500,
  MAX_LIMIT: 50
};

const EVENT_WEIGHTS = { product_view: 1, favorite_add: 3, cart_add: 4, purchase: 8 };
const AFFINITY_WEIGHTS = { product_view: 1, category_view: 1, favorite_add: 2, cart_add: 3, purchase: 4, search: 0.5 };

// ---------- Hàm thuần (dễ test) ----------

/** Chuẩn hóa seed từ client: chỉ chữ/số/-/_ tối đa 32 ký tự; thiếu thì dùng ngày hiện tại. */
function normalizeSeed(raw, now = new Date()) {
  const clean = typeof raw === 'string' ? raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) : '';
  return clean || `d${now.toISOString().slice(0, 10)}`;
}

/** Hash FNV-1a 32 bit -> số trong [0, 1). Cùng (seed, id) luôn ra cùng số. */
function seededRandom(seed, id) {
  const str = `${seed}:${id}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}

function sellerKey(item) {
  const s = item.sellerId || item.author;
  if (!s) return '';
  return String(s._id || s);
}

function isInStock(item) {
  if (item.stockQuantity === undefined || item.stockQuantity === null) return true;
  return Number(item.stockQuantity) > 0;
}

/** Điểm của một sản phẩm, các thành phần đều trong [0, 1]. */
function scoreItem(item, ctx) {
  const { now, seed, engagement = new Map(), maxEngagement = 0, affinity = new Map() } = ctx;
  const W = FEED.WEIGHTS;
  const id = String(item._id);

  const created = item.createdAt ? new Date(item.createdAt).getTime() : now;
  const ageHours = Math.max(0, (now - created) / 3600000);
  const fresh = Math.pow(0.5, ageHours / FEED.FRESH_HALF_LIFE_HOURS);
  const newBoost = ageHours < FEED.NEW_BOOST_HOURS ? FEED.NEW_BOOST : 0;

  const eng = (engagement.get(id) || 0) + 5 * (Number(item.soldCount) || 0);
  const popular = maxEngagement > 0 ? Math.log1p(eng) / Math.log1p(maxEngagement) : 0;

  const personal = affinity.get(item.category) || 0;

  let quality = 0;
  if (Array.isArray(item.images) && item.images.length > 0) quality += 0.5;
  if (Number(item.originalPrice) > Number(item.price)) quality += 0.25;
  if (item.description && String(item.description).length >= 40) quality += 0.25;

  const random = seededRandom(seed, id);

  return W.fresh * fresh + newBoost + W.popular * popular + W.personal * personal + W.quality * quality + W.random * random;
}

/**
 * Xen kẽ cho đa dạng: tránh một shop chiếm nhiều ô liền nhau và tránh quá CATEGORY_RUN
 * sản phẩm cùng danh mục liên tiếp. Thứ tự gốc (điểm) được giữ nhiều nhất có thể.
 */
function diversify(ranked, opts = {}) {
  const sellerGap = opts.sellerGap ?? FEED.SELLER_GAP;
  const categoryRun = opts.categoryRun ?? FEED.CATEGORY_RUN;
  const lookahead = opts.lookahead ?? FEED.LOOKAHEAD;
  const pool = ranked.slice();
  const out = [];

  const fits = (item) => {
    const s = sellerKey(item);
    if (s) {
      for (let k = Math.max(0, out.length - (sellerGap - 1)); k < out.length; k += 1) {
        if (sellerKey(out[k]) === s) return false;
      }
    }
    if (out.length >= categoryRun) {
      const tail = out.slice(-categoryRun);
      if (tail.every((t) => t.category && t.category === item.category)) return false;
    }
    return true;
  };

  while (pool.length > 0) {
    let pick = 0;
    const max = Math.min(pool.length, lookahead);
    for (let i = 0; i < max; i += 1) {
      if (fits(pool[i])) { pick = i; break; }
    }
    out.push(pool.splice(pick, 1)[0]);
  }
  return out;
}

/** Xếp hạng toàn bộ ứng viên: lọc hết hàng, chấm điểm, sắp xếp, xen kẽ. */
function rankFeed(items, ctx) {
  const scored = items
    .filter(isInStock)
    .map((item) => ({ item, score: scoreItem(item, ctx) }))
    .sort((a, b) => (b.score - a.score) || (String(a.item._id) < String(b.item._id) ? -1 : 1))
    .map((x) => x.item);
  return diversify(scored);
}

function pageSlice(list, page, limit) {
  const start = (page - 1) * limit;
  return list.slice(start, start + limit);
}

// ---------- Truy vấn dữ liệu ----------

const CANDIDATE_FIELDS = '_id sellerId author category createdAt soldCount stockQuantity images price originalPrice description';

async function loadCandidates(query) {
  const [newest, best] = await Promise.all([
    Post.find(query).select(CANDIDATE_FIELDS).sort({ createdAt: -1, _id: -1 }).limit(FEED.MAX_CANDIDATES_NEWEST).lean(),
    Post.find({ ...query, soldCount: { $gt: 0 } }).select(CANDIDATE_FIELDS).sort({ soldCount: -1 }).limit(FEED.MAX_CANDIDATES_BEST).lean()
  ]);
  const seen = new Set();
  return [...(newest || []), ...(best || [])].filter((p) => {
    const id = String(p._id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

async function loadEngagement(ids, now) {
  if (!ids.length) return new Map();
  const since = new Date(now - FEED.SIGNAL_DAYS * 86400000);
  const objectIds = ids.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(String(id)));
  const rows = await UserEvent.aggregate([
    { $match: { productId: { $in: objectIds }, type: { $in: Object.keys(EVENT_WEIGHTS) }, createdAt: { $gte: since } } },
    { $group: { _id: { p: '$productId', t: '$type' }, n: { $sum: 1 } } }
  ]);
  const map = new Map();
  for (const r of rows || []) {
    const id = String(r._id.p);
    map.set(id, (map.get(id) || 0) + (EVENT_WEIGHTS[r._id.t] || 0) * r.n);
  }
  return map;
}

async function loadAffinity({ userId, anonymousId }, now) {
  const who = [];
  if (userId && mongoose.isValidObjectId(userId)) who.push({ userId: new mongoose.Types.ObjectId(String(userId)) });
  if (anonymousId) who.push({ anonymousId });
  if (!who.length) return new Map();
  const since = new Date(now - FEED.AFFINITY_DAYS * 86400000);
  const rows = await UserEvent.aggregate([
    { $match: { $or: who, category: { $nin: ['', null] }, type: { $in: Object.keys(AFFINITY_WEIGHTS) }, createdAt: { $gte: since } } },
    { $group: { _id: { c: '$category', t: '$type' }, n: { $sum: 1 } } }
  ]);
  const raw = new Map();
  for (const r of rows || []) {
    raw.set(r._id.c, (raw.get(r._id.c) || 0) + (AFFINITY_WEIGHTS[r._id.t] || 0) * r.n);
  }
  const max = Math.max(0, ...raw.values());
  const out = new Map();
  if (max > 0) raw.forEach((v, k) => out.set(k, v / max));
  return out;
}

async function safe(promise, fallback) {
  try { return await promise; } catch (e) {
    console.warn('[HomeFeed] tín hiệu lỗi, bỏ qua:', e.message);
    return fallback;
  }
}

// ---------- Cache thứ tự theo (seed, bộ lọc, người xem) ----------

const cache = new Map();

function cacheGet(key, now) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expires < now) { cache.delete(key); return null; }
  return hit.ids;
}

function cacheSet(key, ids, now) {
  if (cache.size >= FEED.CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { ids, expires: now + FEED.CACHE_TTL_MS });
}

function clearFeedCache() { cache.clear(); }

/** Danh sách id đã xếp hạng (có cache để các trang sau dùng đúng thứ tự trang 1). */
async function getRankedIds({ query, seed, userId = null, anonymousId = null, now = Date.now() }) {
  const key = JSON.stringify([seed, query, userId || '', userId ? '' : (anonymousId || '')]);
  const cached = cacheGet(key, now);
  if (cached) return cached;

  const candidates = await loadCandidates(query);
  const ids = candidates.map((c) => String(c._id));
  const [engagement, affinity] = await Promise.all([
    safe(loadEngagement(ids, now), new Map()),
    safe(loadAffinity({ userId, anonymousId }, now), new Map())
  ]);
  let maxEngagement = 0;
  for (const c of candidates) {
    const e = (engagement.get(String(c._id)) || 0) + 5 * (Number(c.soldCount) || 0);
    if (e > maxEngagement) maxEngagement = e;
  }

  const ranked = rankFeed(candidates, { now, seed, engagement, maxEngagement, affinity }).map((c) => String(c._id));
  cacheSet(key, ranked, now);
  return ranked;
}

/** Một trang feed, giữ đúng thứ tự xếp hạng; tin đã ẩn/hết hàng sau khi xếp hạng bị bỏ qua. */
async function getFeedPage({ query, seed, page = 1, limit = 10, userId = null, anonymousId = null, now = Date.now() }) {
  const ranked = await getRankedIds({ query, seed, userId, anonymousId, now });
  const pageIds = pageSlice(ranked, page, Math.min(FEED.MAX_LIMIT, limit));
  if (!pageIds.length) return [];
  const docs = await Post.find({ ...query, _id: { $in: pageIds } })
    .populate('author sellerId', PUBLIC_SELLER_FIELDS)
    .lean();
  const byId = new Map((docs || []).map((d) => [String(d._id), d]));
  return pageIds.map((id) => byId.get(id)).filter((d) => d && isInStock(d));
}

module.exports = {
  FEED,
  normalizeSeed,
  seededRandom,
  scoreItem,
  diversify,
  rankFeed,
  pageSlice,
  getRankedIds,
  getFeedPage,
  clearFeedCache
};
