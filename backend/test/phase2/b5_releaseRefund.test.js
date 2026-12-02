/**
 * B5 – Giải ngân / hoàn tiền nguyên tử, idempotent, theo snapshot phí.
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll } = require('./harness');
const { seedBasics, ADDRESS } = require('./helpers');

function seedOrder(ctx, extra = {}) {
  return fakes.Order.seed({
    buyer: ctx.buyer._id, buyerId: ctx.buyer._id, seller: ctx.seller._id, sellerId: ctx.seller._id,
    orderItems: [], itemsSubtotal: 100000, shippingFee: 30000, totalPrice: 130000,
    commissionRate: 5, platformFee: 5000, sellerReceive: 95000,
    phone: ADDRESS.phone, address: 'x', shippingAddress: ADDRESS,
    paymentMethod: 'HAIPAY', paymentStatus: 'escrow', status: 'Completed', ...extra
  });
}

describe('B5 – release-funds / refund-order', () => {
  let ctx;
  let auth;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes);
    fakes.User.raw(ctx.seller._id).pendingBalance = 95000;
    auth = `Bearer ${tokenFor(ctx.admin)}`;
  });
  const release = (id) => request(app).post(`/api/admin/release-funds/${id}`).set('Authorization', auth);
  const refund = (id) => request(app).post(`/api/admin/refund-order/${id}`).set('Authorization', auth);

  test('giải ngân 2 lần (kể cả song song) -> chỉ trả 1 lần theo snapshot', async () => {
    const order = seedOrder(ctx);
    const [a, b] = await Promise.all([release(order._id), release(order._id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await release(order._id)).status).toBe(409);
    const seller = fakes.User.raw(ctx.seller._id);
    expect(seller.walletBalance).toBe(95000);
    expect(seller.pendingBalance).toBe(0);
    expect(fakes.Order.raw(order._id).paymentStatus).toBe('released');
    expect(fakes.Transaction.all().filter((t) => t.type === 'Giải ngân')).toHaveLength(1);
    expect(fakes.Revenue.all()).toHaveLength(1);
    expect(fakes.Revenue.all()[0].commissionAmount).toBe(5000);
  });

  test('chưa Completed (Delivered) -> 400; COD -> 400; không trả tiền', async () => {
    const delivered = seedOrder(ctx, { status: 'Delivered' });
    expect((await release(delivered._id)).status).toBe(400);
    const cod = seedOrder(ctx, { paymentMethod: 'COD', paymentStatus: 'unpaid' });
    expect((await release(cod._id)).status).toBe(400);
    expect(fakes.User.raw(ctx.seller._id).walletBalance).toBe(0);
  });

  test('đã hủy (refunded) rồi admin hoàn tiền -> 409, không hoàn lần 2', async () => {
    const order = seedOrder(ctx, { status: 'Pending' });
    const c = await request(app).put(`/api/orders/${order._id}/cancel`).set('Authorization', `Bearer ${tokenFor(ctx.buyer)}`);
    expect(c.status).toBe(200);
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(130000);
    expect((await refund(order._id)).status).toBe(409);
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(130000);
  });

  test('đơn chưa thanh toán -> 400; đã giải ngân -> 409', async () => {
    const unpaid = seedOrder(ctx, { status: 'Cancelled', paymentStatus: 'unpaid', paymentMethod: 'VNPAY' });
    expect((await refund(unpaid._id)).status).toBe(400);
    const released = seedOrder(ctx, { paymentStatus: 'released' });
    expect((await refund(released._id)).status).toBe(409);
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(0);
  });

  test('admin hoàn tiền đơn escrow đang mở -> hủy đơn + hoàn đúng 1 lần (song song)', async () => {
    const order = seedOrder(ctx, { status: 'Processing' });
    const [a, b] = await Promise.all([refund(order._id), refund(order._id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(130000);
    expect(fakes.User.raw(ctx.seller._id).pendingBalance).toBe(0);
    expect(fakes.Order.raw(order._id).status).toBe('Cancelled');
  });
});
