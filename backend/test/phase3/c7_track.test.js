/**
 * C7 – /api/track: client không gửi được 'purchase'; meta nhạy cảm bị lọc không phân biệt hoa/thường;
 * query tìm kiếm bị che PII; payment_success mang sessionId/anonymousId của lúc đặt hàng.
 */
const request = require('supertest');
const mongoose = require('mongoose');
const express = require('express');
const UserEvent = require('../../models/UserEvent');
const trackRouter = require('../../routes/track');

describe('C7 – POST /api/track', () => {
  let app; let saved;
  beforeAll(() => {
    // R2: routes/track.js cập nhật hồ sơ hành vi ở nền (setImmediate). Không có DB thì truy vấn chờ buffer 10s,
    // log sau khi Jest đã kết thúc và làm `jest` thoát mã 1. Tắt buffer để truy vấn đó lỗi ngay trong lúc test.
    mongoose.set('bufferCommands', false);
    app = express();
    app.use(express.json());
    app.use('/api', trackRouter);
  });
  beforeEach(() => {
    saved = [];
    jest.spyOn(UserEvent, 'insertMany').mockImplementation(async (docs) => { saved.push(...docs); return docs; });
  });
  afterEach(() => jest.restoreAllMocks());

  const send = (events) => request(app).post('/api/track').set('User-Agent', 'Mozilla/5.0').send({ events });

  test("bỏ sự kiện 'purchase' từ client", async () => {
    const res = await send([
      { type: 'purchase', anonymousId: 'anon_1', price: 999999 },
      { type: 'search', anonymousId: 'anon_1', query: 'ao' }
    ]);
    expect(res.status).toBe(200);
    expect(saved.map((e) => e.type)).toEqual(['search']);
  });

  test('meta nhạy cảm bị lọc kể cả viết hoa/thường khác', async () => {
    await send([{ type: 'search', anonymousId: 'anon_2', query: 'x', meta: { fullName: 'A', CardNumber: '4111', userEmail: 'a@b.c', ok: 'yes' } }]);
    expect(saved[0].meta).toEqual({ ok: 'yes' });
  });

  test('query tìm kiếm bị che email / số điện thoại', async () => {
    await send([{ type: 'search', anonymousId: 'anon_3', query: 'lien he a.b@gmail.com 0901234567 iphone' }]);
    expect(saved[0].query).not.toMatch(/gmail|0901234567/);
    expect(saved[0].query).toContain('iphone');
  });
});

describe('C7 – payment_success mang id phiên analytics', () => {
  test('PaymentSession lưu và settle truyền sessionId/anonymousId', async () => {
    jest.resetModules();
    const calls = [];
    jest.doMock('../../analytics/track', () => ({ trackServerEvent: jest.fn(async (name, opts) => { calls.push([name, opts]); }) }));
    const { fakes, resetAll } = require('../phase2/harness');
    const { seedBasics, seedProduct } = require('../phase2/helpers');
    const { settlePaymentSession } = require('../../controllers/checkoutController');
    resetAll();
    const ctx = seedBasics(fakes);
    seedProduct(fakes, ctx.seller);
    const order = fakes.Order.seed({ buyerId: ctx.buyer._id, sellerId: ctx.seller._id, totalPrice: 100000, status: 'Pending', paymentStatus: 'unpaid', paymentMethod: 'VNPAY', items: [] });
    fakes.PaymentSession.seed({ parentOrderId: 'P1', buyer: ctx.buyer._id, orderIds: [order._id], amount: 100000, method: 'VNPAY', status: 'pending', analyticsSessionId: 'sess_1', analyticsAnonymousId: 'anon_1', purchasedItems: [] });
    await settlePaymentSession('P1', { paymentMethod: 'VNPAY' });
    await new Promise((r) => setImmediate(r));
    const evt = calls.find(([n]) => n === 'payment_success');
    expect(evt).toBeTruthy();
    expect(evt[1]).toMatchObject({ sessionId: 'sess_1', anonymousId: 'anon_1' });
  });
});
