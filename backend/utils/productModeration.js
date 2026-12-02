// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Trạng thái kiểm duyệt sản phẩm sau khi người bán sửa/ẩn/hiện.
// ============================================================================
/**
 * B8: trạng thái sản phẩm sau khi người bán sửa / ẩn / hiện.
 *
 * - Người bán KHÔNG đổi status trực tiếp.
 * - Sửa nội dung (tên, giá, mô tả, ảnh, ...) sản phẩm đã duyệt khi tắt tự duyệt -> 'pending'.
 * - Hết hàng (0) chỉ áp cho sản phẩm đang bán; nhập thêm hàng -> trở lại 'active'.
 * - Ẩn / hiện riêng (sellerHidden) chỉ cho sản phẩm đã duyệt và chưa bị admin ẩn (adminHidden).
 */
const { productStatusOf } = require('./b2c');

const CONTENT_FIELDS = ['name', 'title', 'price', 'originalPrice', 'category', 'description', 'condition', 'location', 'details', 'variants', 'images'];
const SELLING = ['active', 'out_of_stock'];

function contentChanged(body = {}, files) {
  return CONTENT_FIELDS.some((k) => body[k] !== undefined) || Boolean(files && files.length);
}

async function isAutoApproveOn() {
  try {
    const Settings = require('../models/Settings');
    const s = await Settings.findOne();
    return Boolean(s && s.autoApprovePosts === true);
  } catch (e) {
    return false;
  }
}

/**
 * @returns { status, sellerHidden } cho sản phẩm sau khi sửa
 */
function statusAfterSellerEdit(product, { changedContent, stock, autoApprove }) {
  const current = productStatusOf(product);
  const qty = Number(stock != null ? stock : product.stockQuantity) || 0;
  if (['pending', 'deleted', 'sold'].includes(current)) return { status: current, sellerHidden: Boolean(product.sellerHidden) };

  if (changedContent && !autoApprove) return { status: 'pending', sellerHidden: false };
  if (product.adminHidden) return { status: 'inactive', sellerHidden: Boolean(product.sellerHidden) };
  if (current === 'inactive') return { status: 'inactive', sellerHidden: true };
  if (SELLING.includes(current)) return { status: qty > 0 ? 'active' : 'out_of_stock', sellerHidden: false };
  return { status: current, sellerHidden: Boolean(product.sellerHidden) };
}

/** Người bán ẩn / hiện sản phẩm đã duyệt. Trả về { status, sellerHidden } hoặc { error }. */
function sellerVisibility(product, visible) {
  const current = productStatusOf(product);
  if (product.adminHidden) return { error: 'Sản phẩm đang bị Admin ẩn, không thể tự mở bán lại' };
  if (['pending', 'deleted', 'sold'].includes(current)) return { error: 'Chỉ ẩn / hiện được sản phẩm đã được duyệt' };
  if (visible) {
    if (current !== 'inactive') return { status: current, sellerHidden: false };
    const qty = Number(product.stockQuantity) || 0;
    return { status: qty > 0 ? 'active' : 'out_of_stock', sellerHidden: false };
  }
  return { status: 'inactive', sellerHidden: true };
}

module.exports = { CONTENT_FIELDS, contentChanged, isAutoApproveOn, statusAfterSellerEdit, sellerVisibility };
