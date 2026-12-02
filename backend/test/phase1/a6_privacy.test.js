/**
 * A6 – Không lộ dữ liệu cá nhân / tài chính.
 */
const request = require('supertest');
const { app, fakes, tokenFor, resetAll } = require('./serverHarness');
const { sanitizeUser, publicUser } = require('../../utils/b2c');
const User = require('../../models/User');

const SENSITIVE = ['password', 'walletPin', 'walletBalance', 'pendingBalance', 'email', 'phone', 'cccd', 'taxId', 'bankInfo', 'firebaseUid', 'cart', 'addresses'];

describe('A6 – helpers & schema', () => {
  test('password và walletPin có select:false', () => {
    expect(User.schema.path('password').options.select).toBe(false);
    expect(User.schema.path('walletPin').options.select).toBe(false);
  });

  test('sanitizeUser bỏ password/PIN/OTP/firebaseUid/cart/addresses, có hasWalletPin', () => {
    const out = sanitizeUser({ _id: '1', name: 'A', password: 'x', walletPin: 'h', firebaseUid: 'f', otpHash: 'o', cart: [], addresses: [], walletBalance: 5 });
    for (const f of ['password', 'walletPin', 'firebaseUid', 'otpHash', 'cart', 'addresses']) expect(out[f]).toBeUndefined();
    expect(out.hasWalletPin).toBe(true);
    expect(out.walletBalance).toBe(5);
  });

  test('publicUser chỉ có field công khai', () => {
    const out = publicUser({ _id: '1', name: 'A', email: 'a@x', phone: '09', walletBalance: 9, cccd: '1', bankInfo: {}, isSeller: true, shopInfo: { shopName: 'S', taxCode: 'T', phone: '08' } });
    for (const f of SENSITIVE) expect(out[f]).toBeUndefined();
    expect(out.shopInfo.taxCode).toBeUndefined();
    expect(out.shopInfo.phone).toBeUndefined();
    expect(out.shopInfo.shopName).toBe('S');
  });
});

describe('A6 – routes', () => {
  let alice;
  let bob;
  let admin;

  beforeEach(() => {
    resetAll();
    alice = fakes.User.seed({ name: 'Alice', email: 'alice@x.vn', phone: '0901', walletBalance: 500000, cccd: '0790', bankInfo: { accountNumber: '123' }, password: 'hash', walletPin: 'pinhash', cart: [] });
    bob = fakes.User.seed({ name: 'Bob', email: 'bob@x.vn', walletBalance: 0 });
    admin = fakes.User.seed({ name: 'Admin', email: 'ad@x.vn', role: 'Admin' });
  });

  test('GET /api/users/:id không đăng nhập -> chỉ hồ sơ công khai', async () => {
    const res = await request(app).get(`/api/users/${alice._id}`);
    expect(res.status).toBe(200);
    for (const f of SENSITIVE) expect(res.body[f]).toBeUndefined();
    expect(res.body.name).toBe('Alice');
  });

  test('GET /api/users/:id bởi người khác -> công khai; chính chủ -> có walletBalance, không password/PIN', async () => {
    const other = await request(app).get(`/api/users/${alice._id}`).set('Authorization', `Bearer ${tokenFor(bob)}`);
    expect(other.body.walletBalance).toBeUndefined();
    const self = await request(app).get(`/api/users/${alice._id}`).set('Authorization', `Bearer ${tokenFor(alice)}`);
    expect(self.body.walletBalance).toBe(500000);
    expect(self.body.password).toBeUndefined();
    expect(self.body.walletPin).toBeUndefined();
    expect(self.body.hasWalletPin).toBe(true);
  });

  test('GET /api/users/:userId/transactions: không token 401, người khác 403, chính chủ/Admin 200', async () => {
    fakes.Transaction.seed({ user: alice._id, type: 'Nạp tiền', amount: 1000, status: 'Thành công' });
    expect((await request(app).get(`/api/users/${alice._id}/transactions`)).status).toBe(401);
    expect((await request(app).get(`/api/users/${alice._id}/transactions`).set('Authorization', `Bearer ${tokenFor(bob)}`)).status).toBe(403);
    const own = await request(app).get(`/api/users/${alice._id}/transactions`).set('Authorization', `Bearer ${tokenFor(alice)}`);
    expect(own.status).toBe(200);
    expect(own.body).toHaveLength(1);
    expect((await request(app).get(`/api/users/${alice._id}/transactions`).set('Authorization', `Bearer ${tokenFor(admin, { role: 'Admin' })}`)).status).toBe(200);
  });

  test('GET /api/users/search: cần đăng nhập, không trả email, regex được escape', async () => {
    expect((await request(app).get('/api/users/search?q=ali')).status).toBe(401);
    const res = await request(app).get('/api/users/search?q=ali').set('Authorization', `Bearer ${tokenFor(bob)}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].email).toBeUndefined();
    const evil = await request(app).get('/api/users/search?q=.*').set('Authorization', `Bearer ${tokenFor(bob)}`);
    expect(evil.body).toHaveLength(0);
  });

  test('GET /api/users/profile: ?id= bị bỏ qua, chỉ lấy theo token', async () => {
    expect((await request(app).get(`/api/users/profile?id=${alice._id}`)).status).toBe(401);
    expect((await request(app).get('/api/users/profile').set('userid', String(alice._id))).status).toBe(401);
    const res = await request(app).get(`/api/users/profile?id=${alice._id}`).set('Authorization', `Bearer ${tokenFor(bob)}`);
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Bob');
  });

  test('thông báo: scope=admin cần admin; user lấy từ token; không đánh dấu đọc thông báo của người khác', async () => {
    const n = fakes.Notification.seed({ userId: alice._id, title: 'x', isRead: false });
    fakes.Notification.seed({ targetRole: 'admin', type: 'WITHDRAWAL', title: 'admin only' });

    expect((await request(app).get('/api/notifications?scope=admin')).status).toBe(401);
    expect((await request(app).get('/api/notifications?scope=admin').set('Authorization', `Bearer ${tokenFor(bob)}`)).status).toBe(401);
    const adminRes = await request(app).get('/api/notifications?scope=admin').set('Authorization', `Bearer ${tokenFor(admin, { role: 'Admin' })}`);
    expect(adminRes.status).toBe(200);

    const spoof = await request(app).get(`/api/notifications?userId=${alice._id}`).set('userid', String(alice._id));
    expect(spoof.body.notifications).toHaveLength(0);

    const markOther = await request(app).put(`/api/notifications/${n._id}/read`).set('Authorization', `Bearer ${tokenFor(bob)}`);
    expect(markOther.status).toBe(404);
    expect(fakes.Notification.raw(n._id).isRead).toBe(false);
    const markOwn = await request(app).put(`/api/notifications/${n._id}/read`).set('Authorization', `Bearer ${tokenFor(alice)}`);
    expect(markOwn.status).toBe(200);
    expect(fakes.Notification.raw(n._id).isRead).toBe(true);

    expect((await request(app).put('/api/notifications/read-all').send({ userId: alice._id })).status).toBe(401);
  });
});
