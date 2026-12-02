// ============================================================================
// Cụm chức năng: Vận chuyển & địa chỉ (GHN)
// Xử lý webhook GHN: kiểm token, cập nhật trạng thái đơn.
// ============================================================================
const crypto = require('crypto');
const Order = require('../models/Order');
const { canonicalStatus } = require('../utils/b2c');
const { cancelOrder, transitionOrder } = require('../services/orderService');

/**
 * Controller: Xử lý Webhook cập nhật trạng thái vận đơn thời gian thực từ GHN (Giao Hàng Nhanh)
 * Endpoint: POST /api/webhook/ghn
 *
 * B6:
 * - Bắt buộc header `x-ghn-token` khớp GHN_WEBHOOK_TOKEN (so sánh bằng crypto.timingSafeEqual), sai -> 401.
 *   Chưa cấu hình GHN_WEBHOOK_TOKEN -> 503 (không nhận webhook không xác thực).
 * - Đổi trạng thái qua transitionOrder, hủy / hoàn hàng qua cancelOrder.
 * - Đơn đã đóng (released / refunded / Completed / Cancelled) bị bỏ qua.
 * - Chỉ phản hồi { ok: true }, không trả dữ liệu đơn hàng.
 */
const SHIPPING_STATUSES = ['picking', 'picked', 'storing', 'transporting', 'sorting', 'delivering'];
const CANCEL_STATUSES = ['cancel', 'return', 'returned'];
const CLOSED_PAYMENT = ['released', 'refunded'];
const CLOSED_STATUS = ['Completed', 'Cancelled'];

function tokenMatches(provided, expected) {
  const a = Buffer.from(String(provided || ''), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length) {
    crypto.timingSafeEqual(b, b); // giữ thời gian xử lý tương đương
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

const SYSTEM = { role: 'system' };

async function safeTransition(orderId, to) {
  try {
    return await transitionOrder(orderId, to, SYSTEM);
  } catch (err) {
    console.warn(`[GHN Webhook] Bỏ qua chuyển ${to} cho đơn ${orderId}: ${err.message}`);
    return null;
  }
}

const handleGHNWebhook = async (req, res) => {
  try {
    const expected = (process.env.GHN_WEBHOOK_TOKEN || '').trim();
    if (!expected) {
      return res.status(503).json({ ok: false, message: 'Webhook GHN chưa được cấu hình' });
    }
    if (!tokenMatches(req.get('x-ghn-token'), expected)) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' });
    }

    const { ClientOrderCode, Status, Reason, OrderCode, Description } = req.body || {};
    if (!ClientOrderCode || !Status) {
      return res.status(400).json({ ok: false, message: 'Thiếu ClientOrderCode hoặc Status' });
    }

    const order = await Order.findById(String(ClientOrderCode));
    if (!order) return res.status(200).json({ ok: true });

    const normalizedStatus = String(Status).trim();
    const lowerStatus = normalizedStatus.toLowerCase();
    const logDescription = String(Reason || Description || `Cập nhật trạng thái vận chuyển từ GHN: ${normalizedStatus}`).trim().slice(0, 500);

    // Ghi hành trình (atomic), kể cả khi đơn đã đóng
    const set = { shippingStatus: normalizedStatus };
    if (OrderCode && !order.trackingCode) set.trackingCode = String(OrderCode).trim();
    await Order.updateOne(
      { _id: order._id },
      { $push: { trackingLogs: { status: normalizedStatus, description: logDescription, updated_at: new Date() } }, $set: set }
    );

    // Đơn đã đóng -> không đổi trạng thái / tiền
    const current = canonicalStatus(order.status);
    if (CLOSED_PAYMENT.includes(order.paymentStatus) || CLOSED_STATUS.includes(current)) {
      return res.status(200).json({ ok: true });
    }

    if (lowerStatus === 'delivered') {
      if (current === 'Processing') await safeTransition(order._id, 'Shipped');
      await safeTransition(order._id, 'Delivered');
    } else if (SHIPPING_STATUSES.includes(lowerStatus)) {
      if (current === 'Processing') await safeTransition(order._id, 'Shipped');
    } else if (CANCEL_STATUSES.includes(lowerStatus)) {
      try {
        await cancelOrder(order._id, { by: SYSTEM, reason: logDescription, skipShipmentCancel: true });
      } catch (cancelErr) {
        console.warn('[GHN Webhook] Không hủy được đơn:', cancelErr.message);
      }
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('❌ [GHN Webhook Error]:', error.message);
    return res.status(500).json({ ok: false });
  }
};

module.exports = {
  handleGHNWebhook
};
