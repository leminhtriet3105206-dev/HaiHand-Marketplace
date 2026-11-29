/**
 * B2 – Trạng thái sản phẩm 'pending' hợp lệ; sản phẩm chờ duyệt không lên catalog.
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll, models } = require('./harness');
const { productStatusOf, PENDING_PRODUCT_STATUSES, isDeletedProductStatus } = require('../../utils/b2c');

describe('B2 – trạng thái sản phẩm', () => {
  let seller;
  beforeEach(() => {
    resetAll();
    seller = fakes.User.seed({ name: 'Shop', role: 'Khách hàng', isSeller: true, sellerStatus: 'approved' });
    fakes.Settings.seed({ autoApprovePosts: false });
  });

  test('seller tạo sản phẩm khi tắt tự duyệt -> 201, status pending', async () => {
    const res = await request(app)
      .post('/api/seller/products')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .field('name', 'Áo khoác').field('price', '150000').field('category', 'Thời trang').field('stockQuantity', '3');
    expect(res.status).toBe(201);
    expect(res.body.product.status).toBe('pending');
    expect(fakes.Post.all()[0].status).toBe('pending');
  });

  test('seller tạo sản phẩm tồn kho 0 khi tắt tự duyệt -> vẫn pending (không lách kiểm duyệt)', async () => {
    const res = await request(app)
      .post('/api/seller/products')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .field('name', 'Áo').field('price', '150000').field('category', 'Thời trang').field('stockQuantity', '0');
    expect(res.status).toBe(201);
    expect(res.body.product.status).toBe('pending');
  });

  test('POST /api/posts khi tắt tự duyệt -> 201, status pending', async () => {
    const res = await request(app)
      .post('/api/posts')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .field('title', 'Quạt').field('price', '200000').field('category', 'Gia dụng').field('stockQuantity', '1');
    expect(res.status).toBe(201);
    expect(res.body.product.status).toBe('pending');
  });

  test('bật tự duyệt -> active', async () => {
    fakes.Settings.reset();
    fakes.Settings.seed({ autoApprovePosts: true });
    const res = await request(app)
      .post('/api/seller/products')
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .field('name', 'Áo').field('price', '150000').field('category', 'Thời trang').field('stockQuantity', '2');
    expect(res.status).toBe(201);
    expect(res.body.product.status).toBe('active');
  });

  test('schema chuẩn hóa giá trị cũ về chữ thường', async () => {
    const { Post } = models;
    const cases = { PENDING: 'pending', Pending: 'pending', 'Chờ duyệt': 'pending', APPROVED: 'active', SOLD: 'sold', DELETED: 'deleted' };
    for (const [legacy, expected] of Object.entries(cases)) {
      const p = new Post({ name: 'x', price: 1000, category: 'c', stockQuantity: 1, status: legacy });
      await p.validate();
      expect(p.status).toBe(expected);
    }
    const pendingNoStock = new Post({ name: 'x', price: 1000, category: 'c', stockQuantity: 0, status: 'pending' });
    await pendingNoStock.validate();
    expect(pendingNoStock.status).toBe('pending');
  });

  test('helper trạng thái', () => {
    expect(PENDING_PRODUCT_STATUSES).toEqual(expect.arrayContaining(['pending', 'PENDING', 'Pending', 'Chờ duyệt']));
    expect(productStatusOf({ status: 'APPROVED' })).toBe('active');
    expect(isDeletedProductStatus('DELETED')).toBe(true);
    expect(isDeletedProductStatus('deleted')).toBe(true);
  });

  test('GET /api/posts/:id ẩn sản phẩm đã xóa mềm (deleted chữ thường)', async () => {
    const p = fakes.Post.seed({ name: 'x', title: 'x', price: 1000, category: 'c', status: 'deleted', sellerId: seller._id, author: seller._id });
    const res = await request(app).get(`/api/posts/${p._id}`);
    expect(res.status).toBe(404);
  });
});
