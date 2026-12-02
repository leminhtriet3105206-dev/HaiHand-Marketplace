// ============================================================================
// Cụm chức năng: Trợ lý AI: chatbot & tìm kiếm bằng ảnh
// API trợ lý AI: hỏi đáp tìm sản phẩm và tìm kiếm bằng ảnh.
// ============================================================================
// R5 (RESTRUCTURE): chatbot AI và tìm kiếm bằng hình ảnh.
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const mongoose = require('mongoose');
const { optionalJwtAuth } = require('../middleware/auth');

const { processChatbot, processImageSearch } = require('../services/chatbotService');

module.exports = function createChatbotRouter() {
  const router = express.Router();

  // ---------- Chatbot hỏi đáp ----------
  router.post('/api/chatbot/ask', optionalJwtAuth, async (req, res) => {
    try {
      // C5: user lấy từ token (không tin userId trong body)
      const { message, history, image, anonymousId } = req.body || {};
      const userId = req.user ? String(req.user._id) : null;
      if (image) {
        return res.status(400).json({ error: 'Vui lòng dùng mục Tìm kiếm bằng hình ảnh trên header.', redirectTo: '/image-search' });
      }
      if (typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Vui lòng cung cấp tin nhắn' });
      }

      // Load UserInterestProfile to personalize ambiguous searches
      let profile = null;
      try {
        const UserInterestProfile = require('../models/UserInterestProfile');
        const orQueries = [];
        if (userId && mongoose.Types.ObjectId.isValid(userId)) {
          orQueries.push({ userId: new mongoose.Types.ObjectId(userId) });
        }
        if (anonymousId && typeof anonymousId === 'string') {
          orQueries.push({ anonymousId: anonymousId.trim() });
        }
        if (orQueries.length > 0) {
          profile = await UserInterestProfile.findOne({ $or: orQueries }).lean();
        }
      } catch (e) {}

      const result = await processChatbot(message, history, null, profile);
      res.json(result);
    } catch (error) {
      console.error("Lỗi Chatbot:", error);
      res.status(500).json({
        error: 'Không thể xử lý yêu cầu. Hãy kiểm tra Qwen3-VL, BGE-M3 và LM Studio ở cổng 1235.'
      });
    }
  });

  // ---------- Tìm kiếm bằng ảnh ----------
  router.post('/api/image-search/search', async (req, res) => {
    try {
      const { image, message } = req.body;
      if (typeof image !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,/i.test(image) || image.length > 7_000_000) {
        return res.status(400).json({ error: 'Vui lòng chọn ảnh JPG, PNG hoặc WebP không quá 5 MB' });
      }
      res.json(await processImageSearch(image, message));
    } catch (error) {
      console.error('Lỗi tìm kiếm bằng hình ảnh:', error);
      res.status(500).json({ error: 'Không thể tìm kiếm bằng hình ảnh. Hãy kiểm tra LM Studio rồi thử lại.' });
    }
  });

  return router;
};
