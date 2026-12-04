// Lỗi thật trên production (04/12/2026): GHN trả 401 "Token is not valid!" cho /master-data/province,
// backend chuyển nguyên 401 về trình duyệt -> checkout báo "Không tải được danh sách Tỉnh/Thành phố".
const express = require('express');
const request = require('supertest');

jest.mock('../models/User', () => ({}));
jest.mock('../models/Product', () => ({ Post: {} }));

const ENV_KEYS = ['GHN_TOKEN', 'GHN_SHOP_ID', 'SHIPPING_PROVIDER'];
let savedEnv;
let originalFetch;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/shipping', require('../routes/shipping'));
  return app;
}

beforeEach(() => {
  jest.resetModules();
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  process.env.GHN_TOKEN = 'bad-token';
  process.env.GHN_SHOP_ID = '123';
  process.env.SHIPPING_PROVIDER = 'ghn';
  originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status: 401,
    json: async () => ({ code: 401, message: 'Token is not valid!' })
  });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  global.fetch = originalFetch;
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k];
  }
  jest.restoreAllMocks();
});

test('provinces/districts/wards are public and fall back to offline data when GHN rejects the token', async () => {
  const app = buildApp();

  const prov = await request(app).get('/api/shipping/provinces');
  expect(prov.status).toBe(200);
  expect(prov.body.length).toBeGreaterThan(0);
  expect(prov.body[0]).toHaveProperty('ProvinceID');
  expect(prov.body[0]).toHaveProperty('ProvinceName');

  const provinceId = prov.body.find((p) => p.ProvinceName === 'Hà Nội').ProvinceID;
  const dist = await request(app).get(`/api/shipping/districts?provinceId=${provinceId}`);
  expect(dist.status).toBe(200);
  expect(dist.body.length).toBeGreaterThan(0);

  const ward = await request(app).get(`/api/shipping/wards?districtId=${dist.body[0].DistrictID}`);
  expect(ward.status).toBe(200);
  expect(ward.body.length).toBeGreaterThan(0);
  expect(ward.body[0]).toHaveProperty('WardCode');

  // Có gọi GHN thật (không phải bỏ qua cấu hình), và không gửi Authorization của người dùng.
  expect(global.fetch).toHaveBeenCalled();
  expect(console.error).toHaveBeenCalled();
});

test('GHN errors never surface as 401 (they are server config errors, not the user session)', async () => {
  const ghn = require('../services/shipping/ghnProvider');
  await expect(ghn.getProvinces()).rejects.toMatchObject({ status: 502, code: 'PROVIDER_ERROR', upstreamStatus: 401 });
});

test('fee calculation still requires login', async () => {
  const app = buildApp();
  const res = await request(app).post('/api/shipping/calculate').send({ sellerId: 'x', items: [{ productId: 'p', quantity: 1 }] });
  expect(res.status).toBe(401);
});
