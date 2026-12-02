/**
 * C5 – Chatbot: user lấy từ token (bỏ userId trong body); escape regex location từ LLM; timeout LLM.
 */
const request = require('supertest');
const mongoose = require('mongoose');
const mockProcessChatbot = jest.fn(async () => ({ reply: 'ok', products: [] }));
jest.mock('../../services/chatbotService', () => ({
  ...jest.requireActual('../../services/chatbotService'),
  refreshProductSearch: jest.fn(async () => true),
  processChatbot: (...args) => mockProcessChatbot(...args)
}));
const { app, fakes, tokenFor, resetAll } = require('../phase2/harness');
const { productFilter, chatModel } = jest.requireActual('../../services/chatbotService');
const UserInterestProfile = require('../../models/UserInterestProfile');

describe('C5 – /api/chatbot/ask', () => {
  let user; let victim; let findOne;
  beforeEach(() => {
    resetAll();
    mockProcessChatbot.mockClear();
    user = fakes.User.seed({ name: 'U' });
    victim = fakes.User.seed({ name: 'Victim' });
    findOne = jest.spyOn(UserInterestProfile, 'findOne').mockReturnValue({ lean: async () => null });
  });
  afterEach(() => findOne.mockRestore());

  const userFilters = () => findOne.mock.calls.map(([q]) => (q.$or || []).filter((c) => c.userId).map((c) => String(c.userId))).flat();

  test('bỏ qua userId trong body khi không có token', async () => {
    const res = await request(app).post('/api/chatbot/ask').send({ message: 'áo', userId: String(victim._id) });
    expect(res.status).toBe(200);
    expect(userFilters()).not.toContain(String(victim._id));
  });

  test('có token -> dùng user trong token', async () => {
    const res = await request(app).post('/api/chatbot/ask').set('Authorization', `Bearer ${tokenFor(user)}`)
      .send({ message: 'áo', userId: String(victim._id) });
    expect(res.status).toBe(200);
    expect(userFilters()).toEqual([String(user._id)]);
  });
});

describe('C5 – productFilter / ChatOpenAI', () => {
  test('location được escape và giới hạn độ dài', () => {
    const q = productFilter({ location: '(a+)+$.*' + 'x'.repeat(200) });
    expect(q.location.$regex.startsWith('\\(a\\+\\)\\+\\$\\.\\*')).toBe(true);
    expect(q.location.$regex.length).toBeLessThanOrEqual(60 * 2);
    expect(() => new RegExp(q.location.$regex)).not.toThrow();
    expect(productFilter({ location: { $ne: 1 } }).location).toBeUndefined();
    expect(productFilter({ minPrice: 'abc' }).price).toBeUndefined();
  });

  test('ChatOpenAI có timeout 20s và maxRetries 1', () => {
    expect(chatModel.timeout).toBe(20000);
    expect(chatModel.maxRetries ?? chatModel.caller?.maxRetries).toBe(1);
  });
});
