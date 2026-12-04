// ============================================================================
// Cụm chức năng: Hạ tầng dùng chung
// Hằng số và hàm dùng chung: trạng thái sản phẩm, chủ sở hữu, ẩn trường nhạy cảm của user, ký JWT.
// ============================================================================
const jwt = require('jsonwebtoken');

const { getJwtSecret } = require('./config');

const JWT_SECRET = getJwtSecret();

const CATALOG_VISIBLE = ['active', 'APPROVED'];

// B2: trạng thái sản phẩm chuẩn (chữ thường); giá trị cũ vẫn được chấp nhận khi đọc
const PRODUCT_STATUSES = ['active', 'inactive', 'pending', 'out_of_stock', 'sold', 'deleted'];
const PENDING_PRODUCT_STATUSES = ['pending', 'PENDING', 'Pending', 'Chờ duyệt'];
const DELETED_PRODUCT_STATUSES = ['deleted', 'DELETED'];
const LEGACY_PRODUCT_STATUS = { PENDING: 'pending', Pending: 'pending', 'Chờ duyệt': 'pending', APPROVED: 'active', SOLD: 'sold', DELETED: 'deleted' };

function productStatusOf(product) {
  const s = product && product.status;
  return LEGACY_PRODUCT_STATUS[s] || s || 'active';
}

function isDeletedProductStatus(status) {
  return DELETED_PRODUCT_STATUSES.includes(status);
}

function isPendingProductStatus(status) {
  return PENDING_PRODUCT_STATUSES.includes(status);
}

const STATUS_TO_CANONICAL = {
  'Chờ xác nhận': 'Pending',
  'Chờ thanh toán VNPay': 'Pending',
  'Đã thanh toán (Admin giữ tiền)': 'Pending',
  'Người bán đã chuẩn bị hàng': 'Processing',
  'Đang giao hàng': 'Shipped',
  'Đang giao': 'Shipped',
  'Hoàn thành': 'Completed',
  'Đã thanh toán cho người bán': 'Completed',
  'Đã hủy': 'Cancelled',
  'Đã hủy (Chờ hoàn tiền)': 'Cancelled',
  Pending: 'Pending',
  Processing: 'Processing',
  Shipped: 'Shipped',
  Delivered: 'Delivered',
  Completed: 'Completed',
  Cancelled: 'Cancelled'
};

function canonicalStatus(status) {
  return STATUS_TO_CANONICAL[status] || status || 'Pending';
}

function productOwnerId(product) {
  if (!product) return '';
  const id = product.sellerId || product.author;
  if (!id) return '';
  const raw = id._id ? id._id : id;
  return raw ? raw.toString() : '';
}

function orderBuyerId(order) {
  if (!order) return null;
  const b = order.buyerId || order.buyer;
  if (!b) return null;
  return b._id ? b._id : b;
}

function orderSellerId(order) {
  if (!order) return null;
  const s = order.sellerId || order.seller;
  if (!s) return null;
  return s._id ? s._id : s;
}

function isEscrow(order) {
  return order.paymentStatus === 'escrow' || order.status === 'Đã thanh toán (Admin giữ tiền)';
}

// A6: field không bao giờ được trả ra ngoài, kể cả cho chính chủ
const SECRET_USER_FIELDS = ['password', 'walletPin', 'firebaseUid', 'tokenVersion', 'otp', 'otpHash', 'otpCode', 'otpExpires', 'otpExpiry', 'otpAttempts', 'resetPasswordToken', 'resetPasswordExpires'];
// Field nặng / có API riêng, không cần trong hồ sơ trả về
const BULKY_USER_FIELDS = ['cart', 'addresses', 'favorites'];

function toPlain(user) {
  return typeof user.toObject === 'function' ? user.toObject() : { ...user };
}

/**
 * Hồ sơ cho CHÍNH CHỦ (hoặc Admin). Vẫn giữ cccd/taxId/bankInfo vì form hồ sơ của chính chủ
 * cần hiển thị lại (nếu bỏ, lưu form sẽ ghi đè thành rỗng). Không bao giờ trả password/PIN/OTP.
 */
function sanitizeUser(user) {
  if (!user) return null;
  const o = toPlain(user);
  const hasWalletPin = typeof o.walletPin === 'string' ? Boolean(o.walletPin) : undefined;
  for (const f of SECRET_USER_FIELDS) delete o[f];
  for (const f of BULKY_USER_FIELDS) delete o[f];
  for (const k of Object.keys(o)) if (/^otp/i.test(k)) delete o[k];
  if (hasWalletPin !== undefined) o.hasWalletPin = hasWalletPin;
  return o;
}

/** Hồ sơ CÔNG KHAI: chỉ thông tin người khác được phép xem. */
function publicUser(user) {
  if (!user) return null;
  const o = toPlain(user);
  const shop = o.shopInfo || {};
  return {
    _id: o._id,
    name: o.name,
    avatar: o.avatar || '',
    avatarFrame: o.avatarFrame,
    profileTitle: o.profileTitle,
    bio: o.bio || '',
    isSeller: Boolean(o.isSeller),
    sellerStatus: o.isSeller ? o.sellerStatus : undefined,
    shopInfo: o.isSeller ? {
      shopName: shop.shopName || '',
      description: shop.description || '',
      avatar: shop.avatar || '',
      banner: shop.banner || '',
      // Chỉ hiện Tỉnh/Thành nơi Shop gửi hàng, không lộ địa chỉ chi tiết / địa chỉ lấy hàng
      province: (shop.pickupAddress && shop.pickupAddress.provinceName) || ''
    } : undefined,
    rating: o.rating,
    lastActive: o.lastActive,
    createdAt: o.createdAt
  };
}

function signUserToken(user) {
  return jwt.sign(
    {
      id: user._id,
      role: user.role,
      isSeller: !!user.isSeller,
      sellerStatus: user.sellerStatus || 'none',
      tv: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function displayProductName(product) {
  if (!product) return 'Sản phẩm';
  return product.name || product.title || 'Sản phẩm';
}

module.exports = {
  JWT_SECRET,
  CATALOG_VISIBLE,
  STATUS_TO_CANONICAL,
  PRODUCT_STATUSES,
  PENDING_PRODUCT_STATUSES,
  DELETED_PRODUCT_STATUSES,
  productStatusOf,
  isDeletedProductStatus,
  isPendingProductStatus,
  canonicalStatus,
  productOwnerId,
  orderBuyerId,
  orderSellerId,
  isEscrow,
  sanitizeUser,
  publicUser,
  signUserToken,
  displayProductName
};
