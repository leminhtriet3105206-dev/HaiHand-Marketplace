// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Tìm Shop và gợi ý khi gõ ở ô tìm kiếm (từ khóa, sản phẩm, Shop).
// ============================================================================
const User = require('../models/User');
const { Post } = require('../models/Product');
const { CATALOG_VISIBLE, publicUser } = require('../utils/b2c');
const { foldVN, vnRegexSource } = require('../utils/vnSearch');

// Sản phẩm hiện trên trang Shop / hồ sơ công khai: đã duyệt, đang bán hoặc tạm hết hàng, không bị ẩn
const PUBLIC_LISTING_FILTER = {
  status: { $in: ['active', 'APPROVED', 'out_of_stock'] },
  adminHidden: { $ne: true },
  sellerHidden: { $ne: true }
};

/** Chuẩn hóa từ khóa người dùng gõ: cắt khoảng trắng, tối đa 50 ký tự. Rỗng -> ''. */
function cleanQuery(raw) {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 50) : '';
}

/** Shop đã duyệt (không khóa/xóa/cấm) khớp tên Shop hoặc tên người bán; kèm số sản phẩm đang bán. */
async function findShops(q, limit = 6) {
  const query = cleanQuery(q);
  if (!query) return [];
  const pattern = vnRegexSource(query); // không phân biệt dấu
  const shops = await User.find({
    isSeller: true,
    sellerStatus: 'approved',
    isDeleted: { $ne: true },
    isBanned: { $ne: true },
    status: { $ne: 'locked' },
    $or: [
      { 'shopInfo.shopName': { $regex: pattern, $options: 'i' } },
      { name: { $regex: pattern, $options: 'i' } }
    ]
  }).select('name avatar isSeller sellerStatus shopInfo rating lastActive createdAt').limit(limit);

  const result = [];
  for (const shop of shops) {
    const productCount = await Post.countDocuments({
      $or: [{ author: shop._id }, { sellerId: shop._id }],
      ...PUBLIC_LISTING_FILTER
    });
    result.push({ ...publicUser(shop), productCount });
  }
  return result;
}

// So khớp/xếp hạng trên chuỗi đã bỏ dấu, để "dien" và "điện" được coi như nhau
const lower = (s) => foldVN(s);

/** Điểm khớp: tên bắt đầu bằng từ khóa > có một từ bắt đầu bằng từ khóa > chỉ chứa từ khóa. */
function matchScore(title, q) {
  const t = lower(title);
  if (t.startsWith(q)) return 3;
  if (t.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  return 1;
}

/** Cắt tên sản phẩm thành cụm từ khóa ngắn bắt đầu từ chỗ khớp (tối đa 5 từ). */
function keywordFromTitle(title, q) {
  const words = String(title || '').trim().split(/\s+/);
  const start = Math.max(0, words.findIndex((w) => lower(w).startsWith(q.split(' ')[0])));
  // Giữ nguyên dấu để hiện cho người dùng, chỉ đổi về chữ thường
  return words.slice(start, start + 5).join(' ').toLocaleLowerCase('vi').replace(/[,.;:!?()[\]"'|/-]+$/g, '');
}

/**
 * Gợi ý khi gõ: { keywords: string[], products: [...], shops: [...] }.
 * Sản phẩm chỉ lấy tin đang hiện trên sàn, trả ít trường cho nhẹ.
 */
async function suggest(rawQuery, { productLimit = 5, shopLimit = 3, keywordLimit = 5 } = {}) {
  const query = cleanQuery(rawQuery);
  if (!query) return { keywords: [], products: [], shops: [] };
  const q = lower(query).replace(/\s+/g, ' ');
  const pattern = vnRegexSource(query); // không phân biệt dấu

  const candidates = await Post.find({
    status: { $in: CATALOG_VISIBLE },
    adminHidden: { $ne: true },
    sellerHidden: { $ne: true },
    $or: [
      { title: { $regex: pattern, $options: 'i' } },
      { name: { $regex: pattern, $options: 'i' } }
    ]
  })
    .select('title name price images image location soldCount createdAt')
    .sort({ soldCount: -1, createdAt: -1 })
    .limit(30)
    .lean();

  const ranked = candidates
    .map((p) => ({ p, title: p.title || p.name || '', score: matchScore(p.title || p.name, q) }))
    .sort((a, b) => b.score - a.score || (b.p.soldCount || 0) - (a.p.soldCount || 0));

  const keywords = [];
  for (const { title } of ranked) {
    const kw = keywordFromTitle(title, q);
    if (kw && lower(kw) !== q && !keywords.some((k) => lower(k) === lower(kw))) keywords.push(kw);
    if (keywords.length >= keywordLimit) break;
  }

  const products = ranked.slice(0, productLimit).map(({ p, title }) => ({
    _id: p._id,
    title,
    price: p.price,
    image: (Array.isArray(p.images) && p.images[0]) || p.image || '',
    location: p.location || ''
  }));

  const shops = await findShops(query, shopLimit);
  return { keywords, products, shops };
}

module.exports = { PUBLIC_LISTING_FILTER, cleanQuery, findShops, suggest, matchScore, keywordFromTitle };
