/**
 * Nạp backend/server.js để test bằng supertest, với các model chính được thay bằng bản giả lập.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-phase1';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-phase1';
process.env.VNP_HASHSECRET = process.env.VNP_HASHSECRET || 'test-vnp-hash-secret';
// Đặt chuỗi rỗng thay vì delete: dotenv (app.js) không ghi đè biến đã tồn tại, nên sẽ không nạp lại URI Atlas từ .env
process.env.MONGO_URI = '';
process.env.MONGODB_URI = '';

const mongoose = require('mongoose');
mongoose.set('bufferCommands', false);

const jwt = require('jsonwebtoken');
const { patchModel } = require('./fakeModel');

const User = require('../../models/User');
const Transaction = require('../../models/Transaction');
const Notification = require('../../models/Notification');
const Order = require('../../models/Order');
const { Post } = require('../../models/Product');
const OtpToken = require('../../models/OtpToken');

const fakes = {
  User: patchModel(User, { hidden: ['password', 'walletPin'] }),
  Transaction: patchModel(Transaction),
  Notification: patchModel(Notification),
  Order: patchModel(Order),
  Post: patchModel(Post),
  OtpToken: patchModel(OtpToken)
};

// Chặn gửi thông báo realtime / email trong test
const notificationService = require('../../utils/notificationService');
notificationService.sendNotification = jest.fn(async () => true);
notificationService.sendAdminNotification = jest.fn(async () => true);

const { app } = require('../../server');

function tokenFor(user, extra = {}) {
  return jwt.sign({ id: String(user._id), role: user.role || 'Khách hàng', ...extra }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

function resetAll() {
  Object.values(fakes).forEach((f) => f.reset());
}

module.exports = { app, fakes, tokenFor, resetAll, models: { User, Transaction, Notification, Order, Post, OtpToken } };
