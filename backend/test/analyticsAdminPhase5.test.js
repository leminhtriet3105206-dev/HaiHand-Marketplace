// Product Analytics admin: số liệu tính trực tiếp từ analytics_events (bỏ synthetic), orders, posts, users.
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');

const { createAnalyticsRouter, maskEmail, parseDateRange } = require('../routes/adminAnalytics');
const { createProductAnalyticsService, normalizeSource, toCsv } = require('../services/productAnalyticsService');
const { makeGetCollection } = require('./helpers/fakeCollections');

const NOW = new Date('2026-12-04T05:00:00Z'); // 12:00 giờ VN
const oid = () => new mongoose.Types.ObjectId();
const U1 = oid();
const U2 = oid();
const U3 = oid();
const P1 = oid();
const P2 = oid();
const P3 = oid();

let seq = 0;
function ev(name, ts, { anon, sid, userId = null, props = {}, device = 'desktop', area = 'buyer', synthetic = false } = {}) {
  seq += 1;
  return {
    eventId: `e${seq}`,
    name,
    ts: new Date(ts),
    anonymousId: anon,
    sessionId: sid,
    userId,
    props,
    context: { device: area === 'server' ? 'other' : device, area, path: props.path || '' },
    synthetic,
  };
}

function buildStore() {
  const s1 = { anon: 'a1', sid: 's1', userId: U1, device: 'mobile' };
  const s3 = { anon: 'a3', sid: 's3', device: 'desktop' };
  return {
    analytics_events: [
      // S1: mobile, từ facebook, mua trọn phễu
      ev('page_view', '2026-12-03T10:00:00Z', { ...s1, props: { path: '/', referrer: 'l.facebook.com' } }),
      ev('search', '2026-12-03T10:01:00Z', { ...s1, props: { query: 'iPhone ', resultCount: 5 } }),
      ev('product_view', '2026-12-03T10:02:00Z', { ...s1, props: { productId: String(P1), category: 'Điện thoại' } }),
      ev('add_to_cart', '2026-12-03T10:03:00Z', { ...s1, props: { productId: String(P1) } }),
      ev('checkout_start', '2026-12-03T10:04:00Z', { ...s1, props: { itemCount: 1 } }),
      ev('order_placed', '2026-12-03T10:05:00Z', { ...s1, area: 'server', props: { value: 500000 } }),
      ev('payment_success', '2026-12-03T10:06:00Z', { ...s1, area: 'server', props: { method: 'VNPAY' } }),
      // S2: desktop, trực tiếp, thoát ngay
      ev('page_view', '2026-12-02T03:00:00Z', { anon: 'a2', sid: 's2', props: { path: '/gioi-thieu' } }),
      // S3: desktop, google, tìm không ra rồi xem P2, bỏ giỏ
      ev('page_view', '2026-12-02T08:00:00Z', { ...s3, props: { path: '/', referrer: 'www.google.com' } }),
      ev('search', '2026-12-02T08:01:00Z', { ...s3, props: { query: 'xe dap', resultCount: 0 } }),
      ev('product_view', '2026-12-02T08:02:00Z', { ...s3, props: { productId: String(P2), category: 'Xe' } }),
      ev('add_to_cart', '2026-12-02T08:03:00Z', { ...s3, props: { productId: String(P2) } }),
      // Sự kiện synthetic phải bị bỏ qua
      ev('product_view', '2026-12-03T11:00:00Z', { anon: 'fake', sid: 'fake', props: { productId: String(P1) }, synthetic: true }),
      // Kỳ trước
      ev('page_view', '2026-11-25T03:00:00Z', { anon: 'a4', sid: 's4', props: { path: '/' } }),
      ev('search', '2026-11-25T03:01:00Z', { anon: 'a4', sid: 's4', props: { query: 'iphone' } }),
      ev('product_view', '2026-11-25T03:02:00Z', { anon: 'a4', sid: 's4', props: { productId: String(P1) } }),
      // Đang online (2 phút trước NOW)
      ev('page_view', '2026-12-04T04:58:00Z', { anon: 'a5', sid: 's5', device: 'tablet', props: { path: '/san-pham' } }),
    ],
    orders: [
      { _id: oid(), buyer: U1, totalPrice: 500000, platformFee: 24000, status: 'Pending', paymentStatus: 'escrow', orderItems: [{ productId: P1, price: 480000, quantity: 1 }], createdAt: new Date('2026-12-03T10:05:00Z') },
      { _id: oid(), buyer: U2, totalPrice: 200000, status: 'Completed', paymentStatus: 'released', orderItems: [{ productId: P2, price: 150000, quantity: 1 }], createdAt: new Date('2026-11-25T03:00:00Z') },
      { _id: oid(), buyer: U2, totalPrice: 300000, status: 'Processing', paymentStatus: 'unpaid', orderItems: [{ productId: P2, price: 150000, quantity: 2 }], createdAt: new Date('2026-12-01T03:00:00Z') },
      { _id: oid(), buyer: U3, totalPrice: 100000, status: 'Cancelled', paymentStatus: 'refunded', orderItems: [{ productId: P3, price: 100000, quantity: 1 }], createdAt: new Date('2026-12-02T03:00:00Z') },
    ],
    posts: [
      { _id: P1, title: 'iPhone 12', category: 'Điện thoại', price: 480000, status: 'active', createdAt: new Date('2026-12-01T00:00:00Z') },
      { _id: P2, title: 'Xe đạp', category: 'Xe', price: 150000, status: 'active', createdAt: new Date('2026-10-01T00:00:00Z') },
      { _id: P3, title: 'Áo khoác', category: 'Thời trang', price: 100000, status: 'active', createdAt: new Date('2026-10-01T00:00:00Z') },
    ],
    users: [
      { _id: U1, name: 'Nguyen Van A', email: 'nguyenvana@gmail.com', createdAt: new Date('2026-12-01T00:00:00Z') },
      { _id: U2, name: 'Tran Thi B', email: 'tranthib@gmail.com', createdAt: new Date('2026-10-01T00:00:00Z') },
      { _id: U3, name: 'Le C', email: 'lec@gmail.com', createdAt: new Date('2026-10-01T00:00:00Z') },
    ],
  };
}

const RANGE = { from: '2026-11-28', to: '2026-12-04' };

describe('productAnalyticsService (dữ liệu thật)', () => {
  let svc;
  beforeEach(() => {
    svc = createProductAnalyticsService({ getCollection: makeGetCollection(buildStore()), now: () => NOW });
  });

  test('overview: phiên, nguồn, thoát, chuyển đổi, đơn thật và so sánh kỳ trước', async () => {
    const d = await svc.getSection('overview', RANGE);
    expect(d.kpis.totalSessions).toBe(4);
    expect(d.kpis.bounceRate).toBe(50);
    expect(d.kpis.conversionRate).toBe(50);
    expect(d.kpis.orders).toBe(2);
    expect(d.kpis.cancelledOrders).toBe(1);
    expect(d.kpis.gmv).toBe(800000);
    expect(d.kpis.aov).toBe(400000);
    expect(d.kpis.buyers).toBe(2);
    expect(d.kpis.signups).toBe(1);
    expect(d.kpis.newListings).toBe(1);
    expect(d.previous.totalSessions).toBe(1);
    expect(d.deltas.totalSessions).toBe(300);
    expect(d.previous.gmv).toBe(200000);
    expect(d.deltas.gmv).toBe(300);
    expect(d.dailySeries).toHaveLength(7);
    const src = Object.fromEntries(d.sources.map((s) => [s.key, s.sessions]));
    expect(src).toEqual({ direct: 2, facebook: 1, google: 1 });
    expect(d.landingPages[0]).toMatchObject({ path: '/', sessions: 2 });
    expect(d.heatmap.reduce((t, h) => t + h.sessions, 0)).toBe(4);
    expect(d.generatedAt).toEqual(NOW);
  });

  test('overview lọc theo thiết bị', async () => {
    const d = await svc.getSection('overview', { ...RANGE, device: 'mobile' });
    expect(d.kpis.totalSessions).toBe(1);
    expect(d.kpis.conversionRate).toBe(100);
    // số liệu đơn hàng không phụ thuộc bộ lọc sự kiện
    expect(d.kpis.orders).toBe(2);
  });

  test('funnel: 5 bước theo phiên, bỏ giỏ, so sánh theo phân khúc', async () => {
    const d = await svc.getSection('funnel', RANGE);
    expect(d.steps.map((s) => s.sessions)).toEqual([2, 2, 1, 1, 1]);
    expect(d.steps[0].previousSessions).toBe(1);
    expect(d.cartAbandonmentRate).toBe(50);
    expect(d.biggestDropStep).toBe('Bắt đầu thanh toán');
    const seg = Object.fromEntries(d.comparison.map((c) => [c.segment, c]));
    expect(seg['device:mobile'].orders).toBe(1);
    expect(seg['source:google'].conversionRate).toBe(0);
    const mobile = await svc.getSection('funnel', { ...RANGE, device: 'mobile' });
    expect(mobile.steps[0].sessions).toBe(1);
  });

  test('products: lượt xem bỏ synthetic, đơn/doanh thu từ orders, danh mục, tin chưa có lượt xem', async () => {
    const d = await svc.getSection('products', { ...RANGE, sort: 'revenue' });
    const byId = Object.fromEntries(d.products.map((p) => [p.productId, p]));
    expect(byId[String(P1)]).toMatchObject({ title: 'iPhone 12', views: 1, viewers: 1, addToCart: 1, orders: 1, units: 1, revenue: 480000, conversion: 1 });
    expect(byId[String(P2)]).toMatchObject({ views: 1, orders: 1, units: 2, revenue: 300000 });
    expect(byId[String(P3)]).toBeUndefined(); // đơn đã hủy không tính
    expect(d.products[0].productId).toBe(String(P1));
    expect(d.categoryStats.map((c) => c.category).sort()).toEqual(['Xe', 'Điện thoại']);
    expect(d.totals).toMatchObject({ activeListings: 3, activeWithoutViews: 1, revenue: 780000 });
  });

  test('search: từ khóa, tìm không ra, CTR, chuyển đổi, kỳ trước', async () => {
    const d = await svc.getSection('search', RANGE);
    expect(d.kpis.totalSearches).toBe(2);
    expect(d.kpis.previousSearches).toBe(1);
    expect(d.kpis.avgCtr).toBe(100);
    expect(d.kpis.zeroResultRate).toBe(50);
    expect(d.kpis.conversionRate).toBe(100);
    expect(d.topQueries.map((q) => q.query).sort()).toEqual(['iphone', 'xe dap']);
    expect(d.zeroResultQueries).toEqual([expect.objectContaining({ query: 'xe dap', zeroResults: 1 })]);
    expect(d.daily).toHaveLength(7);
  });

  test('customers: RFM từ đơn thật, khách mới / quay lại, email được che', async () => {
    const d = await svc.getSection('customers', RANGE);
    expect(d.totalCustomers).toBe(2);
    expect(d.kpis).toMatchObject({ buyersInRange: 2, newBuyers: 1, returningBuyers: 1, repeatPurchaseRate: 50 });
    expect(d.rfmDistribution.reduce((t, r) => t + r.count, 0)).toBe(2);
    const top = Object.fromEntries(d.topCustomers.map((c) => [c.name, c]));
    expect(top['Tran Thi B']).toMatchObject({ emailMasked: 't***@gmail.com', monetary: 500000, frequency: 2 });
    expect(top['Nguyen Van A']).toMatchObject({ emailMasked: 'n***@gmail.com', frequency: 1 });
    expect(JSON.stringify(d)).not.toMatch(/tranthib@|nguyenvana@/);
  });

  test('retention: cohort theo tuần từ sự kiện và đơn', async () => {
    const d = await svc.getSection('retention', RANGE);
    expect(d.cohorts.length).toBeGreaterThan(0);
    const total = d.cohorts.reduce((t, c) => t + c.cohortSize, 0);
    expect(total).toBe(5); // a1/U1, a2, a3, a4, a5 (không tính synthetic)
    for (const c of d.cohorts) expect(c.eventRetention['0']).toBe(c.cohortSize ? 100 : null);
    expect(d.avgByWeek).toHaveLength(9);
  });

  test('realtime: người online, luồng sự kiện, số liệu hôm nay', async () => {
    const d = await svc.getSection('realtime');
    expect(d.activeUsers5m).toBe(1);
    expect(d.activeUsers30m).toBe(1);
    expect(d.perMinute).toHaveLength(30);
    expect(d.feed[0]).toMatchObject({ name: 'page_view', path: '/san-pham', device: 'tablet' });
    expect(d.topPages[0]).toEqual({ path: '/san-pham', views: 1 });
    expect(d.today).toMatchObject({ date: '2026-12-04', orders: 0 });
  });

  test('không có dữ liệu thì trả về số 0, không sinh số giả', async () => {
    const empty = createProductAnalyticsService({ getCollection: makeGetCollection({}), now: () => NOW });
    const d = await empty.getSection('overview', RANGE);
    expect(d.kpis.totalSessions).toBe(0);
    expect(d.kpis.gmv).toBe(0);
    expect(d.dailySeries.every((x) => x.dau === 0)).toBe(true);
    const c = await empty.getSection('customers', RANGE);
    expect(c.totalCustomers).toBe(0);
  });

  test('cache 30 giây, refresh bỏ qua cache', async () => {
    const store = buildStore();
    const s = createProductAnalyticsService({ getCollection: makeGetCollection(store), now: () => NOW });
    const a = await s.getSection('overview', RANGE);
    store.orders.push({ _id: oid(), buyer: U3, totalPrice: 1000, status: 'Pending', orderItems: [], createdAt: new Date('2026-12-04T01:00:00Z') });
    const b = await s.getSection('overview', RANGE);
    expect(b.kpis.orders).toBe(a.kpis.orders);
    const c = await s.getSection('overview', RANGE, { refresh: true });
    expect(c.kpis.orders).toBe(a.kpis.orders + 1);
  });
});

describe('helpers', () => {
  test('maskEmail, parseDateRange, normalizeSource, toCsv', () => {
    expect(maskEmail('nguyenvana@gmail.com')).toBe('n***@gmail.com');
    expect(parseDateRange('2024-01-01', '2026-01-01').days).toBeLessThanOrEqual(365);
    expect(normalizeSource('l.facebook.com')).toBe('facebook');
    expect(normalizeSource('www.google.com.vn')).toBe('google');
    expect(normalizeSource('localhost')).toBe('direct');
    expect(normalizeSource('haihand-marketplace.vercel.app')).toBe('direct');
    expect(normalizeSource('')).toBe('direct');
    expect(normalizeSource('tiktok.com')).toBe('other');
    const csv = toCsv([{ label: 'A', key: 'a' }, { label: 'B', key: 'b' }], [{ a: '=1+1', b: -5 }, { a: 'x,"y"', b: 2 }]);
    expect(csv.startsWith('﻿A,B')).toBe(true);
    expect(csv).toContain(`"'=1+1",-5`);
    expect(csv).toContain('"x,""y""",2');
  });
});

describe('Admin analytics routes', () => {
  let app;
  let sessionUser = null;

  beforeAll(() => {
    const service = createProductAnalyticsService({ getCollection: makeGetCollection(buildStore()), now: () => NOW });
    app = express();
    app.use((req, res, next) => {
      req.session = { user: sessionUser };
      next();
    });
    const checkLogin = (req, res, next) => {
      const user = req.session?.user;
      if (!user) return res.status(401).json({ success: false });
      if (user.role !== 'Admin') return res.status(403).json({ success: false });
      return next();
    };
    app.use(createAnalyticsRouter({ checkLogin, service }));
  });

  test('cần đăng nhập admin', async () => {
    sessionUser = null;
    expect((await request(app).get('/admin/analytics/api/overview')).status).toBe(401);
    sessionUser = { _id: '1', role: 'User' };
    expect((await request(app).get('/admin/analytics/api/overview')).status).toBe(403);
    expect((await request(app).get('/admin/analytics/export/products')).status).toBe(403);
  });

  test('mọi mục trả về dữ liệu live, không còn cờ synthetic', async () => {
    sessionUser = { _id: '1', role: 'Admin' };
    for (const section of ['overview', 'traffic', 'funnel', 'customers', 'products', 'search', 'retention', 'realtime']) {
      const res = await request(app).get(`/admin/analytics/api/${section}?from=2026-11-28&to=2026-12-04`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ success: true, dataSource: 'live', hasSynthetic: false });
      expect(res.body.generatedAt).toBeTruthy();
    }
    expect((await request(app).get('/admin/analytics/api/hack')).status).toBe(400);
  });

  test('xuất CSV', async () => {
    sessionUser = { _id: '1', role: 'Admin' };
    const res = await request(app).get('/admin/analytics/export/products.csv?from=2026-11-28&to=2026-12-04');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('haihand-products-2026-11-28_2026-12-04.csv');
    expect(res.text).toContain('iPhone 12');
    for (const s of ['overview', 'funnel', 'categories', 'search', 'zero-results', 'customers', 'retention']) {
      const r = await request(app).get(`/admin/analytics/export/${s}?from=2026-11-28&to=2026-12-04`);
      expect(r.status).toBe(200);
    }
    expect((await request(app).get('/admin/analytics/export/users')).status).toBe(400);
  });
});
