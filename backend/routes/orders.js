// ============================================================================
// Cụm chức năng: Đặt hàng & đơn hàng
// API đơn hàng: đặt hàng theo user, người bán xác nhận, hủy, người mua xác nhận đã nhận, danh sách đơn.
// ============================================================================
// R5 (RESTRUCTURE): đơn hàng phía người mua/người bán: checkout theo user, xác nhận, hủy, đã nhận, danh sách đơn.
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const Order = require('../models/Order');
const { protect } = require('../middleware/auth');
const { canonicalStatus, orderBuyerId, orderSellerId } = require('../utils/b2c');
const { cancelOrder, transitionOrder, OrderError } = require('../services/orderService');
const { processCheckout } = require('../controllers/checkoutController');
const { trackServerEvent } = require('../tracking/track');

module.exports = function createOrdersRouter() {
  const router = express.Router();

  // ---------- Đặt hàng ----------
  // ==========================================
  // CHECKOUT CONTROLLER (POST /api/users/:userId/checkout & /api/checkout)
  // ==========================================
  router.post('/api/users/:userId/checkout', protect, (req, res, next) => {
    if (!req.user._id.equals(req.params.userId) && req.user.role !== 'Admin') {
      return res.status(403).json({ message: 'Không thể tiến hành đặt hàng thay cho tài khoản khác' });
    }
    req.body.userId = req.params.userId;
    return processCheckout(req, res, next);
  });

  // ---------- Phía người bán: danh sách, xác nhận ----------
  router.get('/api/orders/seller/:sellerId', protect, async (req, res) => {
    try {
      const sellerId = req.params.sellerId;
      const isOwner = req.user._id.equals
        ? req.user._id.equals(sellerId)
        : req.user._id.toString() === sellerId.toString();
      const isAdmin = req.user.role === 'Admin';

      if (!isOwner && !isAdmin) {
        return res.status(403).json({ error: 'Bạn không có quyền xem đơn hàng của Shop này' });
      }

      const orders = await Order.find({ $or: [{ seller: sellerId }, { sellerId }] })
        .populate('buyer buyerId', 'name email phone address')
        .populate('items', 'title name price images image')
        .sort({ createdAt: -1 });
      res.status(200).json(orders);
    } catch (error) { res.status(500).json({ error: 'Lỗi lấy đơn hàng của người bán' }); }
  });

  router.put('/api/orders/:orderId/confirm', protect, async (req, res) => {
    try {
      const order = await Order.findById(req.params.orderId);
      if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });

      const isAdmin = req.user.role === 'Admin';
      const isSellerOwner = String(orderSellerId(order)) === String(req.user._id);
      if (!isSellerOwner && !isAdmin) {
        return res.status(403).json({ message: 'Đơn hàng này không thuộc Shop của bạn' });
      }

      // B4: Pending -> Processing qua transitionOrder (chỉ COD hoặc đã escrow); thông báo gửi đúng người mua
      const updated = await transitionOrder(order._id, 'Processing', { role: isSellerOwner ? 'seller' : 'admin', userId: req.user._id });
      res.status(200).json({ message: 'Đã xác nhận đơn hàng!', order: updated });
    } catch (error) {
      if (error instanceof OrderError) return res.status(error.status).json({ message: error.message, code: error.code });
      res.status(500).json({ message: 'Lỗi xác nhận đơn' });
    }
  });

  // ---------- Hủy đơn / xác nhận đã nhận ----------
  router.put('/api/orders/:orderId/cancel', protect, async (req, res) => {
    try {
      const order = await Order.findById(req.params.orderId);
      if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });

      // B3: hủy đơn qua orderService.cancelOrder (cổng nguyên tử, hoàn tiền 1 lần, trả kho khi đã trừ)
      const uid = req.user._id;
      let role = null;
      if (req.user.role === 'Admin') role = 'admin';
      else if (String(orderBuyerId(order)) === String(uid)) role = 'buyer';
      else if (String(orderSellerId(order)) === String(uid)) role = 'seller';
      if (!role) return res.status(403).json({ message: 'Bạn không có quyền hủy đơn hàng này' });

      const result = await cancelOrder(order._id, { by: { role, userId: uid }, reason: req.body && req.body.reason });

      trackServerEvent('order_cancelled', {
        userId: orderBuyerId(order),
        props: { orderId: order._id, by: role }
      });

      res.status(200).json({
        message: '✅ Đã hủy đơn, hoàn tiền vào ví (nếu có) và trả hàng lại vào kho thành công!',
        refunded: result.refunded,
        order: result.order
      });
    } catch (error) {
      if (error instanceof OrderError) return res.status(error.status).json({ message: error.message, code: error.code });
      console.error("Lỗi hủy đơn:", error);
      res.status(500).json({ message: 'Lỗi hệ thống khi hủy đơn' });
    }
  });

  router.put('/api/orders/:orderId/receive', protect, async (req, res) => {
    try {
      const order = await Order.findById(req.params.orderId);
      if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });

      const isAdmin = req.user.role === 'Admin';
      const isBuyerOwner = String(orderBuyerId(order)) === String(req.user._id);
      if (!isBuyerOwner && !isAdmin) {
        return res.status(403).json({ message: 'Bạn không phải là người mua của đơn hàng này' });
      }

      // B4: người mua bấm "Đã nhận hàng": Shipped -> Delivered -> Completed, hoặc Delivered -> Completed
      const actor = { role: isBuyerOwner ? 'buyer' : 'admin', userId: req.user._id };
      const current = canonicalStatus(order.status);
      if (!['Shipped', 'Delivered'].includes(current)) {
        return res.status(400).json({ message: 'Đơn hàng chưa được giao, không thể xác nhận!' });
      }
      if (current === 'Shipped') await transitionOrder(order._id, 'Delivered', actor, { silent: true });
      const updated = await transitionOrder(order._id, 'Completed', actor);
      res.status(200).json({ message: 'Cảm ơn bạn đã xác nhận nhận hàng!', order: updated });
    } catch (error) {
      if (error instanceof OrderError) return res.status(error.status).json({ message: error.message, code: error.code });
      res.status(500).json({ error: 'Lỗi xác nhận' });
    }
  });

  // ---------- Danh sách đơn của người mua ----------
  router.get('/api/users/:userId/orders', protect, async (req, res) => {
    try {
      const userId = req.params.userId;
      const isOwner = req.user._id.equals
        ? req.user._id.equals(userId)
        : req.user._id.toString() === userId.toString();
      const isAdmin = req.user.role === 'Admin';

      if (!isOwner && !isAdmin) {
        return res.status(403).json({ error: 'Bạn không có quyền xem đơn hàng của người dùng này' });
      }

      const orders = await Order.find({ $or: [{ buyer: userId }, { buyerId: userId }] })
        .populate('items')
        .sort({ createdAt: -1 });
      res.status(200).json(orders);
    } catch (error) { res.status(500).json({ error: 'Lỗi lấy đơn hàng' }); }
  });

  return router;
};
