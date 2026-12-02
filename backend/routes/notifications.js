// ============================================================================
// Cụm chức năng: Thông báo
// API thông báo của người dùng và admin (/api/notifications).
// ============================================================================
// R5 (RESTRUCTURE): thông báo của người dùng và admin (/api/notifications/*).
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const { protectStrict, optionalJwtAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/adminGuards');

module.exports = function createNotificationsRouter() {
  const router = express.Router();

  // A6: thông báo admin chỉ cho admin (session portal hoặc JWT admin); thông báo cá nhân lấy user từ JWT
  const requireAdminForAdminScope = (req, res, next) => {
    const { role, scope } = req.query;
    if (scope === 'admin' || role === 'admin') return requireAdmin(req, res, next);
    return next();
  };

  router.get('/api/notifications', requireAdminForAdminScope, optionalJwtAuth, async (req, res) => {
    try {
      const { role, scope, type, limit } = req.query;

      // 1. Admin portal scope: Return ONLY admin/system-level notifications
      if (scope === 'admin' || role === 'admin') {
        const adminFilter = {
          $or: [
            { targetRole: 'admin' },
            { recipientRole: 'admin' },
            { type: { $in: ['SELLER', 'PRODUCT', 'WITHDRAWAL', 'REPORT'] } }
          ]
        };
        if (type) {
          adminFilter.type = type;
        }
        const maxLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 30));
        const notifs = await Notification.find(adminFilter).sort({ createdAt: -1 }).limit(maxLimit);
        const unreadCount = await Notification.countDocuments({ ...adminFilter, isRead: false });

        return res.json({
          notifications: notifs,
          unreadCount,
          unreadByType: {}
        });
      }

      const userId = req.user?._id ? String(req.user._id) : null;
      if (!userId) {
        return res.json({ notifications: [], unreadCount: 0, unreadByType: {} });
      }

      const userObjectId = mongoose.Types.ObjectId.isValid(userId) ? new mongoose.Types.ObjectId(userId) : userId;

      // Base query for personal user notifications (strictly exclude admin notifications)
      const baseQuery = {
        $or: [
          { userId: userObjectId },
          { user: userObjectId },
          { shopId: userObjectId }
        ],
        targetRole: { $ne: 'admin' },
        recipientRole: { $ne: 'admin' }
      };

      // Filter by role context if requested
      if (role === 'seller') {
        baseQuery.$and = [
          {
            $or: [
              { recipientRole: 'seller' },
              { targetRole: 'seller' },
              { shopId: userObjectId },
              { type: { $in: ['NEW_ORDER', 'SELLER'] } }
            ]
          }
        ];
      } else if (role === 'buyer') {
        baseQuery.$and = [
          {
            $or: [
              { recipientRole: 'buyer' },
              { targetRole: 'buyer' },
              { recipientRole: { $exists: false } },
              { type: { $in: ['ORDER', 'ORDER_STATUS', 'PAYMENT', 'MESSAGE', 'SYSTEM'] } }
            ]
          }
        ];
      }

      // Optional type filter
      if (type) {
        baseQuery.type = type;
      }

      const maxLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 30));
      const notifs = await Notification.find(baseQuery).sort({ createdAt: -1 }).limit(maxLimit);
      const unreadCount = await Notification.countDocuments({ ...baseQuery, isRead: false });

      // Aggregate unread notifications grouped by type for sidebar badges
      const unreadGroupQuery = {
        $or: [
          { userId: userObjectId },
          { user: userObjectId },
          { shopId: userObjectId }
        ],
        targetRole: { $ne: 'admin' },
        recipientRole: { $ne: 'admin' },
        isRead: false
      };
      if (role === 'seller') {
        unreadGroupQuery.$and = [
          {
            $or: [
              { recipientRole: 'seller' },
              { targetRole: 'seller' },
              { shopId: userObjectId },
              { type: { $in: ['NEW_ORDER', 'SELLER'] } }
            ]
          }
        ];
      }

      const unreadGroupAgg = await Notification.aggregate([
        { $match: unreadGroupQuery },
        { $group: { _id: '$type', count: { $sum: 1 } } }
      ]);

      const unreadByType = {};
      unreadGroupAgg.forEach(item => {
        if (item._id) unreadByType[item._id] = item.count;
      });

      res.json({
        notifications: notifs,
        unreadCount,
        unreadByType
      });
    } catch (error) {
      console.error('Lỗi lấy danh sách thông báo:', error);
      res.status(500).json({ error: "Lỗi lấy danh sách thông báo: " + error.message });
    }
  });

  router.put('/api/notifications/:id/read', protectStrict, async (req, res) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({ error: "ID thông báo không hợp lệ" });
      }
      const me = req.user._id;
      const updated = await Notification.findOneAndUpdate(
        { _id: req.params.id, $or: [{ userId: me }, { user: me }, { shopId: me }] },
        { $set: { isRead: true } },
        { new: true }
      );
      if (!updated) return res.status(404).json({ error: "Không tìm thấy thông báo" });
      res.json({ success: true, notification: updated });
    } catch (error) {
      res.status(500).json({ error: "Lỗi cập nhật thông báo" });
    }
  });

  router.put('/api/notifications/read-all', protectStrict, async (req, res) => {
    try {
      const userId = String(req.user._id);

      if (!userId) {
        return res.status(400).json({ error: "Thiếu userId" });
      }

      const userObjectId = mongoose.Types.ObjectId.isValid(userId) ? new mongoose.Types.ObjectId(userId) : userId;
      // Express 5: req.body là undefined khi request không có body
      const { role, type } = req.body || {};

      const filter = {
        $or: [
          { userId: userObjectId },
          { user: userObjectId },
          { shopId: userObjectId }
        ],
        targetRole: { $ne: 'admin' },
        recipientRole: { $ne: 'admin' },
        isRead: false
      };

      if (type) {
        filter.type = type;
      }

      if (role === 'seller') {
        filter.$and = [
          {
            $or: [
              { recipientRole: 'seller' },
              { shopId: userObjectId },
              { type: { $in: ['NEW_ORDER', 'SELLER'] } }
            ]
          }
        ];
      }

      const result = await Notification.updateMany(filter, { isRead: true });
      res.json({ success: true, modifiedCount: result.modifiedCount });
    } catch (error) {
      res.status(500).json({ error: "Lỗi cập nhật tất cả thông báo" });
    }
  });

  router.put('/api/notifications/read-by-type', protectStrict, async (req, res) => {
    try {
      const userId = String(req.user._id);

      const type = (req.body && req.body.type) || req.query.type;
      if (!userId || !type) {
        return res.status(400).json({ error: "Thiếu userId hoặc type" });
      }

      const userObjectId = mongoose.Types.ObjectId.isValid(userId) ? new mongoose.Types.ObjectId(userId) : userId;
      const filter = {
        $or: [
          { userId: userObjectId },
          { user: userObjectId },
          { shopId: userObjectId }
        ],
        type,
        isRead: false
      };

      const result = await Notification.updateMany(filter, { isRead: true });
      res.json({ success: true, modifiedCount: result.modifiedCount });
    } catch (error) {
      res.status(500).json({ error: "Lỗi cập nhật thông báo theo loại" });
    }
  });

  return router;
};
