// ============================================================================
// Cụm chức năng: Đánh giá & báo cáo vi phạm
// Model đánh giá sản phẩm / người bán.
// ============================================================================
const mongoose = require('mongoose');

// R3 (RESTRUCTURE): dời nguyên văn từ backend/app.js (trước đó là server.js), giữ tên model, schema và collection mặc định.
// Đánh giá gắn với từng sản phẩm trong đơn (product). Đánh giá cũ (trước 2026-12-04) chỉ có
// seller + orderId, không có product: vẫn tính vào điểm shop, và hiện ở sản phẩm của đơn đó.
const reviewSchema = new mongoose.Schema({
  seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, required: true },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', index: true },
  productName: { type: String, default: '' },
  productImage: { type: String, default: '' }
}, { timestamps: true });
// Mỗi sản phẩm trong một đơn chỉ được đánh giá một lần (bỏ qua đánh giá cũ không có product)
reviewSchema.index({ orderId: 1, product: 1 }, { unique: true, partialFilterExpression: { product: { $exists: true } } });

const Review = mongoose.models.Review || mongoose.model('Review', reviewSchema);

module.exports = Review;
