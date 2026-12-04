/**
 * Đánh giá theo từng sản phẩm (2026-12-04): trang sản phẩm chỉ hiện đánh giá của đúng sản phẩm đó,
 * người mua đánh giá từng sản phẩm trong đơn đã hoàn thành.
 */
const request = require('supertest');
const mongoose = require('mongoose');
jest.mock('../services/chatbotService', () => ({
  ...jest.requireActual('../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll } = require('./phase2/harness');
const { patchModel } = require('./phase1/fakeModel');
const { seedBasics, seedProduct } = require('./phase2/helpers');
const { orderProductLines } = require('../routes/reviews');

fakes.Review = fakes.Review || patchModel(mongoose.model('Review'));

const auth = (u) => ({ Authorization: `Bearer ${tokenFor(u)}` });

describe('Đánh giá theo sản phẩm', () => {
  let ctx; let p1; let p2; let p3; let order;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes);
    p1 = seedProduct(fakes, ctx.seller, { title: 'Áo khoác', images: ['a.jpg'] });
    p2 = seedProduct(fakes, ctx.seller, { title: 'Quần jean', images: ['q.jpg'] });
    p3 = seedProduct(fakes, ctx.seller, { title: 'Giày (không ai mua)' });
    order = fakes.Order.seed({
      buyerId: ctx.buyer._id, user: ctx.buyer._id, sellerId: ctx.seller._id, seller: ctx.seller._id,
      orderItems: [
        { productId: p1._id, name: 'Áo khoác', image: 'a.jpg', price: 100000, quantity: 1 },
        { productId: p2._id, name: 'Quần jean', image: 'q.jpg', price: 200000, quantity: 2 }
      ],
      totalPrice: 500000, status: 'Completed', isReviewed: false
    });
  });

  const post = (u, body) => request(app).post('/api/reviews').set(auth(u)).send({ orderId: order._id, rating: 5, comment: 'Tốt', ...body });

  test('đơn nhiều sản phẩm: phải chọn sản phẩm, sản phẩm ngoài đơn bị từ chối', async () => {
    expect((await post(ctx.buyer)).status).toBe(400);
    expect((await post(ctx.buyer, { productId: p3._id })).status).toBe(400);
    expect(fakes.Review.all()).toHaveLength(0);
  });

  test('đánh giá từng sản phẩm; đủ hết thì đơn isReviewed; đánh giá lại -> 409', async () => {
    const r1 = await post(ctx.buyer, { productId: p1._id, rating: 4, comment: 'Áo ấm' });
    expect(r1.status).toBe(200);
    expect(r1.body.orderReviewed).toBe(false);
    expect(fakes.Order.raw(order._id).isReviewed).toBe(false);
    expect((await post(ctx.buyer, { productId: p1._id })).status).toBe(409);

    const r2 = await post(ctx.buyer, { productId: p2._id, rating: 2, comment: 'Hơi chật' });
    expect(r2.status).toBe(200);
    expect(r2.body.orderReviewed).toBe(true);
    expect(fakes.Order.raw(order._id).isReviewed).toBe(true);

    const all = fakes.Review.all();
    expect(all).toHaveLength(2);
    const rv = all.find((r) => String(r.product) === String(p1._id));
    expect(rv.productName).toBe('Áo khoác');
    expect(String(rv.seller)).toBe(String(ctx.seller._id));
    expect(String(rv.buyer)).toBe(String(ctx.buyer._id));
  });

  test('GET /api/reviews/product/:id chỉ trả đánh giá của đúng sản phẩm đó', async () => {
    await post(ctx.buyer, { productId: p1._id, rating: 4, comment: 'Áo ấm' });
    await post(ctx.buyer, { productId: p2._id, rating: 2, comment: 'Hơi chật' });

    const a = await request(app).get(`/api/reviews/product/${p1._id}`);
    expect(a.status).toBe(200);
    expect(a.body.count).toBe(1);
    expect(a.body.avgRating).toBe(4);
    expect(a.body.reviews.map((r) => r.comment)).toEqual(['Áo ấm']);
    expect(a.body.distribution[4]).toBe(1);

    const none = await request(app).get(`/api/reviews/product/${p3._id}`);
    expect(none.body.count).toBe(0);
    expect(none.body.avgRating).toBeNull();
    expect(none.body.reviews).toEqual([]);

    expect((await request(app).get('/api/reviews/product/abc')).body.count).toBe(0);
  });

  test('đánh giá công khai không lộ dữ liệu riêng của người mua', async () => {
    fakes.User.raw(ctx.buyer._id).email = 'buyer@example.com';
    await post(ctx.buyer, { productId: p1._id });
    const res = await request(app).get(`/api/reviews/product/${p1._id}`);
    expect(JSON.stringify(res.body)).not.toContain('buyer@example.com');
  });

  test('GET /api/reviews/order/:id: chỉ người mua xem được, có trạng thái từng sản phẩm', async () => {
    expect((await request(app).get(`/api/reviews/order/${order._id}`)).status).toBe(401);
    expect((await request(app).get(`/api/reviews/order/${order._id}`).set(auth(ctx.seller))).status).toBe(403);

    await post(ctx.buyer, { productId: p1._id, rating: 3, comment: 'Tạm' });
    const res = await request(app).get(`/api/reviews/order/${order._id}`).set(auth(ctx.buyer));
    expect(res.status).toBe(200);
    expect(res.body.canReview).toBe(true);
    expect(res.body.items).toHaveLength(2);
    const [i1, i2] = res.body.items;
    expect(i1).toMatchObject({ productId: String(p1._id), name: 'Áo khoác', review: { rating: 3, comment: 'Tạm' } });
    expect(i2).toMatchObject({ productId: String(p2._id), name: 'Quần jean', review: null, quantity: 2 });
  });

  test('đơn chưa hoàn thành: xem được trang nhưng không gửi được', async () => {
    fakes.Order.raw(order._id).status = 'Shipped';
    const res = await request(app).get(`/api/reviews/order/${order._id}`).set(auth(ctx.buyer));
    expect(res.body.canReview).toBe(false);
    expect((await post(ctx.buyer, { productId: p1._id })).status).toBe(400);
  });
});

describe('orderProductLines', () => {
  test('ưu tiên orderItems, bỏ trùng; dự phòng items cho đơn cũ', () => {
    const a = new mongoose.Types.ObjectId();
    const b = new mongoose.Types.ObjectId();
    expect(orderProductLines({ orderItems: [{ productId: a, name: 'A' }, { productId: a }, { productId: b }] }).map((l) => l.productId))
      .toEqual([String(a), String(b)]);
    expect(orderProductLines({ items: [a, { product: b }] }).map((l) => l.productId)).toEqual([String(a), String(b)]);
    expect(orderProductLines({ items: ['not-an-id'] })).toEqual([]);
  });
});
