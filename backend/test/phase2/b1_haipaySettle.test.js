/**
 * B1 – Thanh toán HaiPay phải chạy settle: escrow, trừ kho 1 lần, cộng pendingBalance người bán,
 * trừ ví người mua. settle idempotent; đơn bị hủy trước khi tiền về thì được hoàn tiền.
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
jest.mock('../../services/shipping', () => ({
  ...jest.requireActual('../../services/shipping'),
  quotePackage: jest.fn(async () => ({ fee: 30000, provider: 'mock', carrier: 'Mock' }))
}));
const { app, fakes, tokenFor, resetAll } = require('./harness');
const { seedBasics, seedProduct } = require('./helpers');
const { settlePaymentSession } = require('../../controllers/checkoutController');

function checkout(user, body) {
  return request(app).post('/api/checkout').set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
}

describe('B1 – settle thanh toán', () => {
  let ctx;
  let p;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes, { wallet: 1000000 });
    p = seedProduct(fakes, ctx.seller, { price: 200000, stockQuantity: 5, quantity: 5 });
    fakes.User.raw(ctx.buyer._id).cart = [{ product: p._id, quantity: 2 }];
  });

  test('HAIPAY checkout -> escrow, kho giảm đúng 1 lần, pendingBalance người bán tăng đúng, ví người mua giảm', async () => {
    const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 2 }], paymentMethod: 'HAIPAY' });
    expect(res.status).toBe(200);
    const order = fakes.Order.all()[0];
    const session = fakes.PaymentSession.all()[0];
    expect(session.status).toBe('paid');
    expect(order.paymentStatus).toBe('escrow');
    expect(order.stockDeducted).toBe(true);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(3);
    expect(order.sellerReceive).toBe(400000 - 20000);
    expect(fakes.User.raw(ctx.seller._id).pendingBalance).toBe(380000);
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(1000000 - 430000);
    expect(fakes.User.raw(ctx.buyer._id).cart).toHaveLength(0);
    const debit = fakes.Transaction.all().filter((t) => t.type === 'Thanh toán đơn hàng');
    expect(debit).toHaveLength(1);
    expect(debit[0].amount).toBe(-430000);

    // settle gọi lại (IPN lặp) -> không cộng thêm
    await settlePaymentSession(session.parentOrderId, {});
    expect(fakes.User.raw(ctx.seller._id).pendingBalance).toBe(380000);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(3);
  });

  test('VNPAY: settle song song 2 lần -> kho trừ 1 lần, pendingBalance cộng 1 lần', async () => {
    const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'VNPAY' });
    expect(res.status).toBe(200);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(5); // VNPAY chưa trừ kho khi chưa trả tiền
    const { parentOrderId } = res.body;
    await Promise.all([settlePaymentSession(parentOrderId, {}), settlePaymentSession(parentOrderId, {})]);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(4);
    expect(fakes.User.raw(ctx.seller._id).pendingBalance).toBe(190000);
    expect(fakes.Order.all()[0].paymentStatus).toBe('escrow');
  });

  test('VNPAY: đơn đã hủy trước khi tiền về -> hoàn tiền ví người mua 1 lần, không cộng người bán', async () => {
    const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'VNPAY' });
    const order = fakes.Order.all()[0];
    order.status = 'Cancelled';
    await settlePaymentSession(res.body.parentOrderId, {});
    await settlePaymentSession(res.body.parentOrderId, {});
    expect(fakes.Order.raw(order._id).paymentStatus).toBe('refunded');
    expect(fakes.User.raw(ctx.buyer._id).walletBalance).toBe(1000000 + 230000);
    expect(fakes.User.raw(ctx.seller._id).pendingBalance).toBe(0);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(5);
  });
});
