/**
 * C3 – Mọi thông báo người dùng đi qua sendNotification (collection Notification mà frontend đọc),
 * không còn ghi vào UserNotification (không ai đọc).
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
const notificationService = require('../../utils/notificationService');

fakes.Follow = fakes.Follow || patchModel(mongoose.model('Follow'));

describe('C3 – thông báo hợp nhất', () => {
  let ctx; let p;
  beforeEach(() => {
    resetAll();
    notificationService.sendNotification.mockClear();
    ctx = seedBasics(fakes);
    p = seedProduct(fakes, ctx.seller);
  });
  const calledFor = (userId, titlePart) => notificationService.sendNotification.mock.calls
    .some(([target, title]) => String(target) === String(userId) && String(title).includes(titlePart));

  test('theo dõi -> sendNotification cho người được theo dõi', async () => {
    const res = await request(app).post('/api/users/follow').set('Authorization', `Bearer ${tokenFor(ctx.buyer)}`).send({ followingId: ctx.seller._id });
    expect(res.status).toBe(200);
    expect(calledFor(ctx.seller._id, 'theo dõi')).toBe(true);
    expect(fakes.UserNotification.all()).toHaveLength(0);
  });

  test('giải ngân -> sendNotification cho người bán', async () => {
    const order = fakes.Order.seed({
      buyerId: ctx.buyer._id, buyer: ctx.buyer._id, sellerId: ctx.seller._id, seller: ctx.seller._id,
      items: [{ product: p._id, quantity: 1, price: 100000 }], totalPrice: 100000, status: 'Completed', paymentStatus: 'escrow',
      paymentMethod: 'HAIPAY', sellerReceive: 95000, platformFee: 5000, platformFeePercent: 5
    });
    fakes.User.raw(ctx.seller._id).pendingBalance = 95000;
    const res = await request(app).post(`/api/admin/release-funds/${order._id}`).set('Authorization', `Bearer ${tokenFor(ctx.admin, { role: 'Admin' })}`);
    expect(res.status).toBe(200);
    expect(calledFor(ctx.seller._id, 'HaiPay')).toBe(true);
    expect(fakes.UserNotification.all()).toHaveLength(0);
  });

  test('hoàn tiền -> sendNotification cho người mua', async () => {
    const order = fakes.Order.seed({
      buyerId: ctx.buyer._id, buyer: ctx.buyer._id, sellerId: ctx.seller._id, seller: ctx.seller._id,
      items: [{ product: p._id, quantity: 1, price: 100000 }], totalPrice: 100000, status: 'Cancelled', paymentStatus: 'escrow', paymentMethod: 'HAIPAY'
    });
    const res = await request(app).post(`/api/admin/refund-order/${order._id}`).set('Authorization', `Bearer ${tokenFor(ctx.admin, { role: 'Admin' })}`);
    expect(res.status).toBe(200);
    expect(calledFor(ctx.buyer._id, 'tiền hoàn')).toBe(true);
    expect(fakes.UserNotification.all()).toHaveLength(0);
  });
});
