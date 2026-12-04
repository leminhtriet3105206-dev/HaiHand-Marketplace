/**
 * Trang Shop & tìm Shop:
 * - GET /api/shops/search: tìm Shop đã duyệt theo tên Shop / tên người bán, không cần đăng nhập
 * - GET /api/users/public-profile/:id: chỉ trả sản phẩm đang bán / tạm hết hàng, không trả tin chờ duyệt / bị ẩn
 * - publicUser không lộ địa chỉ Shop, chỉ Tỉnh/Thành gửi hàng
 */
const request = require('supertest');
const { app, fakes, resetAll } = require('./phase2/harness');
const { seedProduct } = require('./phase2/helpers');
const { publicUser } = require('../utils/b2c');
const Review = require('../models/Review');
const Follow = require('../models/Follow');
const Message = require('../models/Message');

// Các model phụ của trang hồ sơ (không có DB trong test)
Review.find = jest.fn(() => ({ populate: jest.fn(async () => []) }));
Follow.countDocuments = jest.fn(async () => 0);
Message.distinct = jest.fn(async () => []);

const PICKUP = { fullName: 'Shop', phone: '0911111111', street: '1 Pasteur', provinceName: 'Hồ Chí Minh', districtName: 'Quận 1', wardName: 'Bến Nghé' };

describe('Trang Shop & tìm Shop', () => {
  let shop;
  beforeEach(() => {
    resetAll();
    fakes.Settings.seed({ autoApprovePosts: true });
    shop = fakes.User.seed({
      name: 'Nguyễn Văn Bán', email: 'ban@x.vn', phone: '0911111111', isSeller: true, sellerStatus: 'approved',
      shopInfo: { shopName: 'Đồ Cũ Sài Gòn', description: 'Hàng tuyển', address: '1 Pasteur, Q1', phone: '0911111111', taxCode: '999', pickupAddress: PICKUP, quickReplies: [{ title: 'a', content: 'b' }] }
    });
    fakes.User.seed({ name: 'Đồ Cũ Chờ Duyệt', isSeller: false, sellerStatus: 'pending', shopInfo: { shopName: 'Đồ Cũ Pending' } });
    fakes.User.seed({ name: 'Đồ Cũ Bị Khóa', isSeller: true, sellerStatus: 'approved', status: 'locked', shopInfo: { shopName: 'Đồ Cũ Locked' } });
    fakes.User.seed({ name: 'Người mua đồ cũ', isSeller: false, sellerStatus: 'none' });
  });

  test('tìm theo tên Shop: chỉ Shop đã duyệt, không bị khóa; có số sản phẩm đang bán; không lộ thông tin riêng', async () => {
    seedProduct(fakes, shop, { status: 'active' });
    seedProduct(fakes, shop, { status: 'out_of_stock', stockQuantity: 0 });
    seedProduct(fakes, shop, { status: 'pending' });
    seedProduct(fakes, shop, { status: 'inactive', sellerHidden: true });

    const res = await request(app).get('/api/shops/search').query({ q: 'đồ cũ' });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    const [found] = res.body;
    expect(found).toMatchObject({ _id: String(shop._id), productCount: 2, shopInfo: { shopName: 'Đồ Cũ Sài Gòn', province: 'Hồ Chí Minh' } });
    const json = JSON.stringify(found);
    for (const secret of ['ban@x.vn', '0911111111', '1 Pasteur', '999', 'quickReplies', 'pickupAddress']) expect(json).not.toContain(secret);
  });

  test('tìm theo tên người bán; từ khóa rỗng trả mảng rỗng; ký tự regex được escape', async () => {
    expect((await request(app).get('/api/shops/search').query({ q: 'văn bán' })).body).toHaveLength(1);
    expect((await request(app).get('/api/shops/search').query({ q: '  ' })).body).toEqual([]);
    const res = await request(app).get('/api/shops/search').query({ q: '.*' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  test('hồ sơ công khai chỉ trả sản phẩm đang bán / tạm hết hàng', async () => {
    const active = seedProduct(fakes, shop, { status: 'active' });
    const oos = seedProduct(fakes, shop, { status: 'out_of_stock', stockQuantity: 0 });
    seedProduct(fakes, shop, { status: 'pending' });
    seedProduct(fakes, shop, { status: 'inactive', sellerHidden: true });
    seedProduct(fakes, shop, { status: 'active', adminHidden: true });
    seedProduct(fakes, shop, { status: 'deleted' });

    const res = await request(app).get(`/api/users/public-profile/${shop._id}`);
    expect(res.status).toBe(200);
    expect(res.body.posts.map((p) => p._id).sort()).toEqual([String(active._id), String(oos._id)].sort());
    expect(res.body.user.shopInfo).toEqual({ shopName: 'Đồ Cũ Sài Gòn', description: 'Hàng tuyển', avatar: '', banner: '', province: 'Hồ Chí Minh' });
    expect(res.body).toHaveProperty('soldCount');
  });

  test('publicUser không có địa chỉ Shop', () => {
    const out = publicUser({ _id: '1', name: 'A', isSeller: true, shopInfo: { shopName: 'S', address: '1 Lê Lợi', pickupAddress: PICKUP } });
    expect(out.shopInfo.address).toBeUndefined();
    expect(out.shopInfo.province).toBe('Hồ Chí Minh');
  });
});

describe('Gợi ý khi gõ: GET /api/search/suggest', () => {
  let shop;
  beforeEach(() => {
    resetAll();
    shop = fakes.User.seed({ name: 'Bán Iphone', isSeller: true, sellerStatus: 'approved', email: 'x@y.vn', shopInfo: { shopName: 'iPhone Cũ Giá Rẻ' } });
    seedProduct(fakes, shop, { title: 'iPhone 13 Pro Max 256GB', name: 'iPhone 13 Pro Max 256GB', status: 'active', soldCount: 2 });
    seedProduct(fakes, shop, { title: 'Ốp lưng iPhone 14', name: 'Ốp lưng iPhone 14', status: 'active', soldCount: 9 });
    seedProduct(fakes, shop, { title: 'iPhone 11 chờ duyệt', name: 'iPhone 11 chờ duyệt', status: 'pending' });
    seedProduct(fakes, shop, { title: 'iPhone 12 bị ẩn', name: 'iPhone 12 bị ẩn', status: 'active', adminHidden: true });
    seedProduct(fakes, shop, { title: 'Áo khoác', name: 'Áo khoác', status: 'active' });
  });

  test('trả từ khóa, sản phẩm đang bán (tên bắt đầu bằng từ khóa xếp trước) và Shop', async () => {
    const res = await request(app).get('/api/search/suggest').query({ q: 'iphone' });
    expect(res.status).toBe(200);
    expect(res.body.products.map((p) => p.title)).toEqual(['iPhone 13 Pro Max 256GB', 'Ốp lưng iPhone 14']);
    expect(Object.keys(res.body.products[0]).sort()).toEqual(['_id', 'image', 'location', 'price', 'title']);
    expect(res.body.keywords).toEqual(expect.arrayContaining(['iphone 13 pro max 256gb', 'iphone 14']));
    expect(res.body.shops).toHaveLength(1);
    expect(res.body.shops[0].shopInfo.shopName).toBe('iPhone Cũ Giá Rẻ');
    expect(JSON.stringify(res.body)).not.toContain('x@y.vn');
  });

  test('từ khóa rỗng / chỉ khoảng trắng -> rỗng; ký tự regex không lỗi', async () => {
    expect((await request(app).get('/api/search/suggest').query({ q: '   ' })).body).toEqual({ keywords: [], products: [], shops: [] });
    const res = await request(app).get('/api/search/suggest').query({ q: '(iphone' });
    expect(res.status).toBe(200);
    expect(res.body.products).toEqual([]);
  });
});
