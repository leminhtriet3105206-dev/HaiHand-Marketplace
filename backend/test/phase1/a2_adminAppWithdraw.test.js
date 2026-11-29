/**
 * A2 – App admin (cổng 4001): từ chối lệnh rút phải hoàn tiền đúng 1 lần, bấm lại -> 409.
 */
const path = require('path');
const request = require('supertest');
const { patchModel } = require('./fakeModel');
const { hashPassword } = require('../../utils/password');

describe('A2 – admin app duyệt / từ chối rút tiền', () => {
  let adminApp;
  let userFake;
  let txFake;
  let agent;
  let owner;
  let xsrf;

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.SESSION_SECRET = 'test-admin-session';
    const adminRoot = path.join(__dirname, '..', '..', '..', 'admin');
    const adminMongoose = require(require.resolve('mongoose', { paths: [adminRoot] }));
    adminMongoose.set('bufferCommands', false);
    adminApp = require(path.join(adminRoot, 'app.js'));
    userFake = patchModel(adminMongoose.models.User);
    txFake = patchModel(adminMongoose.models.Transaction);
  });

  beforeEach(async () => {
    userFake.reset();
    txFake.reset();
    userFake.seed({ username: 'admin', email: 'admin@haihand.vn', role: 'Admin', status: 'active', password: await hashPassword('Admin@123') });
    owner = userFake.seed({ username: 'kh', email: 'kh@x.vn', role: 'Khách hàng', walletBalance: 0 });
    agent = request.agent(adminApp);
    const login = await agent.post('/login').type('form').send({ username: 'admin', password: 'Admin@123' });
    expect(login.status).toBe(302);
    // C2: POST bằng session phải kèm CSRF token (cookie XSRF_TOKEN)
    xsrf = (String([].concat(login.headers['set-cookie'] || []).join(';')).match(/XSRF_TOKEN=([^;]+)/) || [])[1];
  });

  test('từ chối -> hoàn tiền 1 lần; bấm lần 2 -> 409', async () => {
    const tx = txFake.seed({ user: owner._id, type: 'Rút tiền', amount: 90000, status: 'Đang xử lý' });
    const first = await agent.post(`/admin/withdrawals/reject/${tx._id}`).set('X-XSRF-TOKEN', xsrf);
    expect(first.status).toBe(302);
    const second = await agent.post(`/admin/withdrawals/reject/${tx._id}`).set('X-XSRF-TOKEN', xsrf);
    expect(second.status).toBe(409);
    expect(userFake.raw(owner._id).walletBalance).toBe(90000);
    expect(txFake.raw(tx._id).status).toBe('Thất bại');
    expect(txFake.all().filter((t) => t.type === 'Hoàn tiền')).toHaveLength(1);
  });

  test('duyệt lệnh đã từ chối -> 409', async () => {
    const tx = txFake.seed({ user: owner._id, type: 'Rút tiền', amount: 90000, status: 'Thất bại' });
    const res = await agent.post(`/admin/withdrawals/approve/${tx._id}`).set('X-XSRF-TOKEN', xsrf);
    expect(res.status).toBe(409);
  });

  test('chưa đăng nhập -> không xử lý', async () => {
    const tx = txFake.seed({ user: owner._id, type: 'Rút tiền', amount: 90000, status: 'Đang xử lý' });
    const res = await request(adminApp).post(`/admin/withdrawals/reject/${tx._id}`);
    expect(res.status).toBe(302);
    expect(txFake.raw(tx._id).status).toBe('Đang xử lý');
  });
});
