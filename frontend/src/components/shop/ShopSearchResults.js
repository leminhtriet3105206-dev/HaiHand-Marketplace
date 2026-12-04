// ============================================================================
// Cụm chức năng: Người dùng, hồ sơ & theo dõi
// Khối "Shop phù hợp" hiện trên kết quả tìm kiếm: tìm Shop theo tên Shop / tên người bán.
// ============================================================================
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:4000';
const AVATAR_PLACEHOLDER = 'https://upload.wikimedia.org/wikipedia/commons/7/7c/Profile_avatar_placeholder_large.png';

export const resolveImageUrl = (path) => {
  if (!path) return '';
  return path.startsWith('http') ? path : `${API_URL}/${path.replace(/\\/g, '/')}`;
};

export default function ShopSearchResults({ keyword, limit = 6 }) {
  const [shops, setShops] = useState([]);
  const q = String(keyword || '').trim();

  useEffect(() => {
    if (!q) {
      setShops([]);
      return undefined;
    }
    let cancelled = false;
    axios.get(`${API_URL}/api/shops/search`, { params: { q, limit } })
      .then(({ data }) => { if (!cancelled) setShops(Array.isArray(data) ? data : []); })
      .catch(() => { if (!cancelled) setShops([]); });
    return () => { cancelled = true; };
  }, [q, limit]);

  if (!q || shops.length === 0) return null;

  return (
    <section className="mb-6" aria-label="Shop phù hợp">
      <h2 className="text-lg font-bold text-[#1C1917] mb-3">Shop liên quan đến "{q}"</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {shops.map((shop) => {
          const shopName = shop.shopInfo?.shopName || shop.name;
          const avatar = resolveImageUrl(shop.shopInfo?.avatar || shop.avatar) || AVATAR_PLACEHOLDER;
          return (
            <Link
              key={shop._id}
              to={`/shop/${shop._id}`}
              className="flex items-center gap-3 bg-white border border-stone-200 rounded-xl p-3 hover:shadow-md hover:border-[#FACC15] transition-all"
            >
              <img
                src={avatar}
                alt={shopName}
                className="w-12 h-12 rounded-full object-cover border border-stone-200 shrink-0"
                onError={(e) => { e.target.src = AVATAR_PLACEHOLDER; }}
              />
              <div className="min-w-0 flex-1">
                <div className="font-bold text-[#1C1917] truncate">{shopName}</div>
                <div className="text-xs text-stone-500 truncate">
                  {shop.productCount || 0} sản phẩm đang bán
                  {shop.shopInfo?.province ? ` • ${shop.shopInfo.province}` : ''}
                </div>
              </div>
              <span className="text-sm font-bold text-[#EA580C] shrink-0">Xem Shop</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
