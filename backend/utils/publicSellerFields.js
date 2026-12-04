// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Các trường người bán được phép hiện kèm sản phẩm trong API công khai.
// ============================================================================
/**
 * Dùng cho .populate('author sellerId', PUBLIC_SELLER_FIELDS) ở các API mà ai cũng gọi được.
 * Không có email, SĐT, mã số thuế, địa chỉ / địa chỉ lấy hàng, mẫu trả lời nhanh của Shop.
 */
const PUBLIC_SELLER_FIELDS = 'name avatar createdAt isSeller sellerStatus shopInfo.shopName shopInfo.avatar shopInfo.banner shopInfo.description';

module.exports = { PUBLIC_SELLER_FIELDS };
