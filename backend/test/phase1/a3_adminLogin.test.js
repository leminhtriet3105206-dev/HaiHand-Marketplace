/**
 * A3 – NoSQL injection ở đăng nhập admin (backend + app admin cổng 4001).
 */
const request = require('supertest');
const path = require('path');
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

describe('A3 – app admin (cổng 4001)', () => {
  let adminApp;
  let AdminUser;
  let adminFake;

  beforeAll(() => {
    process.env.SESSION_SECRET = 'test-admin-session';
    const adminRoot = path.join(__dirname, '..', '..', '..', 'admin');
    const adminMongoose = require(require.resolve('mongoose', { paths: [adminRoot] }));
    adminMongoose.set('bufferCommands', false);
    AdminUser = require(path.join(adminRoot, 'models', 'User'));
    const { patchModel } = require('./fakeModel');
    adminFake = patchModel(AdminUser);
    // new User(...).save() trong route đăng ký -> lưu vào store giả lập
    AdminUser.prototype.save = async function save() {
      adminFake.seed(this.toObject());
      return this;
    };
    adminApp = require(path.join(adminRoot, 'app.js'));
  });

  beforeEach(async () => {
    adminFake.reset();
    adminFake.seed({ username: 'admin', email: 'admin@haihand.vn', role: 'Admin', status: 'active', password: await hashPassword('Admin@123') });
  });

  test('POST /login injection -> không đăng nhập được', async () => {
    const res = await request(adminApp).post('/login').send(INJECTION);
    expect(res.status).toBe(200); // render lại trang login với lỗi
    expect(res.headers.location).toBeUndefined();
  });

  test('POST /api/users/login injection -> 401', async () => {
    const res = await request(adminApp).post('/api/users/login').send(INJECTION);
    expect(res.status).toBe(401);
  });

  test('POST /login đúng mật khẩu -> chuyển hướng về trang chủ', async () => {
    const res = await request(adminApp).post('/login').type('form').send({ username: 'admin', password: 'Admin@123' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
  });

  test('POST /api/users/register lưu mật khẩu đã băm và không trả password', async () => {
    const res = await request(adminApp).post('/api/users/register').send({ name: 'A', email: 'a@x.vn', username: 'aa', password: 'Pass@123' });
    expect(res.status).toBe(201);
    expect(res.body.password).toBeUndefined();
    const saved = adminFake.all().find((u) => u.username === 'aa');
    expect(saved.password).toMatch(/^\$2[aby]\$/);
  });
});
