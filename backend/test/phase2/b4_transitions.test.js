/**
 * B4 – Bảng chuyển trạng thái đơn theo vai trò (transitionOrder).
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
jest.mock('../../services/shipping', () => ({
  ...jest.requireActual('../../services/shipping'),
  createShipmentForOrder: jest.fn(async () => ({ provider: 'mock', carrier: 'Mock', trackingCode: 'MOCK123' }))
}));
const { app, fakes, tokenFor, resetAll } = require('./harness');
const { seedBasics, ADDRESS } = require('./helpers');
const notificationService = require('../../utils/notificationService');
const { transitionOrder } = require('../../services/orderService');

function seedOrder(ctx, extra = {}) {
  return fakes.Order.seed({
    buyer: ctx.buyer._id, buyerId: ctx.buyer._id, seller: ctx.seller._id, sellerId: ctx.seller._id,
    orderItems: [{ productId: '000000000000000000000001', name: 'Áo', price: 100000, quantity: 1 }],
    itemsSubtotal: 100000, shippingFee: 30000, totalPrice: 130000, phone: ADDRESS.phone, address: 'x', shippingAddress: ADDRESS,
    paymentMethod: 'COD', paymentStatus: 'unpaid', status: 'Pending', ...extra
  });
}
function sellerStatus(ctx, order, status) {
  return request(app).put(`/api/seller/orders/${order._id}/status`).set('Authorization', `Bearer ${tokenFor(ctx.seller)}`).send({ status });
}

describe('B4 – transitionOrder', () => {
  let ctx;
  beforeEach(() => {
    resetAll();
    notificationService.sendNotification.mockClear();
    ctx = seedBasics(fakes);
  });

  test('người bán không được tự chuyển Delivered / Completed', async () => {
    const shipped = seedOrder(ctx, { status: 'Shipped' });
    expect((await sellerStatus(ctx, shipped, 'Delivered')).status).toBe(400);
    const delivered = seedOrder(ctx, { status: 'Delivered' });
    expect((await sellerStatus(ctx, delivered, 'Completed')).status).toBe(400);
    expect(fakes.Order.raw(shipped._id).status).toBe('Shipped');
    expect(fakes.Order.raw(delivered._id).status).toBe('Delivered');
  });

  test('Processing chỉ khi COD hoặc đã escrow; không nhảy cóc Pending -> Shipped', async () => {
    const vnpayUnpaid = seedOrder(ctx, { paymentMethod: 'VNPAY' });
    expect((await sellerStatus(ctx, vnpayUnpaid, 'Processing')).status).toBe(400);
    expect(fakes.Order.raw(vnpayUnpaid._id).status).toBe('Pending');

    const cod = seedOrder(ctx);
    expect((await sellerStatus(ctx, cod, 'Shipped')).status).toBe(400);
    expect((await sellerStatus(ctx, cod, 'Processing')).status).toBe(200);
    expect(fakes.Order.raw(cod._id).status).toBe('Processing');
    expect((await sellerStatus(ctx, cod, 'Shipped')).status).toBe(200);
    expect(fakes.Order.raw(cod._id).status).toBe('Shipped');
  });

  test('/api/orders/:id/confirm gửi thông báo tới người mua', async () => {
    const paid = seedOrder(ctx, { paymentMethod: 'VNPAY', paymentStatus: 'escrow' });
    const res = await request(app).put(`/api/orders/${paid._id}/confirm`).set('Authorization', `Bearer ${tokenFor(ctx.seller)}`);
    expect(res.status).toBe(200);
    expect(fakes.Order.raw(paid._id).status).toBe('Processing');
    const recipients = notificationService.sendNotification.mock.calls.map((c) => String(c[0]));
    expect(recipients).toContain(String(ctx.buyer._id));
  });

  test('người mua bấm Đã nhận hàng: Shipped -> Completed; người khác không được', async () => {
    const order = seedOrder(ctx, { status: 'Shipped' });
    const stranger = fakes.User.seed({ name: 'X', role: 'Khách hàng' });
    expect((await request(app).put(`/api/orders/${order._id}/receive`).set('Authorization', `Bearer ${tokenFor(stranger)}`)).status).toBe(403);
    const res = await request(app).put(`/api/orders/${order._id}/receive`).set('Authorization', `Bearer ${tokenFor(ctx.buyer)}`);
    expect(res.status).toBe(200);
    expect(fakes.Order.raw(order._id).status).toBe('Completed');
    expect(fakes.Order.raw(order._id).deliveredAt).toBeTruthy();
    expect(fakes.Order.raw(order._id).completedAt).toBeTruthy();
  });

  test('/ship: người bán khác -> 403; đơn chưa thanh toán -> 400', async () => {
    const otherSeller = fakes.User.seed({ name: 'Shop B', role: 'Khách hàng', isSeller: true, sellerStatus: 'approved' });
    const order = seedOrder(ctx);
    const r1 = await request(app).post(`/api/seller/orders/${order._id}/ship`).set('Authorization', `Bearer ${tokenFor(otherSeller)}`);
    expect(r1.status).toBe(403);
    const unpaid = seedOrder(ctx, { paymentMethod: 'VNPAY' });
    const r2 = await request(app).post(`/api/seller/orders/${unpaid._id}/ship`).set('Authorization', `Bearer ${tokenFor(ctx.seller)}`);
    expect(r2.status).toBe(400);
    expect(fakes.Order.raw(unpaid._id).status).toBe('Pending');
  });

  test('admin cũng phải theo bảng: Pending -> Completed bị từ chối', async () => {
    const order = seedOrder(ctx);
    await expect(transitionOrder(order._id, 'Completed', { role: 'admin' })).rejects.toMatchObject({ status: 409 });
    expect(fakes.Order.raw(order._id).status).toBe('Pending');
  });

  test('2 lệnh chuyển song song cùng trạng thái -> chỉ 1 thành công', async () => {
    const order = seedOrder(ctx, { status: 'Processing' });
    const results = await Promise.allSettled([
      transitionOrder(order._id, 'Shipped', { role: 'seller', userId: ctx.seller._id }),
      transitionOrder(order._id, 'Shipped', { role: 'seller', userId: ctx.seller._id })
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
});
