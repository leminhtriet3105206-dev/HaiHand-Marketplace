// ============================================================================
// Cụm chức năng: Kênh người bán
// Duyệt seller cho tài khoản cũ (C2C) đang sở hữu sản phẩm nhưng chưa có quyền seller.
// Nếu không duyệt, sản phẩm vẫn bán được nhưng chủ shop bị chặn khỏi Kênh Người Bán
// (isSeller middleware trả 403) nên không thấy đơn người mua đã đặt / thanh toán.
// ============================================================================
const User = require('../models/User');
const { Post } = require('../models/Product');
const { DELETED_PRODUCT_STATUSES } = require('./b2c');

const MISSING_SELLER_STATUS = { $or: [{ sellerStatus: { $exists: false } }, { sellerStatus: null }] };

function isApprovedSeller(user) {
  return Boolean(user && user.isSeller === true && user.sellerStatus === 'approved');
}

/** Id (chuỗi) của mọi người dùng đang sở hữu ít nhất 1 sản phẩm chưa bị xóa. */
async function productOwnerIds() {
  const notDeleted = { status: { $nin: DELETED_PRODUCT_STATUSES } };
  const [sellerIds, authorIds] = await Promise.all([
    Post.distinct('sellerId', notDeleted),
    Post.distinct('author', notDeleted)
  ]);
  return [...new Set([...sellerIds, ...authorIds].filter(Boolean).map(String))];
}

/** Đặt đúng các trường mà luồng Admin duyệt seller (/api/admin/approve-seller) đặt. */
function applyApproval(user, now = new Date()) {
  user.isSeller = true;
  user.sellerStatus = 'approved';
  user.sellerApprovedAt = user.sellerApprovedAt || now;
  user.sellerRejectionReason = '';
  const shop = (user.shopInfo && typeof user.shopInfo.toObject === 'function') ? user.shopInfo.toObject() : (user.shopInfo || {});
  if (!shop.shopName) {
    user.shopInfo = {
      ...shop,
      shopName: user.name,
      avatar: shop.avatar || user.avatar || '',
      phone: shop.phone || user.phone || '',
      address: shop.address || user.address || ''
    };
  }
}

/**
 * Duyệt seller cho chủ sản phẩm khớp `filter` (mặc định: chưa có sellerStatus).
 * Tài khoản bị Admin từ chối ('rejected') hoặc đang chờ ('pending') không bao giờ bị đụng tới.
 * Trả về danh sách { _id, name } đã (hoặc sẽ, khi dryRun) được duyệt.
 */
async function approveProductOwners({ filter = MISSING_SELLER_STATUS, userIds = null, dryRun = false } = {}) {
  let ids = await productOwnerIds();
  if (Array.isArray(userIds)) {
    const wanted = new Set(userIds.map(String));
    ids = ids.filter((id) => wanted.has(id));
  }
  if (!ids.length) return [];

  const users = await User.find({
    $and: [
      { _id: { $in: ids } },
      filter,
      { sellerStatus: { $nin: ['rejected', 'pending', 'approved'] } }
    ]
  });

  const approved = [];
  for (const user of users) {
    if (isApprovedSeller(user)) continue;
    approved.push({ _id: String(user._id), name: user.name });
    if (dryRun) continue;
    applyApproval(user);
    await user.save();
  }
  return approved;
}

module.exports = { isApprovedSeller, approveProductOwners, productOwnerIds, MISSING_SELLER_STATUS };
