/**
 * B3 + B4 – Nghiệp vụ trạng thái đơn hàng tập trung.
 *
 * - cancelOrder(): hủy đơn nguyên tử; hoàn tiền escrow đúng 1 lần; trả kho chỉ khi đã trừ kho.
 */
const Order = require('../models/Order');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const notificationService = require('../utils/notificationService');
const { STATUS_TO_CANONICAL, canonicalStatus, orderBuyerId, orderSellerId } = require('../utils/b2c');
const { orderSellerReceive } = require('../utils/fees');

const ORDER_TRANSITIONS = {
  Pending: ['Processing', 'Cancelled'],
  Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: ['Completed']
};

// Ai được đưa đơn tới trạng thái nào (system = webhook GHN đã xác thực / job tự hoàn tất)
const ROLES_FOR_TARGET = {
  Processing: ['seller', 'admin'],
  Shipped: ['seller', 'admin', 'system'],
  Delivered: ['buyer', 'admin', 'system'],
  Completed: ['buyer', 'admin', 'system']
};

// Trạng thái được phép hủy theo vai trò
const CANCELLABLE_FROM = {
  buyer: ['Pending', 'Processing'],
  seller: ['Pending', 'Processing'],
  admin: ['Pending', 'Processing', 'Shipped'],
  system: ['Pending', 'Processing', 'Shipped']
};

/** Số ngày sau Delivered thì tự chuyển Completed (chỉ ghi tài liệu, chưa có job chạy). */
const AUTO_COMPLETE_DAYS = Number(process.env.AUTO_COMPLETE_DAYS) || 7;

const STATUS_LABEL = {
  Pending: 'Chờ xác nhận',
  Processing: 'Đang chuẩn bị hàng',
  Shipped: 'Đang giao hàng',
  Delivered: 'Đã giao hàng',
  Completed: 'Hoàn thành',
  Cancelled: 'Đã hủy'
};

class OrderError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Mọi giá trị status (kể cả tiếng Việt cũ) có cùng trạng thái chuẩn. */
function statusesFor(canonical) {
  const raw = Object.keys(STATUS_TO_CANONICAL).filter((k) => STATUS_TO_CANONICAL[k] === canonical);
  return raw.includes(canonical) ? raw : [canonical, ...raw];
}

function shortId(order) {
  return String(order._id).slice(-6).toUpperCase();
}

function sameId(a, b) {
  return a != null && b != null && String(a._id || a) === String(b._id || b);
}

function assertActor(order, actor) {
  const role = actor && actor.role;
  if (!['buyer', 'seller', 'admin', 'system'].includes(role)) {
    throw new OrderError(403, 'Không xác định được người thao tác', 'FORBIDDEN');
  }
  if (role === 'buyer' && !sameId(orderBuyerId(order), actor.userId)) {
    throw new OrderError(403, 'Bạn không phải là người mua của đơn hàng này', 'FORBIDDEN');
  }
  if (role === 'seller' && !sameId(orderSellerId(order), actor.userId)) {
    throw new OrderError(403, 'Đơn này không thuộc Shop bạn', 'FORBIDDEN');
  }
}

async function notify(userId, title, message, link) {
  if (!userId) return;
  try {
    await notificationService.sendNotification(userId, title, message, 'ORDER', link);
  } catch (e) {
    console.warn('[orderService] notify error:', e.message);
  }
}

async function loadOrder(orderOrId) {
  const id = orderOrId && orderOrId._id ? orderOrId._id : orderOrId;
  const order = await Order.findById(id);
  if (!order) throw new OrderError(404, 'Không tìm thấy đơn hàng', 'NOT_FOUND');
  return order;
}

/** Trừ pendingBalance người bán, không để âm. */
async function decreasePendingBalance(sellerId, amount) {
  if (!sellerId || !(amount > 0)) return;
  const res = await User.findOneAndUpdate(
    { _id: sellerId, pendingBalance: { $gte: amount } },
    { $inc: { pendingBalance: -amount } },
    { new: true }
  );
  if (!res) {
    await User.updateOne({ _id: sellerId, pendingBalance: { $lt: amount } }, { $set: { pendingBalance: 0 } });
  }
}

/** Cổng escrow -> refunded rồi hoàn tiền người mua đúng 1 lần. Trả về số tiền đã hoàn (0 nếu không). */
async function refundEscrow(order, { reason } = {}) {
  const gated = await Order.findOneAndUpdate(
    { _id: order._id, paymentStatus: 'escrow' },
    { $set: { paymentStatus: 'refunded', refundedAt: new Date() } },
    { new: true }
  );
  if (!gated) return { amount: 0, order: null };

  const amount = Math.round(Number(gated.totalPrice) || 0);
  const buyerId = orderBuyerId(gated);
  await User.updateOne({ _id: buyerId }, { $inc: { walletBalance: amount } });
  await decreasePendingBalance(orderSellerId(gated), orderSellerReceive(gated));
  try {
    await Transaction.create({
      user: buyerId,
      type: 'Hoàn tiền',
      amount,
      status: 'Thành công',
      description: `Hoàn tiền đơn hàng #${shortId(gated)}${reason ? `: ${String(reason).slice(0, 200)}` : ''}`
    });
  } catch (e) {
    console.warn('[orderService] ghi Transaction hoàn tiền lỗi:', e.message);
  }
  return { amount, order: gated };
}

/** Trả kho chỉ khi đơn đã trừ kho (cổng stockDeducted true -> false). */
async function restoreStock(order) {
  const gated = await Order.findOneAndUpdate(
    { _id: order._id, stockDeducted: true },
    { $set: { stockDeducted: false } },
    { new: true }
  );
  if (!gated) return false;
  const { releaseStock } = require('../controllers/checkoutController');
  const lines = (gated.orderItems || [])
    .filter((it) => it.productId)
    .map((it) => ({ productId: String(it.productId), quantity: Math.max(1, Number(it.quantity) || 1) }));
  await releaseStock(lines);
  return true;
}

async function cancelShipment(order) {
  const code = (order.shipment && order.shipment.trackingCode) || order.trackingCode || order.shippingCode;
  if (!code) return;
  try {
    const shipping = require('./shipping');
    if (typeof shipping.cancelShipmentForOrder === 'function') await shipping.cancelShipmentForOrder(order);
  } catch (e) {
    console.warn(`[orderService] hủy vận đơn ${code} lỗi (bỏ qua):`, e.message);
  }
}

/**
 * Hủy đơn: cổng nguyên tử trạng thái -> Cancelled, rồi hoàn tiền escrow (1 lần),
 * trả kho nếu đã trừ, hủy vận đơn (best-effort), báo người mua và người bán.
 * @param by { role, userId }
 */
async function cancelOrder(orderId, { by, reason = '', skipShipmentCancel = false } = {}) {
  const order = await loadOrder(orderId);
  assertActor(order, by);

  const allowedFrom = CANCELLABLE_FROM[by.role] || [];
  const fromStatuses = allowedFrom.flatMap(statusesFor);
  const cleanReason = String(reason || '').slice(0, 500);

  const cancelled = await Order.findOneAndUpdate(
    { _id: order._id, status: { $in: fromStatuses } },
    { $set: { status: 'Cancelled', cancelledAt: new Date(), cancelReason: cleanReason, cancelledBy: by.role } },
    { new: true }
  );
  if (!cancelled) {
    const current = canonicalStatus((await Order.findById(order._id) || order).status);
    if (current === 'Cancelled') throw new OrderError(409, 'Đơn này đã bị hủy từ trước rồi!', 'ALREADY_CANCELLED');
    throw new OrderError(409, `Đơn hàng đang ở trạng thái "${STATUS_LABEL[current] || current}", không thể hủy!`, 'NOT_CANCELLABLE');
  }

  const refund = await refundEscrow(cancelled, { reason: cleanReason });
  const restocked = await restoreStock(cancelled);
  if (!skipShipmentCancel) await cancelShipment(cancelled);

  const msg = `Đơn #${shortId(cancelled)} đã bị hủy${cleanReason ? `: ${cleanReason}` : ''}.${refund.amount ? ` Đã hoàn ${refund.amount.toLocaleString('vi-VN')}đ vào ví HaiPay.` : ''}`;
  if (by.role !== 'buyer') await notify(orderBuyerId(cancelled), 'Đơn hàng đã bị hủy', msg, '/profile?tab=orders_buy');
  if (by.role !== 'seller') await notify(orderSellerId(cancelled), 'Đơn hàng đã bị hủy', msg, '/seller-channel/orders');

  const latest = (await Order.findById(cancelled._id)) || cancelled;
  return { order: latest, refunded: refund.amount, restocked };
}

module.exports = {
  ORDER_TRANSITIONS,
  ROLES_FOR_TARGET,
  CANCELLABLE_FROM,
  AUTO_COMPLETE_DAYS,
  OrderError,
  statusesFor,
  cancelOrder,
  refundEscrow,
  decreasePendingBalance
};
