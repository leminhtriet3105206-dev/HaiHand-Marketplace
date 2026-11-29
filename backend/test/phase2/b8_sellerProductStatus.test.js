/**
 * B8 – Người bán không tự đổi status; ẩn/hiện riêng; sửa sản phẩm đã duyệt -> chờ duyệt lại;
 * nhập hàng cho sản phẩm hết hàng -> mở bán lại.
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll } = require('./harness');
const { seedBasics, seedProduct } = require('./helpers');

describe('B8 – trạng thái sản phẩm do người bán', () => {
  let ctx;
  let auth;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes, { settings: { autoApprovePosts: false } });
    auth = `Bearer ${tokenFor(ctx.seller)}`;
  });
  const put = (p, body) => request(app).put(`/api/seller/products/${p._id}`).set('Authorization', auth).send(body);
  const vis = (p, visible) => request(app).patch(`/api/seller/products/${p._id}/visibility`).set('Authorization', auth).send({ visible });

  test('gửi status trong PUT bị bỏ qua: sản phẩm chờ duyệt không tự lên active', async () => {
    const p = seedProduct(fakes, ctx.seller, { status: 'pending' });
    const res = await put(p, { status: 'active', stockQuantity: 3 });
    expect(res.status).toBe(200);
    expect(fakes.Post.raw(p._id).status).toBe('pending');
  });

  test('sửa nội dung sản phẩm đã duyệt khi tắt tự duyệt -> pending', async () => {
    const p = seedProduct(fakes, ctx.seller, { status: 'active' });
    expect((await put(p, { description: 'Mô tả mới' })).status).toBe(200);
    expect(fakes.Post.raw(p._id).status).toBe('pending');
  });

  test('bật tự duyệt: sửa nội dung vẫn active', async () => {
    fakes.Settings.all()[0].autoApprovePosts = true;
    const p = seedProduct(fakes, ctx.seller, { status: 'active' });
    expect((await put(p, { description: 'Mô tả mới' })).status).toBe(200);
    expect(fakes.Post.raw(p._id).status).toBe('active');
  });

  test('chỉ đổi tồn kho: 0 -> out_of_stock, nhập lại -> active; sản phẩm chờ duyệt vẫn pending', async () => {
    const p = seedProduct(fakes, ctx.seller, { status: 'active' });
    await put(p, { stockQuantity: 0 });
    expect(fakes.Post.raw(p._id).status).toBe('out_of_stock');
    await put(p, { stockQuantity: 4 });
    expect(fakes.Post.raw(p._id).status).toBe('active');

    const pending = seedProduct(fakes, ctx.seller, { status: 'pending' });
    await put(pending, { stockQuantity: 0 });
    expect(fakes.Post.raw(pending._id).status).toBe('pending');
  });

  test('ẩn / hiện riêng cho sản phẩm đã duyệt; không mở lại sản phẩm admin đã ẩn hoặc đang chờ duyệt', async () => {
    const p = seedProduct(fakes, ctx.seller, { status: 'active' });
    expect((await vis(p, false)).status).toBe(200);
    expect(fakes.Post.raw(p._id)).toMatchObject({ status: 'inactive', sellerHidden: true });
    expect((await vis(p, true)).status).toBe(200);
    expect(fakes.Post.raw(p._id)).toMatchObject({ status: 'active', sellerHidden: false });

    const banned = seedProduct(fakes, ctx.seller, { status: 'inactive', adminHidden: true });
    expect((await vis(banned, true)).status).toBe(400);
    expect(fakes.Post.raw(banned._id).status).toBe('inactive');

    const pending = seedProduct(fakes, ctx.seller, { status: 'pending' });
    expect((await vis(pending, false)).status).toBe(400);
    expect((await request(app).delete(`/api/seller/products/${pending._id}`).set('Authorization', auth)).status).toBe(400);
    expect(fakes.Post.raw(pending._id).status).toBe('pending');
  });

  test('PUT /api/posts/:id cũng tính lại trạng thái (sửa nội dung -> pending)', async () => {
    const p = seedProduct(fakes, ctx.seller, { status: 'active' });
    const res = await request(app).put(`/api/posts/${p._id}`).set('Authorization', auth).send({ title: 'Tên mới' });
    expect(res.status).toBe(200);
    expect(fakes.Post.raw(p._id).status).toBe('pending');
  });
});
