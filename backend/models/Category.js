// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Model danh mục.
// ============================================================================
const mongoose = require('mongoose');

// R3 (RESTRUCTURE): dời nguyên văn từ backend/app.js (trước đó là server.js), giữ tên model, schema và collection mặc định.
const Category = mongoose.models.Category || mongoose.model('Category', new mongoose.Schema({
  name: { type: String, required: true },
  image: { type: String, required: true },
  description: { type: String, default: '' }
}));

module.exports = Category;
