/**
 * B9 – Một nguồn phí sàn; snapshot phí trên đơn; phí chỉ tính trên tiền hàng.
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
const { orderSellerReceive, orderPlatformFee, computeOrderFees } = require('../../utils/fees');

describe('B9 – phí sàn', () => {
  let ctx;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes);
  });

  test('admin lưu phí sàn 8% -> /api/settings trả 8, đơn mới snapshot 8% trên tiền hàng', async () => {
    const save = await request(app).put('/api/admin/settings')
      .set('Authorization', `Bearer ${tokenFor(ctx.admin)}`).send({ commissionRate: 8 });
    expect(save.status).toBe(200);
    expect(fakes.Settings.all()[0].platformFeePercentage).toBe(8);
    const pub = await request(app).get('/api/settings');
    expect(pub.body.commissionRate).toBe(8);

    const p = seedProduct(fakes, ctx.seller, { price: 123456 });
    const res = await request(app).post('/api/checkout')
      .set('Authorization', `Bearer ${tokenFor(ctx.buyer)}`)
      .send({ items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'COD' });
    expect(res.status).toBe(200);
    const order = fakes.Order.all()[0];
    expect(order.itemsSubtotal).toBe(123456);
    expect(order.shippingFee).toBe(30000);
    expect(order.commissionRate).toBe(8);
    expect(order.platformFee).toBe(Math.round(123456 * 0.08));
    expect(order.sellerReceive).toBe(123456 - Math.round(123456 * 0.08));
  });

  test('phí sàn ngoài 0..50 -> 400', async () => {
    const res = await request(app).put('/api/admin/settings')
      .set('Authorization', `Bearer ${tokenFor(ctx.admin)}`).send({ platformFeePercentage: 90 });
    expect(res.status).toBe(400);
  });

  test('dashboard seller tính doanh thu theo snapshot', async () => {
    fakes.Order.seed({ sellerId: ctx.seller._id, seller: ctx.seller._id, buyer: ctx.buyer._id, status: 'Completed', totalPrice: 130000, itemsSubtotal: 100000, shippingFee: 30000, commissionRate: 10, platformFee: 10000, sellerReceive: 90000 });
    const res = await request(app).get('/api/seller/dashboard').set('Authorization', `Bearer ${tokenFor(ctx.seller)}`);
    expect(res.status).toBe(200);
    expect(res.body.stats.revenue).toBe(90000);
  });

  test('helper: đơn cũ không có snapshot dùng công thức cũ 95% totalPrice', () => {
    expect(orderSellerReceive({ totalPrice: 100001 })).toBe(Math.round(100001 * 0.95));
    expect(orderPlatformFee({ totalPrice: 100001 })).toBe(100001 - Math.round(100001 * 0.95));
    expect(computeOrderFees(99999, 5)).toEqual({ commissionRate: 5, platformFee: 5000, sellerReceive: 94999 });
  });
});
