// ============================================================================
// Cụm chức năng: Quản trị (admin)
// Model doanh thu sàn.
// ============================================================================
const mongoose = require('mongoose');

// R3 (RESTRUCTURE): dời nguyên văn từ backend/app.js (trước đó là server.js), giữ tên model, schema và collection mặc định.
const Revenue = mongoose.models.Revenue || mongoose.model('Revenue', new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  commissionAmount: { type: Number, required: true },
  description: { type: String, default: 'Chiết khấu 5% từ đơn hàng' }
}, { timestamps: true }));

module.exports = Revenue;
