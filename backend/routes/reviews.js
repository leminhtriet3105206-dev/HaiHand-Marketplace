// ============================================================================
// Cụm chức năng: Đánh giá & báo cáo vi phạm
// API đánh giá sản phẩm sau khi nhận hàng:
//   POST /api/reviews                      người mua đánh giá một sản phẩm trong đơn đã hoàn thành
//   GET  /api/reviews/order/:orderId       trang "Đánh giá sản phẩm" của một đơn (người mua)
//   GET  /api/reviews/product/:productId   đánh giá công khai của đúng một sản phẩm
// ============================================================================
const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const { Post } = require('../models/Product');
const { protectStrict } = require('../middleware/auth');
const { canonicalStatus, orderBuyerId, orderSellerId } = require('../utils/b2c');
const Review = require('../models/Review');

/** Các sản phẩm trong đơn: ưu tiên orderItems (có tên/ảnh lúc mua), dự phòng items (đơn cũ). */
function orderProductLines(order) {
  const lines = [];
  const seen = new Set();
  const push = (id, extra = {}) => {
    if (!id) return;
    const key = String(id._id || id);
    if (!mongoose.Types.ObjectId.isValid(key) || seen.has(key)) return;
    seen.add(key);
    lines.push({ productId: key, name: extra.name || '', image: extra.image || '', price: extra.price, quantity: extra.quantity || 1 });
  };
  for (const it of order.orderItems || []) push(it && it.productId, it || {});
  if (!lines.length) {
    for (const it of order.items || []) {
      if (!it) continue;
      if (typeof it === 'object' && !(it instanceof mongoose.Types.ObjectId) && !it._bsontype) {
        push(it.product || it.productId || it._id, it);
      } else {
        push(it);
      }
    }
  }
  return lines;
}

function publicReview(r) {
  return {
    _id: r._id,
    rating: r.rating,
    comment: r.comment,
    createdAt: r.createdAt,
    productName: r.productName || '',
    buyer: r.buyer && typeof r.buyer === 'object' ? { _id: r.buyer._id, name: r.buyer.name, avatar: r.buyer.avatar } : null
  };
}

module.exports = function createReviewsRouter() {
  const router = express.Router();

  // C1: chỉ người mua của đơn đã Completed; mỗi sản phẩm trong đơn được đánh giá 1 lần.
  // Đơn chuyển isReviewed = true khi mọi sản phẩm trong đơn đã có đánh giá.
  router.post('/api/reviews', protectStrict, async (req, res) => {
    try {
      const { orderId, productId } = req.body || {};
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
      if (order.isReviewed === true) return res.status(409).json({ message: 'Đơn hàng này đã được đánh giá rồi!' });

      const lines = orderProductLines(order);
      let line = null;
      if (productId) {
        line = lines.find((l) => l.productId === String(productId));
        if (!line) return res.status(400).json({ message: 'Sản phẩm này không thuộc đơn hàng' });
      } else if (lines.length === 1) {
        line = lines[0];
      } else if (lines.length > 1) {
        return res.status(400).json({ message: 'Vui lòng chọn sản phẩm cần đánh giá' });
      }

      if (!line) {
        // Đơn cũ không có thông tin sản phẩm: chỉ đánh giá người bán như trước, cổng nguyên tử isReviewed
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
        return res.status(200).json({ message: 'Đánh giá thành công!', orderReviewed: true });
      }

      const existing = await Review.findOne({ orderId: order._id, product: line.productId });
      if (existing) return res.status(409).json({ message: 'Bạn đã đánh giá sản phẩm này rồi!' });

      let productName = line.name;
      let productImage = line.image;
      if (!productName || !productImage) {
        const p = await Post.findById(line.productId).select('title name images').lean();
        if (p) {
          productName = productName || p.title || p.name || '';
          productImage = productImage || (Array.isArray(p.images) && p.images[0]) || '';
        }
      }

      try {
        await Review.create({
          seller: orderSellerId(order), buyer: req.user._id, rating, comment, orderId: order._id,
          product: line.productId, productName, productImage
        });
      } catch (createErr) {
        if (createErr && createErr.code === 11000) return res.status(409).json({ message: 'Bạn đã đánh giá sản phẩm này rồi!' });
        throw createErr;
      }

      const reviewedCount = await Review.countDocuments({ orderId: order._id, product: { $in: lines.map((l) => l.productId) } });
      const orderReviewed = reviewedCount >= lines.length;
      if (orderReviewed) await Order.updateOne({ _id: order._id }, { $set: { isReviewed: true } });
      res.status(200).json({ message: 'Đánh giá thành công!', orderReviewed });
    } catch (error) { res.status(500).json({ error: 'Lỗi gửi đánh giá' }); }
  });

  // Trang "Đánh giá sản phẩm" của một đơn: danh sách sản phẩm + đánh giá đã gửi (chỉ người mua)
  router.get('/api/reviews/order/:orderId', protectStrict, async (req, res) => {
    try {
      const { orderId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(String(orderId))) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
      const order = await Order.findById(String(orderId));
      if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
      if (String(orderBuyerId(order)) !== String(req.user._id)) {
        return res.status(403).json({ message: 'Bạn không phải người mua của đơn hàng này' });
      }

      const lines = orderProductLines(order);
      const reviews = await Review.find({ orderId: order._id }).lean();
      const byProduct = new Map(reviews.filter((r) => r.product).map((r) => [String(r.product), r]));
      const legacy = reviews.find((r) => !r.product) || null;

      const missing = lines.filter((l) => !l.name || !l.image).map((l) => l.productId);
      const posts = missing.length ? await Post.find({ _id: { $in: missing } }).select('title name images').lean() : [];
      const postById = new Map(posts.map((p) => [String(p._id), p]));

      const items = lines.map((l) => {
        const p = postById.get(l.productId);
        const r = byProduct.get(l.productId);
        return {
          productId: l.productId,
          name: l.name || (p && (p.title || p.name)) || 'Sản phẩm',
          image: l.image || (p && Array.isArray(p.images) && p.images[0]) || '',
          price: l.price,
          quantity: l.quantity,
          review: r ? { rating: r.rating, comment: r.comment, createdAt: r.createdAt } : null
        };
      });

      const status = canonicalStatus(order.status);
      res.status(200).json({
        order: { _id: order._id, status, createdAt: order.createdAt, isReviewed: order.isReviewed === true },
        canReview: status === 'Completed' && order.isReviewed !== true,
        items,
        legacyReview: legacy ? { rating: legacy.rating, comment: legacy.comment, createdAt: legacy.createdAt } : null
      });
    } catch (error) { res.status(500).json({ message: 'Lỗi tải đánh giá đơn hàng' }); }
  });

  // Đánh giá công khai của một sản phẩm (kèm đánh giá cũ không gắn sản phẩm của các đơn có sản phẩm này)
  router.get('/api/reviews/product/:productId', async (req, res) => {
    try {
      const { productId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(String(productId))) {
        return res.status(200).json({ reviews: [], count: 0, avgRating: null, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } });
      }
      const pid = new mongoose.Types.ObjectId(String(productId));
      const direct = await Review.find({ product: pid }).populate('buyer', 'name avatar').lean();

      let legacy = [];
      try {
        const orders = await Order.find({ $or: [{ 'orderItems.productId': pid }, { items: pid }] }).select('_id').limit(500).lean();
        const orderIds = (orders || []).map((o) => o._id);
        if (orderIds.length) {
          legacy = await Review.find({ orderId: { $in: orderIds }, product: { $exists: false } }).populate('buyer', 'name avatar').lean();
        }
      } catch (e) { legacy = []; }

      const all = [...(direct || []), ...(legacy || [])]
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
      const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      let sum = 0;
      for (const r of all) { distribution[r.rating] = (distribution[r.rating] || 0) + 1; sum += r.rating; }
      const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      res.status(200).json({
        reviews: all.slice((page - 1) * limit, page * limit).map(publicReview),
        count: all.length,
        avgRating: all.length ? Math.round((sum / all.length) * 10) / 10 : null,
        distribution
      });
    } catch (error) {
      res.status(200).json({ reviews: [], count: 0, avgRating: null, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } });
    }
  });

  return router;
};

module.exports.orderProductLines = orderProductLines;
