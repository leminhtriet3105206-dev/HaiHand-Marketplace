// ============================================================================
// Cụm chức năng: Tin nhắn & chat hỗ trợ
// API chat hỗ trợ khách hàng với admin (/api/support).
// ============================================================================
// R5 (RESTRUCTURE): chat hỗ trợ khách hàng với admin (/api/support/*).
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const SupportConversation = require('../models/SupportConversation');
const { JWT_SECRET } = require('../utils/b2c');

module.exports = function createSupportRouter() {
  const router = express.Router();

  // --- API CHATBOT AI (LM STUDIO & MONGODB) ---
  async function supportCustomer(req, res, next) {
    try {
      const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
      if (!token) return res.status(401).json({ message: 'Vui lòng đăng nhập để liên hệ tư vấn.' });
      const decoded = jwt.verify(token, JWT_SECRET);
      const user = await User.findById(decoded.id || decoded._id).select('_id');
      if (!user) return res.status(401).json({ message: 'Phiên đăng nhập không hợp lệ.' });
      req.supportCustomerId = user._id;
      next();
    } catch { res.status(401).json({ message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' }); }
  }

  router.get('/api/support/conversation', supportCustomer, async (req, res) => {
    try {
      const conversation = await SupportConversation.findOne({ customer: req.supportCustomerId }).lean();
      res.json(conversation || { status: 'none', messages: [] });
    } catch { res.status(500).json({ message: 'Không tải được hội thoại hỗ trợ.' }); }
  });

  router.post('/api/support/start', supportCustomer, async (req, res) => {
    try {
      const conversation = await SupportConversation.findOneAndUpdate(
        { customer: req.supportCustomerId },
        { $setOnInsert: { customer: req.supportCustomerId, status: 'pending', unreadCount: 1, messages: [] } },
        { new: true, upsert: true, runValidators: true }
      );
      res.json(conversation);
    } catch { res.status(500).json({ message: 'Không kết nối được tư vấn viên.' }); }
  });

  router.post('/api/support/messages', supportCustomer, async (req, res) => {
    const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
    if (!content || content.length > 2000) return res.status(400).json({ message: 'Tin nhắn phải có từ 1 đến 2000 ký tự.' });
    try {
      const conversation = await SupportConversation.findOneAndUpdate(
        { customer: req.supportCustomerId },
        { $setOnInsert: { customer: req.supportCustomerId, status: 'pending' },
          $push: { messages: { sender: 'customer', content } }, $inc: { unreadCount: 1 } },
        { new: true, upsert: true, runValidators: true }
      );
      res.status(201).json(conversation);
    } catch { res.status(500).json({ message: 'Không gửi được yêu cầu hỗ trợ.' }); }
  });

  return router;
};
