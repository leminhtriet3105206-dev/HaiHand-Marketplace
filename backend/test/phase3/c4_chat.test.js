/**
 * C4 – Chat: gắn sản phẩm phải thuộc người gửi/nhận; luật người bán luôn chạy;
 * route chuyển tiếp; socket chỉ chia sẻ online với danh bạ và không gửi typing tới người đã chặn mình.
 */
const request = require('supertest');
const mongoose = require('mongoose');
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true)
}));
const { app, fakes, tokenFor, resetAll } = require('../phase2/harness');
const { patchModel } = require('../phase1/fakeModel');
const { seedBasics, seedProduct } = require('../phase2/helpers');
const Message = require('../../models/Message');
const User = require('../../models/User');

fakes.Message = fakes.Message || patchModel(Message);
Message.distinct = jest.fn(async (field, filter) => {
  const key = Object.keys(filter)[0];
  return fakes.Message.all().filter((m) => String(m[key]) === String(filter[key])).map((m) => m[field]);
});

const send = (u, body) => request(app).post('/api/messages').set('Authorization', `Bearer ${tokenFor(u)}`).send(body);

describe('C4 – gửi / chuyển tiếp tin nhắn', () => {
  let ctx; let third; let p; let thirdProduct; let buyer2;
  beforeEach(() => {
    resetAll();
    fakes.Message.reset();
    ctx = seedBasics(fakes);
    third = fakes.User.seed({ name: 'Shop C', isSeller: true, sellerStatus: 'approved' });
    buyer2 = fakes.User.seed({ name: 'Buyer 2' });
    p = seedProduct(fakes, ctx.seller);
    thirdProduct = seedProduct(fakes, third);
  });

  test('gắn sản phẩm của bên thứ ba -> 400', async () => {
    const res = await send(ctx.buyer, { receiverId: ctx.seller._id, content: 'hi', postId: thirdProduct._id });
    expect(res.status).toBe(400);
    expect(fakes.Message.all()).toHaveLength(0);
  });

  test('người mua hỏi về sản phẩm của người bán -> 201', async () => {
    const res = await send(ctx.buyer, { receiverId: ctx.seller._id, content: 'còn hàng không?', postId: p._id });
    expect(res.status).toBe(201);
  });

  test('người bán không thể nhắn người lạ dù gắn sản phẩm của shop khác', async () => {
    // trước đây gắn postId của shop khác -> sellerId = shop khác -> bỏ qua luật
    const viaThird = await send(ctx.seller, { receiverId: buyer2._id, content: 'mua đi', postId: thirdProduct._id });
    expect(viaThird.status).toBe(400);
    const plain = await send(ctx.seller, { receiverId: buyer2._id, content: 'mua đi' });
    expect(plain.status).toBe(403);
  });

  test('chuyển tiếp: chỉ thành viên hội thoại gốc; người gửi lấy từ token', async () => {
    const first = await send(ctx.buyer, { receiverId: ctx.seller._id, content: 'Tin gốc' });
    expect(first.status).toBe(201);
    const id = first.body._id;
    const outsider = await request(app).post(`/api/messages/${id}/forward`).set('Authorization', `Bearer ${tokenFor(buyer2)}`).send({ receiverId: ctx.buyer._id });
    expect(outsider.status).toBe(403);
    const noAuth = await request(app).post(`/api/messages/${id}/forward`).send({ receiverId: buyer2._id });
    expect(noAuth.status).toBe(401);
    const ok = await request(app).post(`/api/messages/${id}/forward`).set('Authorization', `Bearer ${tokenFor(ctx.buyer)}`)
      .send({ senderId: ctx.seller._id, receiverId: third._id });
    expect(ok.status).toBe(201);
    const fwd = fakes.Message.all().find((m) => String(m.receiver) === String(third._id));
    expect(fwd).toBeTruthy();
    expect(String(fwd.sender)).toBe(String(ctx.buyer._id));
    expect(fwd.content).toBe('Tin gốc');
    expect((await request(app).post(`/api/messages/${new mongoose.Types.ObjectId()}/forward`).set('Authorization', `Bearer ${tokenFor(ctx.buyer)}`).send({ receiverId: third._id })).status).toBe(404);
  });
});

describe('C4 – socket presence / typing', () => {
  const { initSocket } = require('../../socket');
  function fakeIo() {
    const emitted = [];
    const io = {
      handlers: {},
      use() {},
      on(ev, cb) { this.handlers[ev] = cb; },
      to(room) { return { emit: (event, payload) => emitted.push({ room, event, payload }) }; },
      emit(event, payload) { emitted.push({ room: '*', event, payload }); }
    };
    return { io, emitted };
  }
  function fakeSocket(user) {
    const handlers = {};
    return {
      id: `s-${user._id}`, data: { userId: String(user._id), user }, disconnected: false, handlers, sent: [],
      join() {}, on(ev, cb) { handlers[ev] = cb; }, emit(event, payload) { this.sent.push({ event, payload }); }, disconnect() {}
    };
  }
  const flush = () => new Promise((r) => setImmediate(r));

  let a; let b; let stranger;
  beforeEach(() => {
    resetAll();
    fakes.Message.reset();
    a = fakes.User.seed({ name: 'A' });
    b = fakes.User.seed({ name: 'B' });
    stranger = fakes.User.seed({ name: 'Stranger' });
    fakes.Message.seed({ sender: a._id, receiver: b._id, content: 'x' });
  });

  test('online chỉ gửi cho người đã từng nhắn; không io.emit toàn hệ thống', async () => {
    const { io, emitted } = fakeIo();
    initSocket(io);
    const sb = fakeSocket(fakes.User.raw(b._id));
    io.handlers.connection(sb);
    await sb.data.contactsReady;
    const ss = fakeSocket(fakes.User.raw(stranger._id));
    io.handlers.connection(ss);
    await ss.data.contactsReady;
    const sa = fakeSocket(fakes.User.raw(a._id));
    io.handlers.connection(sa);
    await sa.data.contactsReady;

    const sync = sa.sent.find((e) => e.event === 'presence:sync');
    expect(sync.payload.onlineUserIds).toEqual([String(b._id)]);
    expect(emitted.filter((e) => e.room === '*')).toHaveLength(0);
    const updates = emitted.filter((e) => e.event === 'presence:update' && String(e.payload.userId) === String(a._id));
    expect(updates.map((e) => e.room)).toEqual([`user:${b._id}`]);
    expect(ss.sent.find((e) => e.event === 'presence:sync').payload.onlineUserIds).toEqual([]);
  });

  test('không gửi typing tới người đã chặn mình', async () => {
    fakes.User.raw(b._id).blockedUsers = [a._id];
    const { io, emitted } = fakeIo();
    initSocket(io);
    const sa = fakeSocket(fakes.User.raw(a._id));
    io.handlers.connection(sa);
    await sa.data.contactsReady;
    await sa.handlers['typing:start']({ toUserId: String(b._id) });
    await flush();
    expect(emitted.filter((e) => e.event === 'typing:update')).toHaveLength(0);
    await sa.handlers['typing:start']({ toUserId: String(stranger._id) });
    await flush();
    expect(emitted.filter((e) => e.event === 'typing:update')).toEqual([
      { room: `user:${stranger._id}`, event: 'typing:update', payload: { userId: String(a._id), isTyping: true } }
    ]);
  });
});
