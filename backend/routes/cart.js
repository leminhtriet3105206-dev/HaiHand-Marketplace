// ============================================================================
// Cụm chức năng: Giỏ hàng & yêu thích
// API giỏ hàng của người mua (/api/users/cart).
// ============================================================================
// R5 (RESTRUCTURE): giỏ hàng (/api/users/cart).
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const { Post } = require('../models/Product');
const { protectStrict } = require('../middleware/auth');
const { recordServerEvent } = require('../services/behaviorAnalysisService');
const { requireSelfParam } = require('../middleware/adminGuards');
const { PUBLIC_SELLER_FIELDS } = require('../utils/publicSellerFields');

module.exports = function createCartRouter() {
  const router = express.Router();

  router.get('/api/users/cart/:userId', protectStrict, requireSelfParam('userId'), async (req, res) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
        return res.status(200).json([]);
      }
      const user = await User.findById(req.params.userId);
      if (!user || !user.cart) return res.status(200).json([]);

      let cartWithDetails = [];
      for (let item of user.cart) {
        const postDetail = await Post.findById(item.product).populate('author sellerId', PUBLIC_SELLER_FIELDS);
        if (postDetail) cartWithDetails.push({ product: postDetail, quantity: item.quantity });
      }
      res.status(200).json(cartWithDetails);
    } catch (error) { res.status(200).json([]); }
  });

  router.delete('/api/users/cart/clear/:userId', protectStrict, requireSelfParam('userId'), async (req, res) => {
    try {
      const user = await User.findById(req.params.userId);
      if (user) { user.cart = []; await user.save(); }
      res.status(200).json([]);
    } catch (error) { res.status(500).json({ message: "Lỗi Server" }); }
  });

  router.delete('/api/users/cart/:userId/:postId', protectStrict, requireSelfParam('userId'), async (req, res) => {
    try {
      const user = await User.findById(req.params.userId);
      if (!user) return res.status(404).json({ message: "Không tìm thấy user" });
      user.cart = user.cart.filter(item => item.product && item.product.toString() !== req.params.postId);
      await user.save();

      res.status(200).json(user.cart);
    } catch (error) { res.status(500).json({ message: "Lỗi Server" }); }
  });

  router.post('/api/users/cart', protectStrict, async (req, res) => {
    try {
      // C1: user lấy từ token; quantity là số nguyên (dương khi thêm mới, có thể âm để giảm)
      const postId = String((req.body && req.body.postId) || '');
      const quantity = Number(req.body && req.body.quantity);
      if (!mongoose.Types.ObjectId.isValid(postId)) return res.status(400).json({ message: 'Sản phẩm không hợp lệ' });
      if (!Number.isInteger(quantity) || quantity === 0 || Math.abs(quantity) > 1000) {
        return res.status(400).json({ message: 'Số lượng phải là số nguyên khác 0' });
      }
      const user = await User.findById(req.user._id);
      if (!user) return res.status(404).json({ message: "Không tìm thấy người dùng" });
      if (!user.cart) user.cart = [];

      const itemIndex = user.cart.findIndex(item => item.product && item.product.toString() === postId);
      if (itemIndex > -1) {
        const next = (Number(user.cart[itemIndex].quantity) || 0) + quantity;
        if (next <= 0) user.cart.splice(itemIndex, 1);
        else user.cart[itemIndex].quantity = next;
      } else {
        if (quantity < 0) return res.status(400).json({ message: 'Số lượng phải là số nguyên dương' });
        user.cart.push({ product: postId, quantity });
      }
      await user.save();

      // Server-side cart event tracking
      try {
        recordServerEvent({
          userId: user._id,
          type: 'cart_add',
          productId: postId,
          source: 'cart',
          meta: { quantity }
        });
      } catch (e) {}

      res.status(200).json(user.cart);
    } catch (error) { res.status(500).json({ message: "Lỗi Server" }); }
  });

  return router;
};
