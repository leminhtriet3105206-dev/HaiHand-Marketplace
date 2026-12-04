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
const { PUBLIC_SELLER_FIELDS } = require('../utils/publicSellerFields');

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

  describe('3. chỉ sửa nội dung quan trọng mới về chờ duyệt (tắt tự duyệt)', () => {
    const put = (p, body) => request(app).put(`/api/seller/products/${p._id}`).set('Authorization', auth).send(body);
    const seedFull = () => seedProduct(fakes, ctx.seller, {
      status: 'active', sku: 'A1', description: 'Áo đẹp', condition: 'Mới', location: 'TP.HCM',
      variants: [{ name: 'Size M', price: 100000, stock: 3, sku: 'A1-M' }]
    });

    test('form gửi lại đủ trường nhưng chỉ nhập thêm hàng -> vẫn active', async () => {
      const p = seedFull();
      const res = await put(p, { ...FULL_FORM, stockQuantity: 20, quantity: 20 });
      expect(res.status).toBe(200);
      expect(fakes.Post.raw(p._id)).toMatchObject({ status: 'active', stockQuantity: 20 });
    });

    test('đổi giá, SKU, khu vực, giá/tồn kho biến thể -> vẫn active', async () => {
      const p = seedFull();
      const res = await put(p, {
        ...FULL_FORM, price: 90000, sku: 'A2', location: 'Hà Nội',
        variants: JSON.stringify([{ name: 'size m', price: 95000, stock: 10, sku: 'X' }])
      });
      expect(res.status).toBe(200);
      expect(fakes.Post.raw(p._id).status).toBe('active');
      expect(fakes.Post.raw(p._id).price).toBe(90000);
    });

    test.each([
      ['tên', { name: 'Áo mới', title: 'Áo mới' }],
      ['mô tả', { description: 'Mô tả khác' }],
      ['danh mục', { category: 'Điện tử' }],
      ['tình trạng', { condition: 'Đã qua sử dụng' }],
      ['thêm biến thể', { variants: JSON.stringify([{ name: 'Size M', price: 100000, stock: 3 }, { name: 'Size L', price: 100000, stock: 1 }]) }]
    ])('sửa %s -> pending', async (_label, change) => {
      const p = seedFull();
      const res = await put(p, { ...FULL_FORM, ...change });
      expect(res.status).toBe(200);
      expect(fakes.Post.raw(p._id).status).toBe('pending');
    });

    test('contentChanged: có ảnh mới luôn tính là sửa; không truyền product thì giữ cách cũ', () => {
      const product = { name: 'Áo', details: new Map([['brand', 'X']]) };
      expect(contentChanged({ name: 'Áo' }, [{ path: 'a.jpg' }], product)).toBe(true);
      expect(contentChanged({ name: 'Áo', details: JSON.stringify({ brand: 'X' }) }, [], product)).toBe(false);
      expect(contentChanged({ details: { brand: 'Y' } }, [], product)).toBe(true);
      expect(contentChanged({ price: 1 })).toBe(false);
      expect(contentChanged({ name: 'Áo' })).toBe(true);
    });
  });

  describe('5. API sản phẩm công khai không lộ thông tin riêng của người bán', () => {
    test('danh sách trường công khai không có email/SĐT/địa chỉ/mã số thuế/mẫu trả lời', () => {
      const fields = PUBLIC_SELLER_FIELDS.split(/\s+/);
      for (const bad of ['email', 'phone', 'shopInfo', 'shopInfo.phone', 'shopInfo.address', 'shopInfo.pickupAddress', 'shopInfo.taxCode', 'shopInfo.quickReplies', 'addresses', 'password']) {
        expect(fields).not.toContain(bad);
      }
      expect(fields).toEqual(expect.arrayContaining(['name', 'avatar', 'shopInfo.shopName']));
    });

    test('GET /api/posts/:id populate người bán chỉ với trường công khai', async () => {
      const p = seedProduct(fakes, ctx.seller, { status: 'active' });
      const original = models.Post.findById;
      const populateArgs = [];
      models.Post.findById = jest.fn((id) => {
        const q = original(id);
        const realPopulate = q.populate;
        q.populate = (...args) => { populateArgs.push(args); return realPopulate.apply(q, args); };
        return q;
      });
      try {
        const res = await request(app).get(`/api/posts/${p._id}`);
        expect(res.status).toBe(200);
      } finally {
        models.Post.findById = original;
      }
      expect(populateArgs).toEqual([['author sellerId', PUBLIC_SELLER_FIELDS]]);
    });
  });
});
