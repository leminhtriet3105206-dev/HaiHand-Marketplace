// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Trạng thái kiểm duyệt sản phẩm sau khi người bán sửa/ẩn/hiện.
// ============================================================================
/**
 * B8: trạng thái sản phẩm sau khi người bán sửa / ẩn / hiện.
 *
 * - Người bán KHÔNG đổi status trực tiếp.
 * - Sửa nội dung (tên, danh mục, mô tả, tình trạng, thông số, ảnh, tên biến thể) sản phẩm đã duyệt
 *   khi tắt tự duyệt -> 'pending'. Chỉ đổi giá / tồn kho / SKU / khu vực thì không.
 * - Hết hàng (0) chỉ áp cho sản phẩm đang bán; nhập thêm hàng -> trở lại 'active'.
 * - Ẩn / hiện riêng (sellerHidden) chỉ cho sản phẩm đã duyệt và chưa bị admin ẩn (adminHidden).
 */
const { productStatusOf } = require('./b2c');

// Các trường nội dung cần Admin duyệt lại khi đổi (lúc tắt tự duyệt).
// Giá, tồn kho, SKU, khu vực, giá/tồn kho của biến thể KHÔNG nằm ở đây: đổi chúng không đưa sản phẩm về chờ duyệt.
const CONTENT_FIELDS = ['name', 'title', 'category', 'description', 'condition', 'details', 'variants', 'images'];
const SELLING = ['active', 'out_of_stock'];

const text = (v) => String(v ?? '').trim();

function parseMaybeJson(v) {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch (e) { return v; }
}

function detailsKey(v) {
  let obj = parseMaybeJson(v);
  if (obj instanceof Map) obj = Object.fromEntries(obj);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return '';
  return JSON.stringify(Object.keys(obj)
    .filter((k) => text(obj[k]) !== '')
    .sort()
    .map((k) => [k, text(obj[k])]));
}

// Chỉ so tên phân loại (và options cũ); giá / tồn kho / SKU của biến thể không cần duyệt lại.
function variantsKey(v) {
  const list = parseMaybeJson(v);
  if (!Array.isArray(list)) return '';
  return JSON.stringify(list
    .map((x) => (x && typeof x === 'object'
      ? [text(x.name).toLowerCase(), (Array.isArray(x.options) ? x.options : []).map(text)]
      : [text(x).toLowerCase(), []]))
    .filter(([name]) => name)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
}

function imagesKey(v) {
  const list = parseMaybeJson(v);
  return JSON.stringify(Array.isArray(list) ? list.map(text) : []);
}

function fieldChanged(key, next, product) {
  if (key === 'details') return detailsKey(next) !== detailsKey(product.details);
  if (key === 'variants') return variantsKey(next) !== variantsKey(product.variants);
  if (key === 'images') return imagesKey(next) !== imagesKey(product.images);
  return text(next) !== text(product[key]);
}

/**
 * Có sửa trường nội dung quan trọng không.
 * Có `product` (bản hiện tại trong DB): chỉ tính là sửa khi giá trị thật sự khác,
 * vì form người bán luôn gửi lại mọi trường kể cả khi chỉ nhập thêm hàng.
 * Không có `product`: giữ cách cũ (có gửi trường nội dung là tính).
 */
function contentChanged(body = {}, files, product) {
  if (files && files.length) return true;
  const sent = CONTENT_FIELDS.filter((k) => body[k] !== undefined);
  if (!product) return sent.length > 0;
  return sent.some((k) => fieldChanged(k, body[k], product));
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
