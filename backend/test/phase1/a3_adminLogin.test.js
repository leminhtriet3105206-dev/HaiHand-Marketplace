/**
 * A3 – NoSQL injection ở đăng nhập admin (API backend + trang admin của backend).
 */
const request = require('supertest');
const { app, fakes, resetAll } = require('./serverHarness');
const { hashPassword } = require('../../utils/password');

const INJECTION = { username: { $ne: '' }, password: { $ne: '' } };

describe('A3 – backend /api/admin/login', () => {
  beforeEach(async () => {
    resetAll();
    fakes.User.seed({ username: 'admin', email: 'admin@haihand.vn', role: 'Admin', status: 'active', password: await hashPassword('Admin@123') });
  });

  test('body injection {$ne:""} -> 400/401, không có token', async () => {
    const res = await request(app).post('/api/admin/login').send(INJECTION);
    expect([400, 401]).toContain(res.status);
    expect(res.body.token).toBeUndefined();
  });

  test('sai mật khẩu -> 401', async () => {
    const res = await request(app).post('/api/admin/login').send({ username: 'admin', password: 'sai' });
    expect(res.status).toBe(401);
  });

  test('đúng mật khẩu -> token, không trả password', async () => {
    const res = await request(app).post('/api/admin/login').send({ username: 'admin', password: 'Admin@123' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.password).toBeUndefined();
  });
});

// R4: app admin cổng 4001 đã bỏ; trang admin do backend phục vụ (routes/adminPortal.js).
// Các kiểm tra trước đây chạy trên app admin giờ chạy trên backend.
describe('A3 – trang admin của backend (form /login) và /api/users/*', () => {
  beforeEach(async () => {
    resetAll();
    fakes.User.seed({ username: 'admin', email: 'admin@haihand.vn', role: 'Admin', status: 'active', password: await hashPassword('Admin@123') });
  });

  test('POST /login injection -> không đăng nhập được', async () => {
    const res = await request(app).post('/login').send(INJECTION);
    expect(res.status).toBe(200); // render lại trang login với lỗi
    expect(res.headers.location).toBeUndefined();
  });

  test('POST /api/users/login injection -> 401', async () => {
    const res = await request(app).post('/api/users/login').send(INJECTION);
    expect(res.status).toBe(401);
  });

  test('POST /login đúng mật khẩu -> chuyển hướng về trang chủ', async () => {
    const res = await request(app).post('/login').type('form').send({ username: 'admin', password: 'Admin@123' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
  });

  test('POST /api/users/register lưu mật khẩu đã băm và không trả password', async () => {
    const UserModel = require('../../models/User');
    const originalSave = UserModel.prototype.save;
    UserModel.prototype.save = async function save() {
      fakes.User.seed(this.toObject());
      return this;
    };
    try {
      const res = await request(app).post('/api/users/register').send({ name: 'A', email: 'a@x.vn', username: 'aa', password: 'Pass@123' });
      expect(res.status).toBe(201);
      expect(res.body.password).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
      const saved = fakes.User.all().find((u) => u.email === 'a@x.vn');
      expect(saved.password).toMatch(/^\$2[aby]\$/);
    } finally {
      UserModel.prototype.save = originalSave;
    }
  });
});
