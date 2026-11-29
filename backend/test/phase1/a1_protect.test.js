/**
 * A1 – `protect` chỉ chấp nhận Bearer JWT hợp lệ (không còn fallback header `userid`).
 */
const request = require('supertest');
const { app, fakes, tokenFor, resetAll } = require('./serverHarness');

describe('A1 – protect không còn fallback userid', () => {
  let buyer;
  let locked;

  beforeEach(() => {
    resetAll();
    buyer = fakes.User.seed({ name: 'Buyer', email: 'b@x.vn', role: 'Khách hàng', status: 'active' });
    locked = fakes.User.seed({ name: 'Locked', email: 'l@x.vn', role: 'Khách hàng', status: 'locked', isBanned: true });
  });

  test('header userid không có token -> 401', async () => {
    const res = await request(app).get(`/api/users/${buyer._id}/orders`).set('userid', buyer._id);
    expect(res.status).toBe(401);
  });

  test('token sai + header userid -> 401', async () => {
    const res = await request(app)
      .get(`/api/users/${buyer._id}/orders`)
      .set('Authorization', 'Bearer abc.def.ghi')
      .set('userid', buyer._id);
    expect(res.status).toBe(401);
  });

  test('body.userId / query.userId không có token -> 401', async () => {
    const res = await request(app).post('/api/checkout').send({ userId: buyer._id });
    expect(res.status).toBe(401);
    const res2 = await request(app).get(`/api/users/${buyer._id}/orders?userId=${buyer._id}`);
    expect(res2.status).toBe(401);
  });

  test('token hợp lệ -> qua middleware', async () => {
    const res = await request(app)
      .get(`/api/users/${buyer._id}/orders`)
      .set('Authorization', `Bearer ${tokenFor(buyer)}`);
    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(403);
  });

  test('token của user bị khóa -> 403', async () => {
    const res = await request(app)
      .get(`/api/users/${locked._id}/orders`)
      .set('Authorization', `Bearer ${tokenFor(locked)}`);
    expect(res.status).toBe(403);
  });

  test('token Ví HaiPay không dùng được cho API marketplace -> 401', async () => {
    const res = await request(app)
      .get(`/api/users/${buyer._id}/orders`)
      .set('Authorization', `Bearer ${tokenFor(buyer, { sessionType: 'HAIPAY_WALLET' })}`);
    expect(res.status).toBe(401);
  });
});
