// ============================================================================
// Cụm chức năng: Giỏ hàng & yêu thích
// API danh sách yêu thích (/api/users/favorites).
// ============================================================================
// R5 (RESTRUCTURE): danh sách yêu thích (/api/users/favorites).
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const { protectStrict } = require('../middleware/auth');
const { recordServerEvent } = require('../services/behaviorAnalysisService');
const { requireSelfParam } = require('../middleware/adminGuards');

module.exports = function createFavoritesRouter() {
  const router = express.Router();

  router.post('/api/users/favorites', protectStrict, async (req, res) => {
    try {
      // C1: user lấy từ token, bỏ userId trong body
      const user = await User.findById(req.user._id);
      if (!user) return res.status(404).json({ error: 'User not found' });

      if (!req.body || !mongoose.Types.ObjectId.isValid(String(req.body.postId || ''))) {
        return res.status(400).json({ error: 'Sản phẩm không hợp lệ' });
      }
      if (!user.favorites) user.favorites = [];
      const postIdStr = req.body.postId.toString();
      const index = user.favorites.findIndex(id => id.toString() === postIdStr);

      let isAdded = false;
      if (index === -1) {
        user.favorites.push(req.body.postId);
        isAdded = true;
      } else {
        user.favorites.splice(index, 1);
      }

      await user.save();

      // Server-side favorite event tracking
      try {
        recordServerEvent({
          userId: user._id,
          type: isAdded ? 'favorite_add' : 'favorite_remove',
          productId: req.body.postId,
          source: 'favorites'
        });
      } catch (e) {}

      res.status(200).json({ message: 'Ok', favorited: isAdded });
    } catch (error) { res.status(500).json({ error: 'Lỗi' }); }
  });

  router.get('/api/users/favorites/:userId', protectStrict, requireSelfParam('userId'), async (req, res) => {
    try {
      const user = await User.findById(req.params.userId).populate('favorites');
      res.status(200).json(user ? user.favorites : []);
    } catch (error) { res.status(200).json([]); }
  });

  return router;
};
