/**
 * C2 – Trang admin: CSRF, GET không còn thay đổi dữ liệu, khóa đơn đã kết thúc, xóa mềm,
 * API trạng thái đơn cho admin app, nạp lại quyền admin từ DB, CORS + cookie của admin app.
 */
const path = require('path');
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll } = require('../phase2/harness');
const { seedBasics, seedProduct } = require('../phase2/helpers');
const { hashPassword } = require('../../utils/password');
const { patchModel } = require('../phase1/fakeModel');
const { cookieValue, cookieHeader } = require('./cookies');

async function adminAgent() {
  const agent = request.agent(app);
  const login = await agent.post('/login').type('form').send({ username: 'root', password: 'Admin@123' });
  expect(login.status).toBe(302);
  return { agent, xsrf: cookieValue(login, 'XSRF_TOKEN') };
}

describe('C2 – backend admin portal', () => {
  let ctx; let p; let root;
  beforeEach(async () => {
    resetAll();
    ctx = seedBasics(fakes);
    p = seedProduct(fakes, ctx.seller, { status: 'pending' });
    root = fakes.User.seed({ username: 'root', name: 'Root', role: 'Admin', status: 'active', password: await hashPassword('Admin@123') });
  });
  afterEach(() => jest.restoreAllMocks());

  const seedOrder = (extra) => fakes.Order.seed({
    buyerId: ctx.buyer._id, buyer: ctx.buyer._id, sellerId: ctx.seller._id, seller: ctx.seller._id,
    items: [{ product: p._id, quantity: 1, price: 100000 }], totalPrice: 100000, ...extra
  });

  test('POST bằng session nhưng thiếu CSRF token -> 403, không đổi dữ liệu', async () => {
    const { agent } = await adminAgent();
    const order = seedOrder({ status: 'Completed', paymentStatus: 'released' });
    const res = await agent.post(`/admin/orders/delete/${order._id}`);
    expect(res.status).toBe(403);
    expect(fakes.Order.raw(order._id).isDeleted).toBeFalsy();
    expect((await agent.post(`/admin/orders/delete/${order._id}`).set('X-XSRF-TOKEN', 'f'.repeat(48))).status).toBe(403);
  });

  test('xóa đơn: escrow -> 409, đơn đang mở -> 409, đơn đã kết thúc -> xóa mềm', async () => {
    const { agent, xsrf } = await adminAgent();
    const escrow = seedOrder({ status: 'Completed', paymentStatus: 'escrow' });
    const open = seedOrder({ status: 'Pending', paymentStatus: 'unpaid' });
    const done = seedOrder({ status: 'Completed', paymentStatus: 'released' });
    const del = (o) => agent.post(`/admin/orders/delete/${o._id}`).set('X-XSRF-TOKEN', xsrf).set('Accept', 'application/json');
    expect((await del(escrow)).status).toBe(409);
    expect((await del(open)).status).toBe(409);
    expect((await del(done)).status).toBe(200);
    expect(fakes.Order.raw(done._id)).toMatchObject({ isDeleted: true });
    expect(fakes.Order.raw(escrow._id).isDeleted).toBeFalsy();
  });

  test('GET /post/approve/:id không còn duyệt bài; POST + CSRF thì duyệt', async () => {
    const { agent, xsrf } = await adminAgent();
    expect((await agent.get(`/post/approve/${p._id}`)).status).toBe(404);
    expect(fakes.Post.raw(p._id).status).toBe('pending');
    const res = await agent.post(`/post/approve/${p._id}`).type('form').send({ _csrf: xsrf });
    expect(res.status).toBe(302);
    expect(fakes.Post.raw(p._id).status).toBe('active');
  });

  test('GET /categories/delete và /users/delete không còn thay đổi dữ liệu', async () => {
    const { agent } = await adminAgent();
    expect((await agent.get(`/users/delete/${ctx.buyer._id}`)).status).toBe(404);
    expect(fakes.User.raw(ctx.buyer._id).status).not.toBe('locked');
    expect((await agent.get('/categories/delete/507f1f77bcf86cd799439011')).status).toBe(404);
  });

  test('form đổi trạng thái: đơn đã hoàn thành bị khóa', async () => {
    const { agent, xsrf } = await adminAgent();
    const order = seedOrder({ status: 'Completed', paymentStatus: 'released' });
    const res = await agent.post(`/orders/update-status/${order._id}`).type('form').send({ status: 'Pending', _csrf: xsrf });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(fakes.Order.raw(order._id).status).toBe('Completed');
  });

  test('API JSON /api/admin/orders/:id/status (JWT admin): đi qua bảng chuyển trạng thái', async () => {
    const order = seedOrder({ status: 'Pending', paymentStatus: 'unpaid', paymentMethod: 'COD' });
    const call = (o, status, u = ctx.admin) => request(app).post(`/api/admin/orders/${o._id}/status`)
      .set('Authorization', `Bearer ${tokenFor(u, { role: u.role })}`).send({ status });
    expect([401, 403]).toContain((await call(order, 'Processing', ctx.buyer)).status);
    expect((await call(order, 'Processing')).status).toBe(200);
    expect(fakes.Order.raw(order._id).status).toBe('Processing');
    const done = seedOrder({ status: 'Completed', paymentStatus: 'released' });
    expect((await call(done, 'Pending')).status).toBeGreaterThanOrEqual(400);
    expect(fakes.Order.raw(done._id).status).toBe('Completed');
  });

  test('admin bị hạ quyền -> phiên bị hủy ở lần kiểm tra lại (≤ 5 phút)', async () => {
    const { agent } = await adminAgent();
    expect((await agent.get('/orders')).status).toBe(200);
    fakes.User.raw(root._id).role = 'Khách hàng';
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 6 * 60 * 1000);
    const res = await agent.get('/orders');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login');
  });
});

describe('C2 – admin app (cổng 4001)', () => {
  let adminApp; let userFake; let orderFake;
  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.SESSION_SECRET = 'test-admin-session';
    const adminRoot = path.join(__dirname, '..', '..', '..', 'admin');
    const adminMongoose = require(require.resolve('mongoose', { paths: [adminRoot] }));
    adminMongoose.set('bufferCommands', false);
    adminApp = require(path.join(adminRoot, 'app.js'));
    userFake = patchModel(adminMongoose.models.User);
    orderFake = patchModel(adminMongoose.models.Order);
  });
  let agent; let xsrf; let login;
  beforeEach(async () => {
    userFake.reset(); orderFake.reset();
    delete process.env.BACKEND_API_URL;
    userFake.seed({ username: 'admin', role: 'Admin', status: 'active', password: await hashPassword('Admin@123') });
    agent = request.agent(adminApp);
    login = await agent.post('/login').type('form').send({ username: 'admin', password: 'Admin@123' });
    expect(login.status).toBe(302);
    xsrf = cookieValue(login, 'XSRF_TOKEN');
  });

  test('CORS: origin lạ không được phép', async () => {
    const res = await request(adminApp).get('/login').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    const ok = await request(adminApp).get('/login').set('Origin', 'http://localhost:4001');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:4001');
  });

  test('cookie phiên admin: HttpOnly + SameSite=Strict + có hạn', () => {
    const c = cookieHeader(login, 'connect.sid');
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/SameSite=Strict/i);
    expect(c).toMatch(/Expires=/i);
  });

  test('thiếu CSRF -> 403; GET xóa danh mục không còn hoạt động', async () => {
    expect((await agent.post('/admin/orders/delete/507f1f77bcf86cd799439011')).status).toBe(403);
    expect((await agent.get('/categories/delete/507f1f77bcf86cd799439011')).status).toBe(404);
  });

  test('xóa đơn escrow -> 409; đơn đã kết thúc -> xóa mềm', async () => {
    const escrow = orderFake.seed({ status: 'Completed', paymentStatus: 'escrow' });
    const done = orderFake.seed({ status: 'Completed', paymentStatus: 'released' });
    const del = (o) => agent.post(`/admin/orders/delete/${o._id}`).set('X-XSRF-TOKEN', xsrf).set('Accept', 'application/json');
    expect((await del(escrow)).status).toBe(409);
    expect((await del(done)).status).toBe(200);
    expect(orderFake.raw(done._id)).toMatchObject({ isDeleted: true });
  });

  test('đổi trạng thái / giải ngân / hoàn tiền có route; chưa cấu hình backend -> 503', async () => {
    const o = orderFake.seed({ status: 'Completed', paymentStatus: 'escrow' });
    for (const url of [`/orders/update-status/${o._id}`, `/api/admin/release-funds/${o._id}`, `/api/admin/refund-order/${o._id}`]) {
      const res = await agent.post(url).set('X-XSRF-TOKEN', xsrf).set('Accept', 'application/json').send({ status: 'Completed' });
      expect(res.status).toBe(503);
    }
  });
});
