/**
 * A7 – Giới hạn tần suất đã được gắn vào route thật; khóa theo req.ip, không tin x-forwarded-for thô.
 */
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  processChatbot: jest.fn(async () => ({ reply: 'ok' })),
  processImageSearch: jest.fn(async () => ({ products: [] }))
}));

const request = require('supertest');
const { app, resetAll } = require('./serverHarness');

async function hammer(n, fn) {
  const statuses = [];
  for (let i = 0; i < n; i += 1) statuses.push((await fn(i)).status);
  return statuses;
}

describe('A7 – rate limit', () => {
  beforeEach(() => resetAll());

  test('đăng nhập sai liên tục -> 429 (đổi x-forwarded-for không né được)', async () => {
    // NODE_ENV=test: loginLimiter cho 50 lần / 15 phút.
    // Mô phỏng 1 proxy (trust proxy = 1): client tự chèn IP giả ở đầu, proxy nối IP thật vào cuối.
    const statuses = await hammer(52, (i) => request(app)
      .post('/api/users/login')
      .set('X-Forwarded-For', `10.0.0.${i}, 203.0.113.7`)
      .send({ email: 'victim@x.vn', password: `sai-${i}` }));
    expect(statuses.slice(0, 50).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(50)).toEqual([429, 429]);
  });

  test('đăng nhập admin cũng bị giới hạn', async () => {
    const statuses = await hammer(51, () => request(app).post('/api/admin/login').send({ username: 'admin', password: 'x' }));
    expect(statuses[50]).toBe(429);
  });

  test('gửi OTP bị giới hạn', async () => {
    const statuses = await hammer(51, () => request(app).post('/api/users/send-otp').send({ email: 'nobody@x.vn' }));
    expect(statuses[49]).toBe(200);
    expect(statuses[50]).toBe(429);
  });

  test('tìm kiếm bằng ảnh có giới hạn chặt hơn chatbot', async () => {
    const img = 'data:image/png;base64,AAAA';
    const statuses = await hammer(31, () => request(app).post('/api/image-search/search').send({ image: img }));
    expect(statuses[29]).toBe(200);
    expect(statuses[30]).toBe(429);
  });
});
