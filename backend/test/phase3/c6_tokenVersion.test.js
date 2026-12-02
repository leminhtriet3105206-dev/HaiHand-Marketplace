/**
 * C6 – Thu hồi token: tokenVersion so khớp ở protectStrict/socket/requireAdminJWT/requireAdmin/isAdmin;
 * tăng khi đổi mật khẩu, khóa tài khoản, đổi quyền; quyền admin lấy từ DB, không tin claim.
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll } = require('../phase2/harness');
const { seedBasics } = require('../phase2/helpers');
const { hashPassword } = require('../../utils/password');
const { isAdmin } = require('../../middleware/auth');
const { cookieValue } = require('./cookies');

const bearer = (t) => ({ Authorization: `Bearer ${t}` });

describe('C6 – admin theo DB + tokenVersion', () => {
  let ctx;
  beforeEach(() => { resetAll(); ctx = seedBasics(fakes); });

  test('claim role Admin nhưng DB không phải Admin -> 403 (requireAdminJWT, requireAdmin, isAdmin)', async () => {
    const forged = tokenFor(ctx.buyer, { role: 'Admin' });
    expect((await request(app).put(`/api/admin/users/${ctx.seller._id}/ban`).set(bearer(forged))).status).toBe(403);
    expect((await request(app).post(`/api/admin/release-funds/507f1f77bcf86cd799439011`).set(bearer(forged))).status).toBe(401);
    const res = { status: jest.fn(function s() { return this; }), json: jest.fn() };
    const next = jest.fn();
    await isAdmin({ headers: { authorization: `Bearer ${forged}` } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(fakes.User.raw(ctx.seller._id).isBanned).toBeFalsy();
  });

  test('token admin cũ (tv lệch) -> 401', async () => {
    const old = tokenFor(ctx.admin, { role: 'Admin', tv: 0 });
    fakes.User.raw(ctx.admin._id).tokenVersion = 2;
    expect((await request(app).put(`/api/admin/users/${ctx.seller._id}/ban`).set(bearer(old))).status).toBe(401);
    expect((await request(app).post(`/api/admin/refund-order/507f1f77bcf86cd799439011`).set(bearer(old))).status).toBe(401);
    const fresh = tokenFor(ctx.admin, { role: 'Admin', tv: 2 });
    expect((await request(app).put(`/api/admin/users/${ctx.seller._id}/ban`).set(bearer(fresh))).status).toBe(200);
  });

  test('khóa tài khoản -> tokenVersion tăng, token cũ bị thu hồi kể cả khi mở khóa lại', async () => {
    const buyerToken = tokenFor(ctx.buyer, { tv: 0 });
    const adminTok = tokenFor(ctx.admin, { role: 'Admin', tv: 0 });
    expect((await request(app).put(`/api/admin/users/${ctx.buyer._id}/ban`).set(bearer(adminTok))).status).toBe(200);
    expect((await request(app).put(`/api/admin/users/${ctx.buyer._id}/ban`).set(bearer(adminTok))).status).toBe(200);
    expect(fakes.User.raw(ctx.buyer._id).isBanned).toBe(false);
    expect(fakes.User.raw(ctx.buyer._id).tokenVersion).toBe(2);
    expect((await request(app).get(`/api/users/cart/${ctx.buyer._id}`).set(bearer(buyerToken))).status).toBe(401);
  });

  test('đổi mật khẩu -> token cũ 401, token mới trả về dùng được', async () => {
    fakes.User.raw(ctx.buyer._id).password = await hashPassword('Old@1234');
    const oldTok = tokenFor(ctx.buyer, { tv: 0 });
    const res = await request(app).put(`/api/users/change-password/${ctx.buyer._id}`).set(bearer(oldTok))
      .send({ oldPassword: 'Old@1234', newPassword: 'New@1234' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect((await request(app).get(`/api/users/cart/${ctx.buyer._id}`).set(bearer(oldTok))).status).toBe(401);
    expect((await request(app).get(`/api/users/cart/${ctx.buyer._id}`).set(bearer(res.body.token))).status).toBe(200);
  });

  test('admin portal đổi quyền người dùng -> tokenVersion tăng', async () => {
    fakes.User.seed({ username: 'root', role: 'Admin', status: 'active', password: await hashPassword('Admin@123') });
    const agent = request.agent(app);
    const login = await agent.post('/login').type('form').send({ username: 'root', password: 'Admin@123' });
    const xsrf = cookieValue(login, 'XSRF_TOKEN');
    const res = await agent.post(`/users/edit/${ctx.buyer._id}`).type('form')
      .send({ _csrf: xsrf, name: 'Buyer', email: 'b@x.vn', phone: '0901', role: 'Admin', status: 'active' });
    expect(res.status).toBe(302);
    expect(fakes.User.raw(ctx.buyer._id).role).toBe('Admin');
    expect(fakes.User.raw(ctx.buyer._id).tokenVersion).toBe(1);
  });

  test('socket từ chối token có tv lệch', async () => {
    const { initSocket } = require('../../socket');
    let mw;
    initSocket({ use: (fn) => { mw = fn; }, on() {} });
    fakes.User.raw(ctx.buyer._id).tokenVersion = 3;
    const run = (token) => new Promise((resolve) => mw({ handshake: { auth: { token } }, data: {} }, resolve));
    const err = await run(tokenFor(ctx.buyer, { tv: 0 }));
    expect(err && err.message).toMatch(/UNAUTHORIZED/);
    expect(await run(tokenFor(ctx.buyer, { tv: 3 }))).toBeUndefined();
  });
});

describe('C6 – route tự verify JWT cũng chặn token đã thu hồi', () => {
  beforeEach(() => resetAll());
  test('PUT /api/users/profile/:id và change-password với token cũ -> 401', async () => {
    const u = fakes.User.seed({ name: 'U', password: await hashPassword('Old@1234'), tokenVersion: 1 });
    const stale = tokenFor(u, { tv: 0 });
    expect((await request(app).put(`/api/users/profile/${u._id}`).set(bearer(stale)).send({ name: 'Hacker' })).status).toBe(401);
    expect(fakes.User.raw(u._id).name).toBe('U');
    expect((await request(app).put(`/api/users/change-password/${u._id}`).set(bearer(stale)).send({ oldPassword: 'Old@1234', newPassword: 'New@1234' })).status).toBe(401);
  });
});
