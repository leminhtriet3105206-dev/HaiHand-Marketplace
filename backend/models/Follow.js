// ============================================================================
// Cụm chức năng: Người dùng, hồ sơ & theo dõi
// Model quan hệ theo dõi giữa người dùng.
// ============================================================================
const mongoose = require('mongoose');

// R3 (RESTRUCTURE): dời nguyên văn từ backend/app.js (trước đó là server.js), giữ tên model, schema và collection mặc định.
const Follow = mongoose.models.Follow || mongoose.model('Follow', new mongoose.Schema({
  follower: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  following: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true }));

module.exports = Follow;
