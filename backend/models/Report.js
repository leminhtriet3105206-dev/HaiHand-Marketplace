// ============================================================================
// Cụm chức năng: Đánh giá & báo cáo vi phạm
// Model báo cáo vi phạm.
// ============================================================================
const mongoose = require('mongoose');

// R3 (RESTRUCTURE): dời nguyên văn từ backend/app.js (trước đó là server.js), giữ tên model, schema và collection mặc định.
const reportSchema = new mongoose.Schema({
  reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  post: { type: mongoose.Schema.Types.ObjectId, ref: 'Post' },
  reason: String,
  status: { type: String, enum: ['Chờ xử lý', 'Đã xử lý'], default: 'Chờ xử lý' }
}, { timestamps: true });
// C1: mỗi người chỉ báo cáo một bài một lần
reportSchema.index({ reporter: 1, post: 1 }, { unique: true });
const Report = mongoose.models.Report || mongoose.model('Report', reportSchema);

module.exports = Report;
