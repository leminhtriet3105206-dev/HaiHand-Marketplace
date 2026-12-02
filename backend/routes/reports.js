// ============================================================================
// Cụm chức năng: Đánh giá & báo cáo vi phạm
// API báo cáo bài đăng vi phạm (POST /api/reports).
// ============================================================================
// R5 (RESTRUCTURE): báo cáo bài đăng (POST /api/reports).
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const mongoose = require('mongoose');
const { Post } = require('../models/Product');
const { protectStrict } = require('../middleware/auth');
const Report = require('../models/Report');

module.exports = function createReportsRouter({ sendAdminNotification }) {
  const router = express.Router();

  router.post('/api/reports', protectStrict, async (req, res) => {
    try {
      // C1: người báo cáo lấy từ token; mỗi người 1 báo cáo / bài
      const postId = req.body && req.body.postId;
      const reason = String((req.body && req.body.reason) || '').trim().slice(0, 500);
      if (!postId || !mongoose.Types.ObjectId.isValid(String(postId))) return res.status(400).json({ message: 'Bài đăng không hợp lệ' });
      if (!reason) return res.status(400).json({ message: 'Vui lòng nhập lý do báo cáo' });
      if (!(await Post.exists({ _id: String(postId) }))) return res.status(404).json({ message: 'Không tìm thấy bài đăng' });
      if (await Report.exists({ reporter: req.user._id, post: String(postId) })) {
        return res.status(409).json({ message: 'Bạn đã báo cáo bài đăng này rồi' });
      }
      try {
        await Report.create({ reporter: req.user._id, post: String(postId), reason });
      } catch (dupErr) {
        if (dupErr && dupErr.code === 11000) return res.status(409).json({ message: 'Bạn đã báo cáo bài đăng này rồi' });
        throw dupErr;
      }


      await sendAdminNotification(
        '🚩 Có báo cáo mới!',
        'Một bài đăng vừa bị người dùng báo cáo vi phạm. Hãy kiểm tra ngay!',
        '/admin/reports',
        'REPORT'
      );

      res.json({ message: "Đã gửi báo cáo thành công!" });
    } catch (e) { res.status(500).json({ error: "Lỗi" }); }
  });

  return router;
};
