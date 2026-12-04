/**
 * Tìm kiếm không phân biệt dấu: "dien thoai" khớp "Điện thoại", cho /api/posts, gợi ý khi gõ và tìm Shop.
 */
const request = require('supertest');
const { app, fakes, resetAll } = require('./phase2/harness');
const { seedProduct } = require('./phase2/helpers');
const { foldVN, vnRegexSource } = require('../utils/vnSearch');
const mongoose = require('mongoose');

describe('utils/vnSearch', () => {
  const match = (q, text) => new RegExp(vnRegexSource(q), 'i').test(text);

  test('foldVN bỏ dấu, chữ thường, giữ độ dài', () => {
    expect(foldVN('Điện Thoại ĐẸP')).toBe('dien thoai dep');
    expect(foldVN('Ốp lưng').length).toBe('Ốp lưng'.length);
  });

  test('gõ không dấu / có dấu / hoa thường đều khớp', () => {
    expect(match('dien thoai', 'Điện thoại Samsung')).toBe(true);
    expect(match('DIEN THOAI', 'điện thoại')).toBe(true);
    expect(match('điện thoại', 'Dien thoai cu')).toBe(true);
    expect(match('ao khoac', 'ÁO KHOÁC da')).toBe(true);
    expect(match('xe may', 'Xe   máy Honda')).toBe(true); // nhiều khoảng trắng
    expect(match('dien thoai', 'Máy tính')).toBe(false);
  });

  test('ký tự đặc biệt của regex được escape', () => {
    expect(match('(iphone', 'iphone 13')).toBe(false);
    expect(match('.*', 'bất kỳ')).toBe(false);
    expect(match('c++', 'Sách C++ cơ bản')).toBe(true);
  });
});

describe('API tìm kiếm không dấu', () => {
  let shop;
  beforeEach(() => {
    resetAll();
    shop = fakes.User.seed({ name: 'Chị Hương', isSeller: true, sellerStatus: 'approved', shopInfo: { shopName: 'Điện Máy Hương' } });
    seedProduct(fakes, shop, { title: 'Điện thoại Samsung A52', name: 'Điện thoại Samsung A52', status: 'active', soldCount: 3 });
    seedProduct(fakes, shop, { title: 'Ốp lưng điện thoại', name: 'Ốp lưng điện thoại', status: 'active' });
    seedProduct(fakes, shop, { title: 'Áo khoác da', name: 'Áo khoác da', status: 'active' });
  });

  test('gợi ý khi gõ "dien thoai": ra sản phẩm, từ khóa giữ dấu, và Shop', async () => {
    const res = await request(app).get('/api/search/suggest').query({ q: 'dien thoai' });
    expect(res.status).toBe(200);
    expect(res.body.products.map((p) => p.title)).toEqual(['Điện thoại Samsung A52', 'Ốp lưng điện thoại']);
    expect(res.body.keywords).toContain('điện thoại samsung a52');
    const shops = await request(app).get('/api/search/suggest').query({ q: 'dien may' });
    expect(shops.body.shops.map((s) => s.shopInfo.shopName)).toEqual(['Điện Máy Hương']);
  });

  test('tìm Shop theo tên người bán không dấu', async () => {
    const res = await request(app).get('/api/shops/search').query({ q: 'chi huong' });
    expect(res.body).toHaveLength(1);
  });

  test('GET /api/posts?search=ao khoac dùng regex không dấu', async () => {
    const original = mongoose.connection.readyState;
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    try {
      const res = await request(app).get('/api/posts').query({ search: 'ao khoac' });
      expect(res.status).toBe(200);
      expect(res.body.map((p) => p.title)).toEqual(['Áo khoác da']);
    } finally {
      Object.defineProperty(mongoose.connection, 'readyState', { value: original, configurable: true });
    }
  });
});
