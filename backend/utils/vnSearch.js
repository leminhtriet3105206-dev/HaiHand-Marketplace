// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Tìm kiếm tiếng Việt không phân biệt dấu: "dien thoai" khớp "Điện thoại".
// ============================================================================
/**
 * Không cần thêm trường mới hay chạy migration: từ khóa được đổi thành regex mà mỗi
 * nguyên âm / chữ d khớp mọi dạng có dấu của nó (cả chữ hoa), ví dụ "a" -> [aàáảãạăằắ...].
 * Gõ có dấu cũng được: "điện" vẫn khớp "Điện", và cả "dien".
 */
const { escapeRegex } = require('../middleware/validate');

const VARIANTS = {
  a: 'aàáảãạăằắẳẵặâầấẩẫậ',
  e: 'eèéẻẽẹêềếểễệ',
  i: 'iìíỉĩị',
  o: 'oòóỏõọôồốổỗộơờớởỡợ',
  u: 'uùúủũụưừứửữự',
  y: 'yỳýỷỹỵ',
  d: 'dđ'
};

// ký tự có dấu -> chữ gốc (thường)
const BASE_OF = {};
for (const [base, chars] of Object.entries(VARIANTS)) {
  for (const ch of chars) {
    BASE_OF[ch] = base;
    BASE_OF[ch.toLocaleUpperCase('vi')] = base;
  }
}

/** Bỏ dấu + chữ thường, giữ nguyên độ dài chuỗi (mỗi ký tự -> đúng 1 ký tự). */
function foldVN(str) {
  return Array.from(String(str || ''), (ch) => {
    const lower = ch.toLocaleLowerCase('vi');
    return BASE_OF[lower] || lower;
  }).join('');
}

const CLASS_OF = {};
for (const [base, chars] of Object.entries(VARIANTS)) {
  CLASS_OF[base] = `[${chars}${chars.toLocaleUpperCase('vi')}]`;
}

/**
 * Nguồn regex (dùng với $options: 'i') khớp từ khóa không phân biệt dấu.
 * Ký tự đặc biệt của regex được escape; nhiều khoảng trắng liền nhau khớp \s+.
 */
function vnRegexSource(query) {
  const text = String(query || '').trim();
  let out = '';
  for (const ch of Array.from(text)) {
    if (/\s/.test(ch)) {
      if (!out.endsWith('\\s+')) out += '\\s+';
      continue;
    }
    const base = BASE_OF[ch.toLocaleLowerCase('vi')] || ch.toLocaleLowerCase('vi');
    out += CLASS_OF[base] || escapeRegex(ch);
  }
  return out;
}

module.exports = { foldVN, vnRegexSource, VARIANTS };
