// ============================================================================
// Cụm chức năng: Hạ tầng dùng chung
// Ô tìm kiếm trên header: gợi ý từ khóa, sản phẩm và Shop ngay khi gõ.
// ============================================================================
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { resolveImageUrl } from '../shop/ShopSearchResults';
import { foldVN } from '../../utils/vnSearch';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:4000';
const DEBOUNCE_MS = 250;
const EMPTY = { keywords: [], products: [], shops: [] };
const PLACEHOLDER_IMG = 'https://upload.wikimedia.org/wikipedia/commons/7/7c/Profile_avatar_placeholder_large.png';

/** Tô đậm phần khớp với từ khóa (không phân biệt hoa thường và dấu: "dien" tô "Điện"). */
function Highlight({ text, query }) {
  const value = String(text || '');
  const q = String(query || '').trim().replace(/\s+/g, ' ');
  const idx = q ? foldVN(value).indexOf(foldVN(q)) : -1;
  if (idx < 0) return <>{value}</>;
  return (
    <>
      {value.slice(0, idx)}
      <strong className="font-bold text-[#1C1917]">{value.slice(idx, idx + q.length)}</strong>
      {value.slice(idx + q.length)}
    </>
  );
}

export default function SearchBox({ keyword, setKeyword, onSubmit }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(EMPTY);
  const [active, setActive] = useState(-1);
  const boxRef = useRef(null);
  const abortRef = useRef(null);
  const query = String(keyword || '').trim();

  // Gọi API sau khi ngừng gõ DEBOUNCE_MS; hủy yêu cầu cũ để kết quả không nhảy lung tung
  useEffect(() => {
    if (!query) {
      setData(EMPTY);
      setLoading(false);
      return undefined;
    }
    const timer = setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      try {
        const res = await axios.get(`${API_URL}/api/search/suggest`, { params: { q: query }, signal: controller.signal });
        setData({ ...EMPTY, ...(res.data || {}) });
        setActive(-1);
      } catch (err) {
        if (!axios.isCancel(err) && err?.name !== 'CanceledError') setData(EMPTY);
      } finally {
        if (abortRef.current === controller) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // Bấm ra ngoài thì đóng
  useEffect(() => {
    const onDocClick = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => () => abortRef.current && abortRef.current.abort(), []);

  // Danh sách phẳng để đi bằng phím mũi tên
  const items = [
    ...data.keywords.map((k) => ({ type: 'keyword', key: `k-${k}`, value: k })),
    ...data.products.map((p) => ({ type: 'product', key: `p-${p._id}`, value: p })),
    ...data.shops.map((s) => ({ type: 'shop', key: `s-${s._id}`, value: s }))
  ];

  const submitKeyword = (kw) => {
    const value = String(kw || '').trim();
    setKeyword(value);
    setOpen(false);
    onSubmit(value);
  };

  const choose = (item) => {
    if (!item) return;
    if (item.type === 'keyword') return submitKeyword(item.value);
    setOpen(false);
    if (item.type === 'product') navigate(`/post/${item.value._id}`);
    if (item.type === 'shop') navigate(`/shop/${item.value._id}`);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { setOpen(false); return; }
    if (!open || items.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % items.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i <= 0 ? items.length - 1 : i - 1)); }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (open && active >= 0 && items[active]) choose(items[active]);
    else submitKeyword(keyword);
  };

  const showDropdown = open && query.length > 0;
  let index = -1;
  const rowClass = (i) => `w-full flex items-center gap-3 px-4 py-2 text-left text-sm ${i === active ? 'bg-[#FEF9C3]' : 'hover:bg-stone-50'}`;

  return (
    <div className="relative" ref={boxRef}>
      <form className="relative" onSubmit={handleSubmit} role="search">
        <input
          type="text"
          value={keyword}
          onChange={(e) => { setKeyword(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Tìm kiếm đồ cũ, điện tử, thời trang..."
          className="w-full h-10 pl-4 pr-12 rounded-lg bg-white border border-transparent focus:border-[#EAB308] focus:outline-none text-sm"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls="search-suggest-list"
          aria-autocomplete="list"
          autoComplete="off"
        />
        <button type="submit" aria-label="Tìm kiếm" className="absolute right-1 top-1 bottom-1 w-10 flex items-center justify-center bg-[#1C1917] text-white rounded-md hover:bg-stone-800 transition-colors">
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </button>
      </form>

      {showDropdown && (
        <div id="search-suggest-list" role="listbox" className="absolute left-0 right-0 top-full mt-1 bg-white rounded-lg shadow-lg border border-stone-200 overflow-hidden z-50 max-h-[70vh] overflow-y-auto">
          {items.length === 0 ? (
            <div className="px-4 py-3 text-sm text-stone-500">
              {loading ? 'Đang tìm...' : <>Không có gợi ý. Nhấn Enter để tìm "<strong>{query}</strong>".</>}
            </div>
          ) : (
            <>
              {data.keywords.length > 0 && (
                <div className="py-1">
                  {data.keywords.map((k) => {
                    index += 1; const i = index;
                    return (
                      <button type="button" key={`k-${k}`} role="option" aria-selected={i === active} className={rowClass(i)} onMouseEnter={() => setActive(i)} onClick={() => choose(items[i])}>
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-stone-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                        <span className="truncate text-stone-600"><Highlight text={k} query={query} /></span>
                      </button>
                    );
                  })}
                </div>
              )}

              {data.products.length > 0 && (
                <div className="py-1 border-t border-stone-100">
                  <div className="px-4 pt-1 pb-1 text-[11px] font-bold uppercase tracking-wide text-stone-400">Sản phẩm</div>
                  {data.products.map((p) => {
                    index += 1; const i = index;
                    return (
                      <button type="button" key={`p-${p._id}`} role="option" aria-selected={i === active} className={rowClass(i)} onMouseEnter={() => setActive(i)} onClick={() => choose(items[i])}>
                        <img src={resolveImageUrl(p.image) || PLACEHOLDER_IMG} alt="" className="w-10 h-10 rounded object-cover border border-stone-100 shrink-0" onError={(e) => { e.target.src = PLACEHOLDER_IMG; }} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[#1C1917]"><Highlight text={p.title} query={query} /></span>
                          <span className="block text-xs font-bold text-[#EA580C]">{Number(p.price || 0).toLocaleString('vi-VN')} đ</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {data.shops.length > 0 && (
                <div className="py-1 border-t border-stone-100">
                  <div className="px-4 pt-1 pb-1 text-[11px] font-bold uppercase tracking-wide text-stone-400">Shop</div>
                  {data.shops.map((s) => {
                    index += 1; const i = index;
                    const name = s.shopInfo?.shopName || s.name;
                    return (
                      <button type="button" key={`s-${s._id}`} role="option" aria-selected={i === active} className={rowClass(i)} onMouseEnter={() => setActive(i)} onClick={() => choose(items[i])}>
                        <img src={resolveImageUrl(s.shopInfo?.avatar || s.avatar) || PLACEHOLDER_IMG} alt="" className="w-10 h-10 rounded-full object-cover border border-stone-100 shrink-0" onError={(e) => { e.target.src = PLACEHOLDER_IMG; }} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[#1C1917]"><Highlight text={name} query={query} /></span>
                          <span className="block text-xs text-stone-500">{s.productCount || 0} sản phẩm đang bán</span>
                        </span>
                        <span className="text-xs font-bold text-[#EA580C] shrink-0">Xem Shop</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <button type="button" className="w-full px-4 py-2.5 text-left text-sm font-semibold text-[#EA580C] border-t border-stone-100 hover:bg-stone-50" onClick={() => submitKeyword(keyword)}>
                Xem tất cả kết quả cho "{query}"
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
