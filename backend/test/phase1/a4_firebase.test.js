/**
 * A4 – /api/haipay/verify-firebase chỉ tin Firebase ID token đã xác minh; token ví không dùng được cho marketplace.
 */
jest.mock('../../utils/firebaseAdmin', () => ({
  isFirebaseConfigured: jest.fn(() => true),
  verifyFirebaseIdToken: jest.fn()
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const firebaseAdmin = require('../../utils/firebaseAdmin');
const { app, fakes, resetAll } = require('./serverHarness');

describe('A4 – verify-firebase', () => {
  let victim;

  beforeEach(() => {
    resetAll();
    firebaseAdmin.isFirebaseConfigured.mockReturnValue(true);
    firebaseAdmin.verifyFirebaseIdToken.mockReset();
    victim = fakes.User.seed({ name: 'Victim', email: 'v@x.vn', phone: '0912345678', walletBalance: 9000000 });
  });

  test('chỉ gửi số điện thoại (cách tấn công cũ), không idToken -> 401, không cấp token', async () => {
    const res = await request(app).post('/api/haipay/verify-firebase').send({ phoneNumber: '+84912345678', firebaseUid: 'x' });
    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
  });

  test('idToken sai -> 401', async () => {
    firebaseAdmin.verifyFirebaseIdToken.mockRejectedValue(Object.assign(new Error('bad'), { code: 'auth/argument-error' }));
    const res = await request(app).post('/api/haipay/verify-firebase').send({ idToken: 'forged', phoneNumber: '+84912345678' });
    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
  });

  test('chưa cấu hình Firebase -> 503', async () => {
    firebaseAdmin.isFirebaseConfigured.mockReturnValue(false);
    const res = await request(app).post('/api/haipay/verify-firebase').send({ idToken: 'any' });
    expect(res.status).toBe(503);
  });

  test('idToken hợp lệ -> số điện thoại lấy từ token (bỏ qua phoneNumber trong body), token có aud haipay', async () => {
    const attacker = fakes.User.seed({ name: 'Attacker', email: 'a@x.vn', phone: '0987000111' });
    firebaseAdmin.verifyFirebaseIdToken.mockResolvedValue({ uid: 'uid-attacker', phone_number: '+84987000111' });
    const res = await request(app).post('/api/haipay/verify-firebase').send({ idToken: 'ok', phoneNumber: '+84912345678' });
    expect(res.status).toBe(200);
    expect(String(res.body.user._id)).toBe(String(attacker._id));
    expect(String(res.body.user._id)).not.toBe(String(victim._id));
    const decoded = jwt.decode(res.body.token);
    expect(decoded.aud).toBe('haipay');
    expect(decoded.sessionType).toBe('HAIPAY_WALLET');

    // token ví không dùng được cho API marketplace
    const market = await request(app).get(`/api/users/${attacker._id}/orders`).set('Authorization', `Bearer ${res.body.token}`);
    expect(market.status).toBe(401);
    // nhưng dùng được cho API ví
    const tx = await request(app).get(`/api/users/${attacker._id}/transactions`).set('Authorization', `Bearer ${res.body.token}`);
    expect(tx.status).toBe(200);
  });
});
