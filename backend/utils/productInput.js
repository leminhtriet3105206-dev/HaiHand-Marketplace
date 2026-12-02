// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Kiểm tra giá và tồn kho khi tạo/sửa sản phẩm.
// ============================================================================
/**
 * B7: kiểm tra giá và tồn kho khi tạo/sửa sản phẩm.
 * Giá: số nguyên VND >= 1.000. Tồn kho: số nguyên >= 0.
 * Trả về { value } khi hợp lệ, { error } khi sai, {} khi không gửi.
 */
const MIN_PRICE = 1000;
const MAX_PRICE = 10000000000;
const MAX_STOCK = 100000;

function isBlank(raw) {
  return raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
}

function checkPrice(raw, { required = false } = {}) {
  if (isBlank(raw)) return required ? { error: 'Vui lòng nhập giá sản phẩm' } : {};
  const n = Number(typeof raw === 'string' ? raw.trim() : raw);
  if (!Number.isInteger(n) || n < MIN_PRICE || n > MAX_PRICE) {
    return { error: 'Giá phải là số nguyên từ 1.000đ trở lên' };
  }
  return { value: n };
}

function checkStock(raw, { required = false } = {}) {
  if (isBlank(raw)) return required ? { error: 'Vui lòng nhập số lượng tồn kho' } : {};
  const n = Number(typeof raw === 'string' ? raw.trim() : raw);
  if (!Number.isInteger(n) || n < 0 || n > MAX_STOCK) {
    return { error: 'Số lượng tồn kho phải là số nguyên không âm' };
  }
  return { value: n };
}

module.exports = { MIN_PRICE, checkPrice, checkStock };
