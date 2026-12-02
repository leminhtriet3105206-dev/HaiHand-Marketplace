/**
 * A2 – Rút tiền / duyệt / từ chối rút tiền: xác thực, chính chủ, PIN, nguyên tử, hoàn tiền đúng 1 lần.
 */
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { app, fakes, tokenFor, resetAll } = require('./serverHarness');

const BANK = { bankName: 'Vietcombank', bankAccount: '0123456789' };

describe('A2 – POST /api/users/:userId/withdraw', () => {
  let owner;
  let other;
  let ownerToken;

  beforeEach(async () => {
    resetAll();
    owner = fakes.User.seed({ name: 'Owner', email: 'o@x.vn', walletBalance: 100000, walletPin: await bcrypt.hash('123456', 4) });
    other = fakes.User.seed({ name: 'Other', email: 'x@x.vn', walletBalance: 0 });
    ownerToken = tokenFor(owner);
  });

  test('không token -> 401', async () => {
    const res = await request(app).post(`/api/users/${owner._id}/withdraw`).send({ amount: 50000, pin: '123456', ...BANK });
    expect(res.status).toBe(401);
    expect(fakes.User.raw(owner._id).walletBalance).toBe(100000);
  });

  test('rút ví của người khác -> 403', async () => {
    const res = await request(app)
      .post(`/api/users/${owner._id}/withdraw`)
      .set('Authorization', `Bearer ${tokenFor(other)}`)
      .send({ amount: 50000, pin: '123456', ...BANK });
    expect(res.status).toBe(403);
    expect(fakes.User.raw(owner._id).walletBalance).toBe(100000);
  });

  test('sai PIN -> 401, không trừ tiền', async () => {
    const res = await request(app)
      .post(`/api/users/${owner._id}/withdraw`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amount: 50000, pin: '000000', ...BANK });
    expect(res.status).toBe(401);
    expect(fakes.User.raw(owner._id).walletBalance).toBe(100000);
  });

  test('số tiền không nguyên / dưới 50.000 -> 400', async () => {
    for (const amount of [49999, 50000.5, '1e5x', -50000]) {
      const res = await request(app)
        .post(`/api/users/${owner._id}/withdraw`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ amount, pin: '123456', ...BANK });
      expect(res.status).toBe(400);
    }
  });

  test('hợp lệ -> trừ đúng, tạo lệnh Đang xử lý, không trả password', async () => {
    const res = await request(app)
      .post(`/api/users/${owner._id}/withdraw`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amount: 60000, pin: '123456', ...BANK });
    expect(res.status).toBe(200);
    expect(fakes.User.raw(owner._id).walletBalance).toBe(40000);
    const txs = fakes.Transaction.all();
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ type: 'Rút tiền', status: 'Đang xử lý', amount: 60000 });
    expect(res.body.user.password).toBeUndefined();
  });

  test('2 request song song, số dư chỉ đủ 1 lần -> chỉ 1 thành công', async () => {
    const send = () => request(app)
      .post(`/api/users/${owner._id}/withdraw`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amount: 100000, pin: '123456', ...BANK });
    const results = await Promise.all([send(), send()]);
    const ok = results.filter((r) => r.status === 200);
    expect(ok).toHaveLength(1);
    expect(fakes.User.raw(owner._id).walletBalance).toBe(0);
    expect(fakes.Transaction.all()).toHaveLength(1);
  });

  test('chưa có PIN -> 428 WALLET_PIN_NOT_SET; đặt PIN rồi rút được', async () => {
    const noPin = fakes.User.seed({ name: 'NoPin', email: 'n@x.vn', walletBalance: 80000, walletPin: '' });
    const t = tokenFor(noPin);
    const first = await request(app).post(`/api/users/${noPin._id}/withdraw`).set('Authorization', `Bearer ${t}`).send({ amount: 50000, pin: '111111', ...BANK });
    expect(first.status).toBe(428);
    expect(first.body.code).toBe('WALLET_PIN_NOT_SET');
    const setPin = await request(app).put(`/api/users/${noPin._id}/wallet-pin`).set('Authorization', `Bearer ${t}`).send({ pin: '111111' });
    expect(setPin.status).toBe(200);
    const again = await request(app).post(`/api/users/${noPin._id}/withdraw`).set('Authorization', `Bearer ${t}`).send({ amount: 50000, pin: '111111', ...BANK });
    expect(again.status).toBe(200);
    // đổi PIN đã có mà không đưa PIN cũ -> 401
    const change = await request(app).put(`/api/users/${noPin._id}/wallet-pin`).set('Authorization', `Bearer ${t}`).send({ pin: '222222' });
    expect(change.status).toBe(401);
  });
});

describe('A2 – admin duyệt / từ chối', () => {
  let owner;
  let admin;
  let tx;

  beforeEach(() => {
    resetAll();
    owner = fakes.User.seed({ name: 'Owner', email: 'o@x.vn', walletBalance: 0 });
    admin = fakes.User.seed({ name: 'Admin', email: 'a@x.vn', role: 'Admin' });
    tx = fakes.Transaction.seed({ user: owner._id, type: 'Rút tiền', amount: 70000, status: 'Đang xử lý' });
  });

  test('duyệt không token -> 401', async () => {
    const res = await request(app).put(`/api/admin/withdraw/${tx._id}/approve`);
    expect(res.status).toBe(401);
    expect(fakes.Transaction.raw(tx._id).status).toBe('Đang xử lý');
  });

  test('duyệt bằng token khách -> 403', async () => {
    const res = await request(app).put(`/api/admin/withdraw/${tx._id}/approve`).set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(403);
  });

  test('admin duyệt -> "Thành công" (giá trị trong enum); duyệt lại -> 409', async () => {
    const t = tokenFor(admin);
    const res = await request(app).put(`/api/admin/withdraw/${tx._id}/approve`).set('Authorization', `Bearer ${t}`);
    expect(res.status).toBe(200);
    expect(fakes.Transaction.raw(tx._id).status).toBe('Thành công');
    const again = await request(app).put(`/api/admin/withdraw/${tx._id}/approve`).set('Authorization', `Bearer ${t}`);
    expect(again.status).toBe(409);
  });

  test('từ chối -> hoàn đúng 1 lần, kể cả bấm 2 lần song song', async () => {
    const t = tokenFor(admin);
    const reject = () => request(app).put(`/api/admin/withdraw/${tx._id}/reject`).set('Authorization', `Bearer ${t}`);
    const results = await Promise.all([reject(), reject()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(fakes.User.raw(owner._id).walletBalance).toBe(70000);
    expect(fakes.Transaction.raw(tx._id).status).toBe('Thất bại');
    expect(fakes.Transaction.all().filter((x) => x.type === 'Hoàn tiền')).toHaveLength(1);
  });

  test('từ chối lệnh đã duyệt -> 409, không hoàn tiền', async () => {
    fakes.Transaction.raw(tx._id).status = 'Thành công';
    const res = await request(app).put(`/api/admin/withdraw/${tx._id}/reject`).set('Authorization', `Bearer ${tokenFor(admin)}`);
    expect(res.status).toBe(409);
    expect(fakes.User.raw(owner._id).walletBalance).toBe(0);
  });
});
