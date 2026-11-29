/**
 * B10 – GET /api/haipay/status cho trang thanh toán.
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll } = require('./harness');

describe('B10 – /api/haipay/status', () => {
  let user;
  beforeEach(() => {
    resetAll();
    user = fakes.User.seed({ name: 'Buyer', role: 'Khách hàng', walletBalance: 250000, isWalletActive: true });
  });

  test('đăng nhập -> trả isWalletActive và walletBalance từ DB', async () => {
    const res = await request(app).get('/api/haipay/status').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ isWalletActive: true, walletBalance: 250000 });
  });

  test('không token -> 401; token ví HaiPay -> 401', async () => {
    expect((await request(app).get('/api/haipay/status')).status).toBe(401);
    const walletToken = tokenFor(user, { sessionType: 'HAIPAY_WALLET', aud: 'haipay' });
    expect((await request(app).get('/api/haipay/status').set('Authorization', `Bearer ${walletToken}`)).status).toBe(401);
  });
});
