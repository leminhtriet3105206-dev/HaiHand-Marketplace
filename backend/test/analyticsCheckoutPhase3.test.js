/**
 * PHASE 3 (analytics) – checkout phát đúng 1 order_placed cho mỗi đơn con và không hỏng khi analytics lỗi.
 * C8: viết lại trên harness model giả lập (bản cũ mock theo luồng checkout trước Phase 2 nên treo/timeout).
 */
const request = require('supertest');
jest.mock('../services/chatbotService', () => ({
  ...jest.requireActual('../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
jest.mock('../services/shipping', () => ({
  ...jest.requireActual('../services/shipping'),
  quotePackage: jest.fn(async () => ({ fee: 30000, provider: 'mock', carrier: 'Mock' })),
  createShipmentForOrder: jest.fn(async () => ({ provider: 'mock', carrier: 'Mock', trackingCode: 'MOCK1' }))
}));
jest.mock('../analytics/track', () => ({ trackServerEvent: jest.fn() }));

const { trackServerEvent } = require('../analytics/track');
const { app, fakes, tokenFor, resetAll } = require('./phase2/harness');
const { seedBasics, seedProduct } = require('./phase2/helpers');

describe('PHASE 3 - Server-side Conversion Hooks (checkoutController)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAll();
  });

  test('Tạo đơn multi-vendor phát đúng 1 order_placed cho mỗi đơn con và không hỏng khi analytics lỗi', async () => {
    const { seller, buyer } = seedBasics(fakes);
    const seller2 = fakes.User.seed({ name: 'Shop B', isSeller: true, sellerStatus: 'approved', walletBalance: 0, pendingBalance: 0 });
    const p1 = seedProduct(fakes, seller, { title: 'Áo thun', name: 'Áo thun', price: 100000, stockQuantity: 10, quantity: 10 });
    const p2 = seedProduct(fakes, seller2, { title: 'Quần jean', name: 'Quần jean', price: 200000, stockQuantity: 5, quantity: 5 });

    // Giả lập trackServerEvent trả về rejected promise (lỗi ghi DB)
    trackServerEvent.mockRejectedValue(new Error('Analytics DB down'));

    const res = await request(app)
      .post('/api/checkout')
      .set('Authorization', `Bearer ${tokenFor(buyer)}`)
      .set('x-hh-sid', 'sess_1')
      .set('x-hh-aid', 'anon_1')
      .send({ paymentMethod: 'COD', items: [{ productId: p1._id, quantity: 1 }, { productId: p2._id, quantity: 2 }] });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(expect.objectContaining({ success: true }));
    const placed = trackServerEvent.mock.calls.filter(([name]) => name === 'order_placed');
    expect(placed).toHaveLength(2);
    for (const [, opts] of placed) {
      expect(opts).toEqual(expect.objectContaining({ sessionId: 'sess_1', anonymousId: 'anon_1' }));
      expect(opts.props).toEqual(expect.objectContaining({ paymentMethod: 'COD' }));
    }
    expect(placed.map(([, o]) => o.props.itemCount).sort()).toEqual([1, 2]);
  });
});
