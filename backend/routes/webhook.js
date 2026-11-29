const express = require('express');
const router = express.Router();
const { handleGHNWebhook } = require('../controllers/webhookController');

/**
 * Route: POST /api/webhook/ghn
 * Mô tả: Endpoint nhận dữ liệu trạng thái đơn hàng thời gian thực từ GHN.
 * B6: không dùng JWT người dùng; controller bắt buộc header x-ghn-token khớp GHN_WEBHOOK_TOKEN.
 */
router.post('/ghn', handleGHNWebhook);

module.exports = router;

