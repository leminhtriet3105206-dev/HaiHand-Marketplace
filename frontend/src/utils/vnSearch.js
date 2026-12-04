// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Bỏ dấu tiếng Việt để so khớp không phân biệt dấu (giống backend/utils/vnSearch.js).
// ============================================================================
const VARIANTS = {
  a: 'aàáảãạăằắẳẵặâầấẩẫậ',
  e: 'eèéẻẽẹêềếểễệ',
  i: 'iìíỉĩị',
  o: 'oòóỏõọôồốổỗộơờớởỡợ',
  u: 'uùúủũụưừứửữự',
  y: 'yỳýỷỹỵ',
  d: 'dđ'
};

const BASE_OF = {};
Object.entries(VARIANTS).forEach(([base, chars]) => {
  chars.split('').forEach((ch) => {
    BASE_OF[ch] = base;
    BASE_OF[ch.toLocaleUpperCase('vi')] = base;
  });
});

/** Bỏ dấu + chữ thường; giữ nguyên độ dài (từng đơn vị UTF-16) để dùng lại vị trí trên chuỗi gốc. */
export function foldVN(str) {
  return String(str || '')
    .split('')
    .map((ch) => {
      const lower = ch.toLocaleLowerCase('vi');
      return BASE_OF[lower] || (lower.length === 1 ? lower : ch);
    })
    .join('');
}
