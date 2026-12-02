/**
 * C1 – Đánh giá / báo cáo / theo dõi / giỏ hàng / yêu thích: bắt buộc JWT, người dùng lấy từ token.
 */
const request = require('supertest');
const mongoose = require('mongoose');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll } = require('../phase2/harness');
const { patchModel } = require('../phase1/fakeModel');
const { seedBasics, seedProduct } = require('../phase2/helpers');

fakes.Review = fakes.Review || patchModel(mongoose.model('Review'));
fakes.Report = fakes.Report || patchModel(mongoose.model('Report'));
fakes.Follow = fakes.Follow || patchModel(mongoose.model('Follow'));

const auth = (u) => ({ Authorization: `Bearer ${tokenFor(u)}` });

describe('C1 – POST /api/reviews', () => {
  let ctx; let p; let order;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes);
    p = seedProduct(fakes, ctx.seller);
    order = fakes.Order.seed({
      buyerId: ctx.buyer._id, user: ctx.buyer._id, sellerId: ctx.seller._id, seller: ctx.seller._id,
      items: [{ product: p._id, quantity: 1, price: 100000 }], totalPrice: 100000, status: 'Completed', isReviewed: false
    });
  });
  const review = (u, body) => request(app).post('/api/reviews').set(auth(u)).send({ orderId: order._id, rating: 5, comment: 'Tốt', ...body });

  test('không token -> 401', async () => {
    expect((await request(app).post('/api/reviews').send({ orderId: order._id, rating: 5, comment: 'x' })).status).toBe(401);
  });
  test('không phải người mua -> 403', async () => {
    expect((await review(ctx.seller)).status).toBe(403);
    expect(fakes.Review.all()).toHaveLength(0);
  });
  test('đơn chưa hoàn thành -> 400', async () => {
    fakes.Order.raw(order._id).status = 'Shipped';
    expect((await review(ctx.buyer)).status).toBe(400);
  });
  test('orderId sai -> 404', async () => {
    expect((await review(ctx.buyer, { orderId: 'abc' })).status).toBe(404);
    expect((await review(ctx.buyer, { orderId: new mongoose.Types.ObjectId().toString() })).status).toBe(404);
  });
  test('rating không hợp lệ -> 400', async () => {
    for (const rating of [0, 6, 4.5, 'abc']) expect((await review(ctx.buyer, { rating })).status).toBe(400);
  });
  test('đánh giá 2 lần -> lần 2 bị 409, chỉ 1 review; buyer lấy từ token', async () => {
    const r1 = await review(ctx.buyer, { buyer: ctx.admin._id, seller: ctx.admin._id });
    expect(r1.status).toBe(200);
    expect((await review(ctx.buyer)).status).toBe(409);
    const all = fakes.Review.all();
    expect(all).toHaveLength(1);
    expect(String(all[0].buyer)).toBe(String(ctx.buyer._id));
    expect(String(all[0].seller)).toBe(String(ctx.seller._id));
    expect(fakes.Order.raw(order._id).isReviewed).toBe(true);
  });
});

describe('C1 – báo cáo, theo dõi', () => {
  let ctx; let p;
  beforeEach(() => { resetAll(); ctx = seedBasics(fakes); p = seedProduct(fakes, ctx.seller); });

  test('báo cáo cần token; báo cáo trùng -> 409', async () => {
    expect((await request(app).post('/api/reports').send({ postId: p._id, reason: 'x' })).status).toBe(401);
    expect((await request(app).post('/api/reports').set(auth(ctx.buyer)).send({ postId: p._id, reason: 'Hàng giả' })).status).toBe(200);
    expect((await request(app).post('/api/reports').set(auth(ctx.buyer)).send({ postId: p._id, reason: 'Hàng giả' })).status).toBe(409);
    expect(fakes.Report.all()).toHaveLength(1);
    expect(String(fakes.Report.all()[0].reporter)).toBe(String(ctx.buyer._id));
  });

  test('theo dõi: người theo dõi lấy từ token, không từ body', async () => {
    expect((await request(app).post('/api/users/follow').send({ followerId: ctx.buyer._id, followingId: ctx.seller._id })).status).toBe(401);
    const res = await request(app).post('/api/users/follow').set(auth(ctx.buyer)).send({ followerId: ctx.admin._id, followingId: ctx.seller._id });
    expect(res.status).toBe(200);
    const f = fakes.Follow.all();
    expect(f).toHaveLength(1);
    expect(String(f[0].follower)).toBe(String(ctx.buyer._id));
  });

  test('xem danh sách follow của người khác -> 403', async () => {
    expect((await request(app).get(`/api/users/${ctx.seller._id}/follow-list?type=followers`).set(auth(ctx.buyer))).status).toBe(403);
  });
});

describe('C1 – giỏ hàng, yêu thích', () => {
  let ctx; let p;
  beforeEach(() => { resetAll(); ctx = seedBasics(fakes); p = seedProduct(fakes, ctx.seller); });

  test('không token -> 401', async () => {
    expect((await request(app).post('/api/users/cart').send({ userId: ctx.buyer._id, postId: p._id, quantity: 1 })).status).toBe(401);
    expect((await request(app).get(`/api/users/cart/${ctx.buyer._id}`)).status).toBe(401);
    expect((await request(app).post('/api/users/favorites').send({ userId: ctx.buyer._id, postId: p._id })).status).toBe(401);
    expect((await request(app).get(`/api/users/favorites/${ctx.buyer._id}`)).status).toBe(401);
  });

  test('xem/xóa giỏ, yêu thích của người khác -> 403', async () => {
    expect((await request(app).get(`/api/users/cart/${ctx.buyer._id}`).set(auth(ctx.seller))).status).toBe(403);
    expect((await request(app).delete(`/api/users/cart/clear/${ctx.buyer._id}`).set(auth(ctx.seller))).status).toBe(403);
    expect((await request(app).delete(`/api/users/cart/${ctx.buyer._id}/${p._id}`).set(auth(ctx.seller))).status).toBe(403);
    expect((await request(app).get(`/api/users/favorites/${ctx.buyer._id}`).set(auth(ctx.seller))).status).toBe(403);
  });

  test('thêm giỏ: user lấy từ token, body.userId bị bỏ qua', async () => {
    const res = await request(app).post('/api/users/cart').set(auth(ctx.buyer)).send({ userId: ctx.seller._id, postId: p._id, quantity: 2 });
    expect(res.status).toBe(200);
    expect(fakes.User.raw(ctx.buyer._id).cart).toHaveLength(1);
    expect(fakes.User.raw(ctx.buyer._id).cart[0].quantity).toBe(2);
    expect(fakes.User.raw(ctx.seller._id).cart || []).toHaveLength(0);
  });

  test('số lượng không hợp lệ -> 400', async () => {
    for (const quantity of [1.5, 0, 'abc', 5000]) {
      expect((await request(app).post('/api/users/cart').set(auth(ctx.buyer)).send({ postId: p._id, quantity })).status).toBe(400);
    }
    expect(fakes.User.raw(ctx.buyer._id).cart).toHaveLength(0);
  });

  test('yêu thích: user lấy từ token', async () => {
    const res = await request(app).post('/api/users/favorites').set(auth(ctx.buyer)).send({ userId: ctx.seller._id, postId: p._id });
    expect(res.status).toBe(200);
    expect((fakes.User.raw(ctx.buyer._id).favorites || []).map(String)).toContain(String(p._id));
  });
});
