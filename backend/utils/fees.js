// ============================================================================
// Cụm chức năng: Đặt hàng & đơn hàng
// Tính phí sàn, hoa hồng và tiền người bán nhận cho đơn hàng.
// ============================================================================
/**
 * B9 – Một nguồn duy nhất cho phí sàn.
 *
 * - Tỷ lệ phí đọc từ Settings.platformFeePercentage (mặc định 5%, giới hạn 0..50).
 * - Phí chỉ tính trên tiền hàng (itemsSubtotal), KHÔNG tính trên phí vận chuyển.
 * - Mỗi đơn lưu snapshot commissionRate / platformFee / sellerReceive lúc đặt hàng;
 *   mọi luồng giải ngân, hủy, dashboard đọc snapshot này.
 * - Đơn cũ chưa có snapshot: dùng đúng công thức cũ (95% totalPrice) để khớp với số
 *   đã cộng vào pendingBalance trước đây.
 */
const DEFAULT_FEE_PERCENT = 5;
const LEGACY_FEE_PERCENT = 5;

function toVnd(n) {
  return Math.round(Number(n) || 0);
}

function normalizeFeePercent(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 50) return DEFAULT_FEE_PERCENT;
  return n;
}

function feePercentFromSetting(setting) {
  return normalizeFeePercent(setting && setting.platformFeePercentage != null ? setting.platformFeePercentage : DEFAULT_FEE_PERCENT);
}

async function getPlatformFeePercent() {
  try {
    const Settings = require('../models/Settings');
    const q = Settings.findOne();
    const setting = q && typeof q.lean === 'function' ? await q.lean() : await q;
    return feePercentFromSetting(setting);
  } catch (e) {
    return DEFAULT_FEE_PERCENT;
  }
}

function computeOrderFees(itemsSubtotal, feePercent) {
  const subtotal = toVnd(itemsSubtotal);
  const rate = normalizeFeePercent(feePercent);
  const platformFee = toVnd(subtotal * rate / 100);
  return { commissionRate: rate, platformFee, sellerReceive: subtotal - platformFee };
}

function hasFeeSnapshot(order) {
  return Boolean(order) && Number.isFinite(Number(order.sellerReceive)) && order.sellerReceive !== null && order.sellerReceive !== undefined;
}

/** Số tiền người bán nhận cho đơn (đã trừ phí sàn). */
function orderSellerReceive(order) {
  if (!order) return 0;
  if (hasFeeSnapshot(order)) return toVnd(order.sellerReceive);
  return toVnd((Number(order.totalPrice) || 0) * (100 - LEGACY_FEE_PERCENT) / 100);
}

/** Phí sàn của đơn. */
function orderPlatformFee(order) {
  if (!order) return 0;
  if (hasFeeSnapshot(order) && order.platformFee != null) return toVnd(order.platformFee);
  return toVnd(order.totalPrice) - orderSellerReceive(order);
}

function orderCommissionRate(order) {
  return order && order.commissionRate != null ? Number(order.commissionRate) : LEGACY_FEE_PERCENT;
}

/** Biểu thức aggregate: phí sàn theo snapshot, đơn cũ thì totalPrice * feePercent%. */
function platformFeeExpr(feePercent) {
  return { $ifNull: ['$platformFee', { $multiply: [{ $ifNull: ['$totalPrice', 0] }, normalizeFeePercent(feePercent) / 100] }] };
}

module.exports = {
  DEFAULT_FEE_PERCENT,
  toVnd,
  normalizeFeePercent,
  feePercentFromSetting,
  getPlatformFeePercent,
  computeOrderFees,
  orderSellerReceive,
  orderPlatformFee,
  orderCommissionRate,
  platformFeeExpr
};
