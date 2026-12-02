/**
 * A9 – OTP đặt lại mật khẩu: dùng otpService (cooldown, đếm sai nguyên tử), thông báo chung,
 * băm mật khẩu, tăng tokenVersion để thu hồi phiên cũ.
 */
const request = require('supertest');
const bcrypt = require('bcryptjs');
const otpService = require('../../utils/otpService');
const { app, fakes, tokenFor, resetAll } = require('./serverHarness');
const { signUserToken } = require('../../utils/b2c');

// otpService in mã OTP ra console khi không chạy production -> bắt lại để dùng trong test
let lastOtp = null;
const realLog = console.log;
console.log = (...args) => {
  const m = args.join(' ').match(/Code for [^:]+: (\d{6})/);
  if (m) lastOtp = m[1];
};
afterAll(() => { console.log = realLog; });

describe('A9 – send-otp / reset-password-otp', () => {
  let user;

  beforeEach(async () => {
    resetAll();
    lastOtp = null;
    user = fakes.User.seed({ name: 'U', email: 'u@x.vn', password: await bcrypt.hash('old-pass', 4), tokenVersion: 0 });
  });

  test('email chưa đăng ký và đã đăng ký -> cùng một thông báo 200', async () => {
    const a = await request(app).post('/api/users/send-otp').send({ email: 'none@x.vn' });
    const b = await request(app).post('/api/users/send-otp').send({ email: 'u@x.vn' });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.message).toBe(b.body.message);
    expect(lastOtp).toMatch(/^\d{6}$/);
  });

  test('gửi lại trong 60s -> không tạo mã mới (cooldown của otpService)', async () => {
    await request(app).post('/api/users/send-otp').send({ email: 'u@x.vn' });
    const first = lastOtp;
    await request(app).post('/api/users/send-otp').send({ email: 'u@x.vn' });
    expect(lastOtp).toBe(first);
    expect(fakes.OtpToken.all()).toHaveLength(1);
  });

  test('sai 5 lần -> mã bị hủy, mã đúng cũng không dùng được nữa', async () => {
    await request(app).post('/api/users/send-otp').send({ email: 'u@x.vn' });
    const wrong = lastOtp === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      const r = await request(app).post('/api/users/reset-password-otp').send({ email: 'u@x.vn', otp: wrong, newPassword: 'new-pass-1' });
      expect(r.status).toBe(400);
    }
    const r = await request(app).post('/api/users/reset-password-otp').send({ email: 'u@x.vn', otp: lastOtp, newPassword: 'new-pass-1' });
    expect(r.status).toBe(400);
    expect(await bcrypt.compare('old-pass', fakes.User.raw(user._id).password)).toBe(true);
  });

  test('đúng OTP -> mật khẩu được băm, tokenVersion tăng, token cũ bị từ chối', async () => {
    const oldToken = signUserToken({ ...user, tokenVersion: 0 });
    expect((await request(app).get('/api/users/profile').set('Authorization', `Bearer ${oldToken}`)).status).toBe(200);

    await request(app).post('/api/users/send-otp').send({ email: 'u@x.vn' });
    const r = await request(app).post('/api/users/reset-password-otp').send({ email: 'u@x.vn', otp: lastOtp, newPassword: 'new-pass-1' });
    expect(r.status).toBe(200);
    const raw = fakes.User.raw(user._id);
    expect(raw.password).toMatch(/^\$2[aby]\$/);
    expect(await bcrypt.compare('new-pass-1', raw.password)).toBe(true);
    expect(raw.tokenVersion).toBe(1);

    expect((await request(app).get('/api/users/profile').set('Authorization', `Bearer ${oldToken}`)).status).toBe(401);
    // token cũ không có `tv` cũng bị từ chối
    expect((await request(app).get('/api/users/profile').set('Authorization', `Bearer ${tokenFor(user)}`)).status).toBe(401);
  });

  test('production không in OTP ra console', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await otpService.sendOtpEmail({ email: 'u@x.vn', otp: '123456', purpose: 'RESET_PASSWORD' });
    } finally {
      process.env.NODE_ENV = prev;
    }
    expect(log.mock.calls.flat().join(' ')).not.toContain('123456');
    log.mockRestore();
  });
});
