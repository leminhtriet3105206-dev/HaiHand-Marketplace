/**
 * A5 – Sửa/xóa sản phẩm cần đăng nhập + là chủ sản phẩm hoặc Admin; xóa mềm.
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll } = require('./serverHarness');

describe('A5 – PUT/DELETE /api/posts/:id', () => {
  let seller;
  let stranger;
  let admin;
  let post;

  beforeEach(() => {
    resetAll();
    seller = fakes.User.seed({ name: 'Seller', role: 'Khách hàng', isSeller: true, sellerStatus: 'approved' });
    stranger = fakes.User.seed({ name: 'Stranger', role: 'Khách hàng' });
    admin = fakes.User.seed({ name: 'Admin', role: 'Admin' });
    post = fakes.Post.seed({ title: 'Áo', name: 'Áo', price: 100000, sellerId: seller._id, author: seller._id, status: 'active', stockQuantity: 2 });
    fakes.User.seed({ name: 'Buyer', cart: [{ product: post._id, quantity: 1 }], favorites: [post._id] });
  });

  test('PUT không token -> 401', async () => {
    const res = await request(app).put(`/api/posts/${post._id}`).send({ price: 1 });
    expect(res.status).toBe(401);
    expect(fakes.Post.raw(post._id).price).toBe(100000);
  });

  test('PUT bởi người khác -> 403', async () => {
    const res = await request(app).put(`/api/posts/${post._id}`).set('Authorization', `Bearer ${tokenFor(stranger)}`).send({ price: 5000 });
    expect(res.status).toBe(403);
    expect(fakes.Post.raw(post._id).price).toBe(100000);
  });

  test('PUT bởi chủ: sửa được field cho phép, bỏ qua status/sellerId/author', async () => {
    const res = await request(app)
      .put(`/api/posts/${post._id}`)
      .set('Authorization', `Bearer ${tokenFor(seller)}`)
      .send({ title: 'Áo mới', price: 120000, status: 'APPROVED', sellerId: stranger._id, author: stranger._id });
    expect(res.status).toBe(200);
    const raw = fakes.Post.raw(post._id);
    // B8: status do server tính (tắt tự duyệt + sửa nội dung -> chờ duyệt lại), không lấy từ client
    expect(raw).toMatchObject({ title: 'Áo mới', price: 120000, status: 'pending' });
    expect(String(raw.sellerId)).toBe(String(seller._id));
    expect(String(raw.author)).toBe(String(seller._id));
  });

  test('PUT giá không hợp lệ -> 400', async () => {
    for (const price of [0, -5, 999, 1500.5, 'abc']) {
      const res = await request(app).put(`/api/posts/${post._id}`).set('Authorization', `Bearer ${tokenFor(seller)}`).send({ price });
      expect(res.status).toBe(400);
    }
  });

  test('DELETE không token -> 401; người khác -> 403', async () => {
    expect((await request(app).delete(`/api/posts/${post._id}`)).status).toBe(401);
    expect((await request(app).delete(`/api/posts/${post._id}`).set('Authorization', `Bearer ${tokenFor(stranger)}`)).status).toBe(403);
    expect(fakes.Post.raw(post._id).status).toBe('active');
  });

  test('DELETE bởi chủ -> xóa mềm, gỡ khỏi giỏ/yêu thích', async () => {
    const res = await request(app).delete(`/api/posts/${post._id}`).set('Authorization', `Bearer ${tokenFor(seller)}`);
    expect(res.status).toBe(200);
    expect(fakes.Post.raw(post._id)).toBeTruthy();
    expect(fakes.Post.raw(post._id).status).toBe('deleted'); // B2: chuẩn hóa chữ thường
    const buyer = fakes.User.all().find((u) => u.name === 'Buyer');
    expect(buyer.cart).toHaveLength(0);
    expect(buyer.favorites).toHaveLength(0);
    // xem chi tiết sản phẩm đã xóa -> 404
    expect((await request(app).get(`/api/posts/${post._id}`)).status).toBe(404);
  });

  test('Admin xóa được sản phẩm của người khác', async () => {
    const res = await request(app).delete(`/api/posts/${post._id}`).set('Authorization', `Bearer ${tokenFor(admin, { role: 'Admin' })}`);
    expect(res.status).toBe(200);
  });
});
