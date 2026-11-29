/**
 * Automated Backend QA Test Suite: GHN Real-time Shipping Webhook
 * File: backend/webhook.test.js
 *
 * B6: webhook bắt buộc header x-ghn-token = GHN_WEBHOOK_TOKEN; đổi trạng thái qua transitionOrder,
 * hủy / hoàn hàng qua cancelOrder; bỏ qua đơn đã đóng; chỉ trả { ok: true }.
 */
process.env.GHN_WEBHOOK_TOKEN = 'ghn-webhook-test-token';
const request = require('supertest');
jest.mock('./services/chatbotService', () => ({
  ...jest.requireActual('./services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, resetAll } = require('./test/phase2/harness');
const { seedBasics, ADDRESS } = require('./test/phase2/helpers');

const TOKEN = 'ghn-webhook-test-token';

function seedOrder(ctx, extra = {}) {
  return fakes.Order.seed({
    buyer: ctx.buyer._id, buyerId: ctx.buyer._id, seller: ctx.seller._id, sellerId: ctx.seller._id,
    orderItems: [], itemsSubtotal: 100000, shippingFee: 30000, totalPrice: 130000,
    commissionRate: 5, platformFee: 5000, sellerReceive: 95000,
    phone: ADDRESS.phone, address: 'x', shippingAddress: ADDRESS,
    paymentMethod: 'HAIPAY', paymentStatus: 'escrow', status: 'Processing', trackingLogs: [], ...extra
  });
}

function hook(body, token = TOKEN) {
  const req = request(app).post('/api/webhook/ghn').send(body);
  return token === null ? req : req.set('x-ghn-token', token);
}

describe('POST /api/webhook/ghn - GHN Real-time Shipping Tracking Webhook', () => {
  let ctx;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes);
    fakes.User.raw(ctx.seller._id).pendingBalance = 95000;
  });

  test('B6: không có token hoặc token sai -> 401, không đổi gì', async () => {
    const order = seedOrder(ctx);
    expect((await hook({ ClientOrderCode: order._id, Status: 'delivered' }, null)).status).toBe(401);
    expect((await hook({ ClientOrderCode: order._id, Status: 'delivered' }, 'sai-token')).status).toBe(401);
    expect(fakes.Order.raw(order._id).status).toBe('Processing');
    expect(fakes.Order.raw(order._id).trackingLogs).toHaveLength(0);
  });

  test('Case 1: delivering -> push trackingLogs, Processing -> Shipped, chỉ trả { ok: true }', async () => {
    const order = seedOrder(ctx);
    const res = await hook({ ClientOrderCode: order._id, OrderCode: 'GHN1', Status: 'delivering', Reason: 'Đang giao' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    const saved = fakes.Order.raw(order._id);
    expect(saved.shippingStatus).toBe('delivering');
    expect(saved.trackingLogs).toHaveLength(1);
    expect(saved.trackingLogs[0].description).toBe('Đang giao');
    expect(saved.trackingCode).toBe('GHN1');
    expect(saved.status).toBe('Shipped');
  });

  test('Case 2: delivered -> Delivered (deliveredAt)', async () => {
    const order = seedOrder(ctx, { status: 'Shipped' });
    expect((await hook({ ClientOrderCode: order._id, Status: 'delivered' })).status).toBe(200);
    expect(fakes.Order.raw(order._id).status).toBe('Delivered');
    expect(fakes.Order.raw(order._id).deliveredAt).toBeTruthy();
  });

  test('B6: delivered cho đơn đã Cancelled -> không đổi', async () => {
    const order = seedOrder(ctx, { status: 'Cancelled', paymentStatus: 'refunded' });
    expect((await hook({ ClientOrderCode: order._id, Status: 'delivered' })).status).toBe(200);
    expect(fakes.Order.raw(order._id).status).toBe('Cancelled');
  });

  test('B6: cancel sau khi đã giải ngân -> không đổi, không hoàn tiền', async () => {
    const order = seedOrder(ctx, { status: 'Completed', paymentStatus: 'released' });
    expect((await hook({ ClientOrderCode: order._id, Status: 'cancel' })).status).toBe(200);
    expect(fakes.Order.raw(order._id).status).toBe('Completed');
    expect(fakes.Order.raw(order._id).paymentStatus).toBe('released');
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(0);
  });

  test('B6: cancel / return cho đơn đang mở -> cancelOrder (hoàn tiền escrow 1 lần, kể cả GHN gửi lặp)', async () => {
    const order = seedOrder(ctx, { status: 'Shipped' });
    await hook({ ClientOrderCode: order._id, Status: 'return' });
    await hook({ ClientOrderCode: order._id, Status: 'returned' });
    expect(fakes.Order.raw(order._id).status).toBe('Cancelled');
    expect(fakes.Order.raw(order._id).paymentStatus).toBe('refunded');
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(130000);
    expect(fakes.User.raw(ctx.seller._id).pendingBalance).toBe(0);
  });

  test('Case 3 (Validation): thiếu ClientOrderCode hoặc Status -> 400', async () => {
    expect((await hook({ Status: 'delivered' })).status).toBe(400);
    expect((await hook({ ClientOrderCode: '66b998877665544332211000' })).status).toBe(400);
  });

  test('Case 4: đơn không tồn tại -> 200 { ok: true } (không lộ thông tin)', async () => {
    const res = await hook({ ClientOrderCode: '66b998877665544332211000', Status: 'delivered' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  test('Case 5 (Database Error): lỗi DB -> 500 { ok: false }', async () => {
    const Order = require('./models/Order');
    const orig = Order.findById;
    Order.findById = jest.fn(() => { throw new Error('DB down'); });
    const res = await hook({ ClientOrderCode: '66b998877665544332211000', Status: 'delivered' });
    Order.findById = orig;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ ok: false });
  });
});
