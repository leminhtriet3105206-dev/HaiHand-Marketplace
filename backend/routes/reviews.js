// ============================================================================
// Cụm chức năng: Đánh giá & báo cáo vi phạm
// API đánh giá người bán sau khi nhận hàng (POST /api/reviews).
// ============================================================================
// R5 (RESTRUCTURE): đánh giá người bán (POST /api/reviews).
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const { protectStrict } = require('../middleware/auth');
const { canonicalStatus, orderBuyerId, orderSellerId } = require('../utils/b2c');
const Review = require('../models/Review');

module.exports = function createReviewsRouter() {
  const router = express.Router();

  // C1: chỉ người mua của đơn đã Completed; cổng nguyên tử isReviewed false -> true
  router.post('/api/reviews', protectStrict, async (req, res) => {
    try {
      const { orderId } = req.body || {};
      const rating = Number(req.body && req.body.rating);
      const comment = String((req.body && req.body.comment) || '').trim().slice(0, 1000);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ message: 'Số sao phải là số nguyên từ 1 đến 5' });
      }
      if (!comment) return res.status(400).json({ message: 'Vui lòng nhập nhận xét' });
      if (!orderId || !mongoose.Types.ObjectId.isValid(String(orderId))) {
        return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
      }
      const order = await Order.findById(String(orderId));
      if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
      if (String(orderBuyerId(order)) !== String(req.user._id)) {
        return res.status(403).json({ message: 'Bạn không phải người mua của đơn hàng này' });
      }
      if (canonicalStatus(order.status) !== 'Completed') {
        return res.status(400).json({ message: 'Chỉ đánh giá được đơn hàng đã hoàn thành' });
      }

      const gated = await Order.findOneAndUpdate(
        { _id: order._id, isReviewed: { $ne: true } },
        { $set: { isReviewed: true } },
        { new: true }
      );
      if (!gated) return res.status(409).json({ message: 'Đơn hàng này đã được đánh giá rồi!' });

      try {
        await Review.create({ seller: orderSellerId(order), buyer: req.user._id, rating, comment, orderId: order._id });
      } catch (createErr) {
        await Order.updateOne({ _id: order._id }, { $set: { isReviewed: false } });
        throw createErr;
      }
      res.status(200).json({ message: "Đánh giá thành công!" });
    } catch (error) { res.status(500).json({ error: "Lỗi gửi đánh giá" }); }
  });

  return router;
};
