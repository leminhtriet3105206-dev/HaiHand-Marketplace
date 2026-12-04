/**
 * Feed trang chủ kiểu Shopee/TikTok (services/homeFeedService.js + GET /api/posts?sort=feed).
 * Không dùng MongoDB thật: phần thuần test trực tiếp, phần route dùng harness giả lập.
 */
const request = require('supertest');
const mongoose = require('mongoose');
const feed = require('../services/homeFeedService');
const UserEvent = require('../models/UserEvent');
const { app, fakes, resetAll } = require('./phase2/harness');
const { seedBasics, seedProduct } = require('./phase2/helpers');

const NOW = new Date('2026-12-04T12:00:00Z').getTime();
const HOUR = 3600000;

function item(i, extra = {}) {
  return {
    _id: `p${String(i).padStart(3, '0')}`,
    sellerId: `s${i % 7}`,
    category: `c${i % 5}`,
    createdAt: new Date(NOW - 10 * 24 * HOUR),
    soldCount: 0,
    stockQuantity: 3,
    images: ['a.jpg'],
    price: 100,
    ...extra
  };
}

describe('homeFeedService – hàm thuần', () => {
  test('normalizeSeed lọc ký tự lạ và có seed mặc định theo ngày', () => {
    expect(feed.normalizeSeed('ab$c-1_2{}')).toBe('abc-1_2');
    expect(feed.normalizeSeed('x'.repeat(50))).toHaveLength(32);
    expect(feed.normalizeSeed(undefined, new Date('2026-12-04T01:00:00Z'))).toBe('d2026-12-04');
    expect(feed.normalizeSeed(['a'], new Date('2026-12-04T01:00:00Z'))).toBe('d2026-12-04');
  });

  test('seededRandom ổn định theo (seed, id) và nằm trong [0, 1)', () => {
    const a = feed.seededRandom('seed1', 'p1');
    expect(feed.seededRandom('seed1', 'p1')).toBe(a);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
    expect(feed.seededRandom('seed2', 'p1')).not.toBe(a);
  });

  test('rankFeed: cùng seed cùng thứ tự, khác seed thì xáo trộn khác', () => {
    const items = Array.from({ length: 40 }, (_, i) => item(i));
    const ids = (seed) => feed.rankFeed(items, { now: NOW, seed }).map((x) => x._id);
    expect(ids('aaa')).toEqual(ids('aaa'));
    expect(ids('aaa')).not.toEqual(ids('bbb'));
    expect(new Set(ids('aaa')).size).toBe(40);
  });

  test('rankFeed bỏ sản phẩm hết hàng', () => {
    const items = [item(1), item(2, { stockQuantity: 0 }), item(3, { stockQuantity: undefined })];
    const ids = feed.rankFeed(items, { now: NOW, seed: 's' }).map((x) => x._id);
    expect(ids).toEqual(expect.arrayContaining(['p001', 'p003']));
    expect(ids).not.toContain('p002');
  });

  test('tin vừa đăng không bị chìm dưới tin cũ không ai xem', () => {
    const items = [item(1, { createdAt: new Date(NOW - 2 * HOUR) }), item(2), item(3), item(4)];
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      expect(feed.rankFeed(items, { now: NOW, seed })[0]._id).toBe('p001');
    }
  });

  test('sản phẩm hot (xem/thêm giỏ/bán) xếp trên sản phẩm cùng tuổi ít tương tác', () => {
    const items = [item(1), item(2, { sellerId: 'other', category: 'zz' })];
    const engagement = new Map([['p002', 60]]);
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const ranked = feed.rankFeed(items, { now: NOW, seed, engagement, maxEngagement: 60 });
      expect(ranked[0]._id).toBe('p002');
    }
  });

  test('danh mục người xem quan tâm được ưu tiên (trung bình qua nhiều seed)', () => {
    const items = Array.from({ length: 30 }, (_, i) => item(i));
    const affinity = new Map([['c0', 1]]);
    let withAff = 0;
    let without = 0;
    for (let s = 0; s < 20; s += 1) {
      const pos = (ctx) => {
        const ranked = feed.rankFeed(items, ctx);
        const idx = ranked.map((x, k) => (x.category === 'c0' ? k : null)).filter((k) => k !== null);
        return idx.reduce((a, b) => a + b, 0) / idx.length;
      };
      withAff += pos({ now: NOW, seed: `s${s}`, affinity });
      without += pos({ now: NOW, seed: `s${s}` });
    }
    expect(withAff).toBeLessThan(without);
  });

  test('diversify: cùng shop không đứng gần nhau, tối đa 2 cùng danh mục liền nhau, không mất sản phẩm', () => {
    // 12 sản phẩm của shop A danh mục X đứng đầu, sau đó 12 sản phẩm đa dạng
    const ranked = [
      ...Array.from({ length: 12 }, (_, i) => ({ _id: `a${i}`, sellerId: 'A', category: 'X' })),
      ...Array.from({ length: 12 }, (_, i) => ({ _id: `b${i}`, sellerId: `B${i}`, category: `Y${i % 4}` }))
    ];
    const out = feed.diversify(ranked);
    expect(out).toHaveLength(24);
    expect(new Set(out.map((x) => x._id)).size).toBe(24);
    // Phần đầu còn đủ hàng thay thế: không có 2 sản phẩm shop A trong 4 ô liền kề, không 3 cùng danh mục liền nhau
    const head = out.slice(0, 12);
    for (let k = 1; k < head.length; k += 1) {
      for (let j = Math.max(0, k - 3); j < k; j += 1) {
        if (head[k].sellerId === 'A') expect(head[j].sellerId).not.toBe('A');
      }
      if (k >= 2) {
        const run = [head[k - 2], head[k - 1], head[k]].map((x) => x.category);
        expect(run[0] === run[1] && run[1] === run[2]).toBe(false);
      }
    }
    expect(out[0]._id).toBe('a0'); // sản phẩm điểm cao nhất vẫn đứng đầu
  });

  test('pageSlice ghép các trang lại đúng bằng danh sách gốc, không trùng', () => {
    const list = Array.from({ length: 23 }, (_, i) => i);
    const pages = [1, 2, 3, 4].map((p) => feed.pageSlice(list, p, 10));
    expect(pages.map((p) => p.length)).toEqual([10, 10, 3, 0]);
    expect(pages.flat()).toEqual(list);
  });
});

describe('GET /api/posts?sort=feed', () => {
  let ctx;
  let aggSpy;
  let prevReady;

  beforeEach(() => {
    resetAll();
    feed.clearFeedCache();
    // Route trả [] khi Mongo chưa kết nối: giả trạng thái "đã kết nối" (không có kết nối thật nào)
    prevReady = mongoose.connection._readyState;
    mongoose.connection._readyState = 1;
    aggSpy = jest.spyOn(UserEvent, 'aggregate').mockResolvedValue([]);
    ctx = seedBasics(fakes);
    for (let i = 0; i < 25; i += 1) {
      seedProduct(fakes, ctx.seller, {
        _id: new mongoose.Types.ObjectId().toString(),
        title: `SP ${i}`,
        category: `Danh mục ${i % 4}`,
        createdAt: new Date(Date.now() - i * HOUR)
      });
    }
    seedProduct(fakes, ctx.seller, { title: 'Hết hàng', stockQuantity: 0, createdAt: new Date() });
    seedProduct(fakes, ctx.seller, { title: 'Bị ẩn', status: 'inactive', createdAt: new Date() });
  });

  afterEach(() => {
    mongoose.connection._readyState = prevReady;
    aggSpy.mockRestore();
  });

  async function allPages(seed) {
    const seen = [];
    for (let page = 1; page <= 4; page += 1) {
      const res = await request(app).get('/api/posts').query({ sort: 'feed', seed, page, limit: 10 });
      expect(res.status).toBe(200);
      seen.push(...res.body.map((p) => p.title));
    }
    return seen;
  }

  test('phân trang "Xem thêm" không trùng, không sót, chỉ sản phẩm đang bán', async () => {
    const titles = await allPages('abc123');
    expect(titles).toHaveLength(25);
    expect(new Set(titles).size).toBe(25);
    expect(titles).not.toContain('Hết hàng');
    expect(titles).not.toContain('Bị ẩn');
  });

  test('cùng seed trả cùng thứ tự kể cả khi cache bị xóa; khác seed thì khác', async () => {
    const first = await allPages('seedA');
    feed.clearFeedCache();
    expect(await allPages('seedA')).toEqual(first);
    expect(await allPages('seedB')).not.toEqual(first);
  });

  test('tin mới đăng sau khi đã tải trang 1 không làm nhảy thứ tự trang sau (cache theo seed)', async () => {
    const p1 = await request(app).get('/api/posts').query({ sort: 'feed', seed: 'stable', page: 1, limit: 10 });
    seedProduct(fakes, ctx.seller, { title: 'Tin mới chen vào', createdAt: new Date() });
    const p2 = await request(app).get('/api/posts').query({ sort: 'feed', seed: 'stable', page: 2, limit: 10 });
    const p3 = await request(app).get('/api/posts').query({ sort: 'feed', seed: 'stable', page: 3, limit: 10 });
    const titles = [...p1.body, ...p2.body, ...p3.body].map((p) => p.title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles).toHaveLength(25);
    expect(titles).not.toContain('Tin mới chen vào');
  });

  test('không truyền sort thì vẫn xếp mới nhất như cũ', async () => {
    const res = await request(app).get('/api/posts').query({ page: 1, limit: 5 });
    const times = res.body.map((p) => new Date(p.createdAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });
});
