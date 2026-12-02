/**
 * B3 – Hủy đơn tập trung: cổng nguyên tử, hoàn tiền escrow đúng 1 lần, trả kho chỉ khi đã trừ.
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
jest.mock('../../services/shipping', () => ({
  ...jest.requireActual('../../services/shipping'),
  quotePackage: jest.fn(async () => ({ fee: 30000, provider: 'mock', carrier: 'Mock' })),
  createShipmentForOrder: jest.fn(async () => ({ provider: 'mock', carrier: 'Mock', trackingCode: 'MOCK1' }))
}));
const { app, fakes, tokenFor, resetAll } = require('./harness');
const { seedBasics, seedProduct } = require('./helpers');

function checkout(user, body) {
  return request(app).post('/api/checkout').set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
}
function cancel(user, orderId) {
  return request(app).put(`/api/orders/${orderId}/cancel`).set('Authorization', `Bearer ${tokenFor(user)}`).send({ reason: 'Đổi ý' });
}

describe('B3 – cancelOrder', () => {
  let ctx;
  let p;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes, { wallet: 1000000 });
    p = seedProduct(fakes, ctx.seller, { price: 200000, stockQuantity: 5, quantity: 5 });
  });

  test('hủy đơn VNPAY chưa thanh toán -> kho KHÔNG tăng', async () => {
    const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 2 }], paymentMethod: 'VNPAY' });
    expect(res.status).toBe(200);
    const order = fakes.Order.all()[0];
    const c = await cancel(ctx.buyer, order._id);
    expect(c.status).toBe(200);
    expect(fakes.Order.raw(order._id).status).toBe('Cancelled');
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(5);
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(1000000);
  });

  test('hủy đơn escrow bằng 2 request song song -> hoàn tiền đúng 1 lần, kho trả 1 lần', async () => {
    const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 2 }], paymentMethod: 'HAIPAY' });
    expect(res.status).toBe(200);
    const order = fakes.Order.all()[0];
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(1000000 - 430000);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(3);
    expect(fakes.User.raw(ctx.seller._id).pendingBalance).toBe(380000);

    const [a, b] = await Promise.all([cancel(ctx.buyer, order._id), cancel(ctx.buyer, order._id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(1000000);
    expect(fakes.User.raw(ctx.seller._id).pendingBalance).toBe(0);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(5);
    expect(fakes.Order.raw(order._id).paymentStatus).toBe('refunded');
    expect(fakes.Transaction.all().filter((t) => t.type === 'Hoàn tiền')).toHaveLength(1);
  });

  test('pendingBalance người bán không bị âm khi hoàn tiền', async () => {
    await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'HAIPAY' });
    const order = fakes.Order.all()[0];
    fakes.User.raw(ctx.seller._id).pendingBalance = 1000;
    expect((await cancel(ctx.buyer, order._id)).status).toBe(200);
    expect(fakes.User.raw(ctx.seller._id).pendingBalance).toBe(0);
  });

  test('COD hủy -> trả kho; đơn đang giao thì người mua không hủy được', async () => {
    await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'COD' });
    const order = fakes.Order.all()[0];
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(4);
    expect((await cancel(ctx.buyer, order._id)).status).toBe(200);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(5);

    const shipped = fakes.Order.seed({ ...fakes.Order.raw(order._id), _id: undefined, status: 'Shipped', stockDeducted: true });
    expect((await cancel(ctx.buyer, shipped._id)).status).toBe(409);
    expect(fakes.Order.raw(shipped._id).status).toBe('Shipped');
  });

  test('seller hủy qua /api/seller/orders/:id/status -> hoàn tiền escrow', async () => {
    await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'HAIPAY' });
    const order = fakes.Order.all()[0];
    const res = await request(app).put(`/api/seller/orders/${order._id}/status`)
      .set('Authorization', `Bearer ${tokenFor(ctx.seller)}`).send({ status: 'Cancelled', cancelReason: 'Hết hàng' });
    expect(res.status).toBe(200);
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(1000000);
    expect(fakes.Order.raw(order._id).paymentStatus).toBe('refunded');
  });

  test('người lạ không hủy được', async () => {
    await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'COD' });
    const stranger = fakes.User.seed({ name: 'X', role: 'Khách hàng' });
    expect((await cancel(stranger, fakes.Order.all()[0]._id)).status).toBe(403);
  });
});
