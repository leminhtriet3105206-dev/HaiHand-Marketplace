/**
 * B7 – Checkout: gộp dòng trùng, giữ kho nguyên tử, chỉ bán sản phẩm hiển thị,
 * chặn tự mua, whitelist phương thức thanh toán, kiểm giá / tồn kho khi đăng bán.
 */
const request = require('supertest');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
jest.mock('../../services/shipping', () => ({
  ...jest.requireActual('../../services/shipping'),
  quotePackage: jest.fn(async () => ({ fee: 30000, provider: 'mock', carrier: 'Mock' }))
}));
const { app, fakes, tokenFor, resetAll } = require('./harness');
const { seedBasics, seedProduct } = require('./helpers');

function checkout(user, body) {
  return request(app).post('/api/checkout').set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
}

describe('B7 – checkout & kho', () => {
  let ctx;
  beforeEach(() => {
    resetAll();
    ctx = seedBasics(fakes, { wallet: 1000000 });
  });

  test('dòng trùng sản phẩm được gộp -> không bán vượt tồn kho', async () => {
    const p = seedProduct(fakes, ctx.seller, { stockQuantity: 3, quantity: 3 });
    const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 2 }, { productId: p._id, quantity: 2 }], paymentMethod: 'COD' });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(3);
    expect(fakes.Order.all()).toHaveLength(0);
  });

  test('COD trừ kho nguyên tử, hết hàng -> sold, đơn đánh dấu stockDeducted', async () => {
    const p = seedProduct(fakes, ctx.seller, { stockQuantity: 2, quantity: 2 });
    const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 2 }], paymentMethod: 'COD' });
    expect(res.status).toBe(200);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(0);
    expect(fakes.Post.raw(p._id).status).toBe('sold');
    expect(fakes.Order.all()[0].stockDeducted).toBe(true);
  });

  test('2 người mua song song món cuối cùng -> chỉ 1 đơn, kho không âm', async () => {
    const p = seedProduct(fakes, ctx.seller, { stockQuantity: 1, quantity: 1 });
    const buyer2 = fakes.User.seed({ ...fakes.User.raw(ctx.buyer._id), _id: undefined, name: 'Buyer2' });
    const [a, b] = await Promise.all([
      checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'COD' }),
      checkout(buyer2, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'COD' })
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses[0]).toBe(200);
    expect(statuses[1]).toBeGreaterThanOrEqual(400);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(0);
    expect(fakes.Order.all()).toHaveLength(1);
  });

  test('HAIPAY thiếu tiền -> trả lại kho đã giữ', async () => {
    fakes.User.raw(ctx.buyer._id).walletBalance = 1000;
    const p = seedProduct(fakes, ctx.seller, { stockQuantity: 2, quantity: 2 });
    const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'HAIPAY' });
    expect(res.status).toBe(400);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(2);
  });

  test('sản phẩm chờ duyệt / bị ẩn không mua được', async () => {
    const pending = seedProduct(fakes, ctx.seller, { status: 'pending' });
    const hidden = seedProduct(fakes, ctx.seller, { status: 'inactive' });
    for (const p of [pending, hidden]) {
      const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'COD' });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(fakes.Post.raw(p._id).stockQuantity).toBe(5);
    }
    expect(fakes.Order.all()).toHaveLength(0);
  });

  test('không mua được sản phẩm của chính mình; sản phẩm không có chủ -> 400', async () => {
    const own = seedProduct(fakes, ctx.seller);
    const res = await checkout(ctx.seller, { items: [{ productId: own._id, quantity: 1 }], paymentMethod: 'COD', shippingAddress: require('./helpers').ADDRESS });
    expect(res.status).toBe(400);
    const orphan = seedProduct(fakes, ctx.seller, { sellerId: undefined, author: undefined });
    const res2 = await checkout(ctx.buyer, { items: [{ productId: orphan._id, quantity: 1 }], paymentMethod: 'COD' });
    expect(res2.status).toBe(400);
    expect(fakes.Order.all()).toHaveLength(0);
  });

  test('shop chưa được duyệt -> không tạo đơn (VNPAY lẫn COD), kho giữ nguyên', async () => {
    const shop = fakes.User.raw(ctx.seller._id);
    shop.isSeller = false;
    shop.sellerStatus = 'none';
    const p = seedProduct(fakes, ctx.seller);
    for (const paymentMethod of ['VNPAY', 'COD']) {
      const res = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/chưa được duyệt/);
    }
    expect(fakes.Order.all()).toHaveLength(0);
    expect(fakes.PaymentSession.all()).toHaveLength(0);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(5);

    shop.isSeller = true;
    shop.sellerStatus = 'approved';
    const ok = await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'VNPAY' });
    expect(ok.status).toBe(200);
    expect(ok.body.paymentUrl).toBeTruthy();
    expect(fakes.Order.all()[0].sellerId.toString()).toBe(ctx.seller._id.toString());
  });

  test('phương thức thanh toán lạ hoặc đang tắt -> 400', async () => {
    const p = seedProduct(fakes, ctx.seller);
    expect((await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'FREE' })).status).toBe(400);
    fakes.Settings.all()[0].codEnabled = false;
    expect((await checkout(ctx.buyer, { items: [{ productId: p._id, quantity: 1 }], paymentMethod: 'COD' })).status).toBe(400);
    expect(fakes.Order.all()).toHaveLength(0);
    expect(fakes.Post.raw(p._id).stockQuantity).toBe(5);
  });

  test('đăng bán: giá < 1.000đ hoặc tồn kho lẻ/âm -> 400', async () => {
    const auth = `Bearer ${tokenFor(ctx.seller)}`;
    const bad = [
      { price: '999', stockQuantity: '1' },
      { price: '1500.5', stockQuantity: '1' },
      { price: '150000', stockQuantity: '1.5' },
      { price: '150000', stockQuantity: '-1' }
    ];
    for (const b of bad) {
      const res = await request(app).post('/api/seller/products').set('Authorization', auth)
        .field('name', 'Áo').field('price', b.price).field('category', 'Thời trang').field('stockQuantity', b.stockQuantity);
      expect(res.status).toBe(400);
    }
    const p = seedProduct(fakes, ctx.seller);
    const upd = await request(app).put(`/api/seller/products/${p._id}`).set('Authorization', auth).send({ price: 500 });
    expect(upd.status).toBe(400);
    expect(fakes.Post.raw(p._id).price).toBe(100000);
  });
});
