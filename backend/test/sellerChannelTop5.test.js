/**
 * Seller Channel – 5 lỗi nặng (review 2026-12-03):
 * 1. biến thể giữ giá / tồn kho / SKU
 * 2. Lưu Cài đặt Shop không xóa mẫu trả lời nhanh
 * 3. chỉ về "chờ duyệt" khi sửa trường nội dung quan trọng
 * 4. (tiền thu hộ GHN: xem test/shippingController.test.js)
 * 5. API sản phẩm công khai không trả email / SĐT / địa chỉ lấy hàng của người bán
 */
const request = require('supertest');
jest.mock('../services/chatbotService', () => ({
  ...jest.requireActual('../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll, models } = require('./phase2/harness');
const { seedBasics, seedProduct } = require('./phase2/helpers');
const { contentChanged } = require('../utils/productModeration');

const FULL_FORM = {
  name: 'Áo', title: 'Áo', sku: 'A1', category: 'Thời trang', price: 100000, originalPrice: 0,
  stockQuantity: 5, quantity: 5, condition: 'Mới', location: 'TP.HCM', description: 'Áo đẹp',
  variants: JSON.stringify([{ name: 'Size M', price: 100000, stock: 3, sku: 'A1-M' }])
};

describe('Seller Channel – 5 lỗi nặng', () => {
  let ctx;
  let auth;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes, { settings: { autoApprovePosts: false } });
    auth = `Bearer ${tokenFor(ctx.seller)}`;
  });

  describe('1. biến thể giữ giá và tồn kho', () => {
    test('tạo sản phẩm có biến thể: lưu đủ name/price/stock/sku, bỏ trường lạ', async () => {
      const res = await request(app).post('/api/seller/products').set('Authorization', auth).send({
        ...FULL_FORM,
        variants: JSON.stringify([
          { name: ' Size M ', price: 120000, stock: 3, sku: 'A1-M', hack: 'x' },
          { name: 'Size L', price: '130000', stock: '0' },
          { name: '   ', price: 1, stock: 1 }
        ])
      });
      expect(res.status).toBe(201);
      const saved = fakes.Post.raw(res.body.product._id);
      expect(saved.variants).toHaveLength(2);
      expect(saved.variants[0]).toMatchObject({ name: 'Size M', price: 120000, stock: 3, sku: 'A1-M' });
      expect(saved.variants[0].hack).toBeUndefined();
      expect(saved.variants[1]).toMatchObject({ name: 'Size L', price: 130000, stock: 0 });
    });

    test('schema Product giữ price/stock/sku của biến thể', () => {
      const doc = new models.Product({ name: 'X', price: 1000, category: 'Khác', variants: [{ name: 'Đỏ', price: 5000, stock: 2, sku: 'D' }] });
      expect(doc.toObject().variants[0]).toMatchObject({ name: 'Đỏ', price: 5000, stock: 2, sku: 'D' });
    });
  });

  describe('2. Lưu Cài đặt Shop', () => {
    test('giữ nguyên mẫu trả lời nhanh và các trường không gửi', async () => {
      const quickReplies = [{ title: 'Chào', content: 'Shop chào bạn' }];
      fakes.User.raw(ctx.seller._id).shopInfo = { shopName: 'Shop A', taxCode: '123', quickReplies };
      const res = await request(app).put('/api/seller/shop').set('Authorization', auth).send({ shopName: 'Shop Mới', description: 'Mô tả' });
      expect(res.status).toBe(200);
      const info = fakes.User.raw(ctx.seller._id).shopInfo;
      expect(info).toMatchObject({ shopName: 'Shop Mới', description: 'Mô tả', taxCode: '123' });
      expect(info.quickReplies).toEqual(quickReplies);
    });
  });
});
