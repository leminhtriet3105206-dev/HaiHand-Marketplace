// ============================================================================
// Cụm chức năng: Thông báo
// Model thông báo gửi riêng từng người dùng.
// ============================================================================
const mongoose = require('mongoose');

// R3 (RESTRUCTURE): dời nguyên văn từ backend/app.js (trước đó là server.js), giữ tên model, schema và collection mặc định.
const UserNotification = mongoose.models.UserNotification || mongoose.model('UserNotification', new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  title: String,
  message: String,
  link: String,
  isRead: { type: Boolean, default: false }
}, { timestamps: true }));

module.exports = UserNotification;
