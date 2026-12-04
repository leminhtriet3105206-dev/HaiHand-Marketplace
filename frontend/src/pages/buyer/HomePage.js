// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// Trang chủ: banner, danh mục, sản phẩm, gợi ý.
// ============================================================================
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { AppHeader } from '../../components/layout/AppHeader';
import { AppFooter } from '../../components/layout/AppFooter';
import { ProductCard } from '../../components/product/ProductCard';
import { RecommendationSection } from '../../components/product/RecommendationSection';
import { mapPostToProductCard } from '../../utils/productMapper';
import { trackEvent, getLocalRecentlyViewed } from '../../analytics/legacyTracker';
import { track as trackAnalytics } from '../../analytics/tracker';
import { Button } from '../../components/common/Button';
import { useToast } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import axiosClient from '../../api/axiosClient';
import ShopSearchResults from '../../components/shop/ShopSearchResults';

// --- Skeleton Component ---
const ProductSkeleton = () => (
  <div className="bg-white rounded-xl overflow-hidden shadow-sm border border-stone-100 animate-pulse flex flex-col h-full">
    <div className="w-full aspect-square bg-stone-200"></div>
    <div className="p-3 space-y-3 flex-1 flex flex-col">
      <div className="h-4 bg-stone-200 rounded w-3/4"></div>
      <div className="h-4 bg-stone-200 rounded w-1/2"></div>
      <div className="mt-auto h-3 bg-stone-200 rounded w-1/3"></div>
    </div>
  </div>
);

const CategorySkeleton = () => (
  <div className="flex flex-col items-center justify-center p-3 bg-white rounded-xl border border-stone-100 shadow-sm animate-pulse h-28">
    <div className="w-12 h-12 mb-2 bg-stone-200 rounded-full"></div>
    <div className="h-3 bg-stone-200 rounded w-16"></div>
  </div>
);

const FALLBACK_CATEGORIES = [
  { name: 'Thú cưng & Đồ dùng', icon: '🐾', image: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=300&auto=format&fit=crop' },
  { name: 'Điện thoại & Phụ kiện', icon: '📱', image: 'https://images.unsplash.com/photo-1512054502232-10a0a035d672?w=300&auto=format&fit=crop' },
  { name: 'Điện tử & Công nghệ', icon: '💻', image: 'https://images.unsplash.com/photo-1498049794561-7780e7231661?w=300&auto=format&fit=crop' },
  { name: 'Xe cộ & Phụ tùng', icon: '🚲', image: 'https://images.unsplash.com/photo-1485965120184-e220f721d03e?w=300&auto=format&fit=crop' },
  { name: 'Thời trang & Phụ kiện', icon: '👕', image: 'https://images.unsplash.com/photo-1445205170230-053b83016050?w=300&auto=format&fit=crop' },
  { name: 'Đồ gia dụng & Nội thất', icon: '🛋️', image: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=300&auto=format&fit=crop' },
  { name: 'Đồ chơi, Mẹ & Bé', icon: '🧸', image: 'https://images.unsplash.com/photo-1558060370-d644479cb6f7?w=300&auto=format&fit=crop' },
  { name: 'Thể thao & Dã ngoại', icon: '⚽', image: 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=300&auto=format&fit=crop' }
];

function getCategoryIcon(catName = '') {
  const lower = catName.toLowerCase();
  if (lower.includes('thú cưng') || lower.includes('chó') || lower.includes('mèo') || lower.includes('rùa')) return '🐾';
  if (lower.includes('điện thoại')) return '📱';
  if (lower.includes('điện tử') || lower.includes('công nghệ') || lower.includes('laptop')) return '💻';
  if (lower.includes('xe')) return '🚲';
  if (lower.includes('thời trang') || lower.includes('quần') || lower.includes('áo')) return '👕';
  if (lower.includes('gia dụng') || lower.includes('nội thất')) return '🛋️';
  if (lower.includes('đồ chơi') || lower.includes('bé') || lower.includes('lababu')) return '🧸';
  if (lower.includes('thể thao')) return '⚽';
  return '📦';
}

// Kiểu sắp xếp lưới sản phẩm trang chủ. 'feed' = xếp hạng kiểu Shopee/TikTok (backend/services/homeFeedService.js)
const SORT_OPTIONS = [
  { value: 'feed', label: 'Dành cho bạn' },
  { value: 'newest', label: 'Mới nhất' },
  { value: 'price-asc', label: 'Giá thấp → cao' }
];
const PAGE_SIZE = 10;

function newFeedSeed() {
  return Math.random().toString(36).slice(2, 10);
}

export default function HomePage() {
  const toast = useToast();
  const navigate = useNavigate();
  const [posts, setPosts] = useState([]); 
  const [categories, setCategories] = useState([{name: 'Tất cả', icon: '🏠'}]);
  const [selectedCategory, setSelectedCategory] = useState('Tất cả'); 
  const [keyword, setKeyword] = useState(''); 
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [favoriteIds, setFavoriteIds] = useState([]);
  const [locationFilter, setLocationFilter] = useState('Tất cả khu vực');
  const [sortMode, setSortMode] = useState('feed');
  // Seed của feed: giữ nguyên khi "Xem thêm" để không trùng/nhảy thứ tự, đổi khi về trang chủ hoặc đổi bộ lọc
  const feedSeedRef = useRef(newFeedSeed());
  
  // Track most recently viewed item to recommend closely related products
  const [latestViewed, setLatestViewed] = useState(() => {
    const list = getLocalRecentlyViewed(1);
    return list.length > 0 ? list[0] : null;
  });

  useEffect(() => {
    const handleUpdate = () => {
      const list = getLocalRecentlyViewed(1);
      setLatestViewed(list.length > 0 ? list[0] : null);
    };
    window.addEventListener('haihand:recently_viewed_updated', handleUpdate);
    window.addEventListener('haihand:product_viewed', handleUpdate);
    return () => {
      window.removeEventListener('haihand:recently_viewed_updated', handleUpdate);
      window.removeEventListener('haihand:product_viewed', handleUpdate);
    };
  }, []);

  // --- New Loading States ---
  const [isLoadingPosts, setIsLoadingPosts] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isLoadingCategories, setIsLoadingCategories] = useState(true);

  const bannerImages = useMemo(() => [
    "https://lh3.googleusercontent.com/aida-public/AB6AXuA-zPGuXVJem8xfroANf5_FLYZr20mL9sBx_w-IJsUgjPb_SjT8R3gsryBj6lQNHlpsRIMMumvRQQ4JYh14ekpQq87raEcLM5M3DIYA1zykxGLscHnqnwf6RtyRG9E-51zYB-ZlqLjUnk5G4PDg34yxHfMrQ18wuS0ZeIHmiNasgJF0jzAPlFhB7SkgVnw968RJwQro7KFvZl36CB2tPbpUhwGQUS8V2FIDBOTQJU8zOhHaVO-6nt7c",
    "https://images.unsplash.com/photo-1581539250439-c96689b516cb?q=80&w=2072&auto=format&fit=crop",
    "https://images.unsplash.com/photo-1555529902-5261145633bf?q=80&w=2070&auto=format&fit=crop"
  ], []);
  const [currentBanner, setCurrentBanner] = useState(0);

  const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:4000'; 
  const { user } = useAuth();

  useEffect(() => {
    if (user?._id) {
        axiosClient.get(`/api/users/favorites/${user._id}`)
             .then(res => setFavoriteIds(res.data.map(post => post._id)))
             .catch(err => console.log(err));
    } else {
        setFavoriteIds([]);
    }
  }, [user?._id, API_URL]);

  const fetchPosts = useCallback(async (currentPage = 1, currentCategory = 'Tất cả', currentKeyword = '', loc = 'Tất cả khu vực', { trackSearch = false, sort = 'feed' } = {}) => {
    if (currentPage === 1) setIsLoadingPosts(true);
    else setIsLoadingMore(true);

    try {
      const params = {
        page: currentPage,
        limit: PAGE_SIZE
      };
      if (sort === 'feed') {
        if (currentPage === 1) feedSeedRef.current = newFeedSeed();
        params.sort = 'feed';
        params.seed = feedSeedRef.current;
        // Cá nhân hóa theo lịch sử xem của khách chưa đăng nhập (đã đăng nhập thì backend đọc từ token)
        const anonId = localStorage.getItem('haihand_anon_id');
        if (anonId && anonId !== 'undefined') params.anonymousId = anonId;
      } else if (sort === 'price-asc') {
        params.sort = 'price-asc';
      }
      if (currentCategory && currentCategory !== 'Tất cả' && currentCategory !== 'Kết quả tìm kiếm') {
        params.category = currentCategory;
      }
      if (currentKeyword && currentKeyword.trim()) {
        params.search = currentKeyword.trim();
      }
      if (loc && loc !== 'Tất cả khu vực' && loc !== 'Toàn quốc') {
        params.location = loc;
      }

      const { data } = await axiosClient.get('/api/posts', { params });

      if (currentPage === 1) setPosts(data);
      else setPosts(prev => [...prev, ...data]);

      // Product analytics: ghi lượt tìm sau khi có kết quả để admin thấy đúng từ khóa "không có kết quả"
      if (trackSearch && currentKeyword && currentKeyword.trim()) {
        trackAnalytics('search', { query: currentKeyword.trim(), resultCount: Array.isArray(data) ? data.length : 0 });
      }
      
      setHasMore(data.length === PAGE_SIZE);
    } catch (error) {
      toast.error('Lỗi kết nối', 'Không thể tải tin đăng. Vui lòng thử lại.');
      console.error("Lỗi kết nối Server:", error);
    } finally {
      setIsLoadingPosts(false);
      setIsLoadingMore(false);
    }
  }, [toast]);

  const fetchCategories = useCallback(async () => {
    setIsLoadingCategories(true);
    try {
      const { data } = await axios.get(`${API_URL}/api/categories`);
      if (Array.isArray(data) && data.length > 0) {
        const dynamicCats = data.map(c => {
          const fallbackMatch = FALLBACK_CATEGORIES.find(fc => fc.name === c.name);
          const isBrokenLegacyUrl = c.image && (c.image.includes('photo-1511707171634') || c.image.includes('photo-1517649763962'));
          return {
            name: c.name,
            image: (!c.image || isBrokenLegacyUrl) && fallbackMatch ? fallbackMatch.image : c.image,
            icon: c.icon || (fallbackMatch && fallbackMatch.icon) || getCategoryIcon(c.name)
          };
        });
        setCategories([{ name: 'Tất cả', icon: '🏠' }, ...dynamicCats]);
      } else {
        setCategories([{ name: 'Tất cả', icon: '🏠' }, ...FALLBACK_CATEGORIES]);
      }
    } catch (error) { 
      setCategories([{ name: 'Tất cả', icon: '🏠' }, ...FALLBACK_CATEGORIES]);
    } finally {
      setIsLoadingCategories(false);
    }
  }, [API_URL]);

  const handleCategoryClick = useCallback((category) => {
    if (selectedCategory === category) return;
    setSelectedCategory(category);
    setPage(1);
    fetchPosts(1, category, keyword, locationFilter, { sort: sortMode });
    if (category && category !== 'Tất cả') {
      trackEvent({ type: 'category_view', category, source: 'home' });
      trackAnalytics('filter_apply', { category });
    }
  }, [selectedCategory, keyword, locationFilter, sortMode, fetchPosts]);

  const handleLocationClick = useCallback((loc) => {
    if (locationFilter === loc) return;
    setLocationFilter(loc);
    setPage(1);
    fetchPosts(1, selectedCategory, keyword, loc, { sort: sortMode });
  }, [locationFilter, selectedCategory, keyword, sortMode, fetchPosts]);

  const handleSortClick = useCallback((mode) => {
    if (sortMode === mode) return;
    setSortMode(mode);
    setPage(1);
    fetchPosts(1, selectedCategory, keyword, locationFilter, { sort: mode });
  }, [sortMode, selectedCategory, keyword, locationFilter, fetchPosts]);

  const handleSearch = useCallback((searchKeyword) => {
    setKeyword(searchKeyword);
    setSelectedCategory('Kết quả tìm kiếm');
    setPage(1);
    fetchPosts(1, 'Kết quả tìm kiếm', searchKeyword, locationFilter, { trackSearch: true, sort: sortMode });
    if (searchKeyword && searchKeyword.trim()) {
      trackEvent({ type: 'search', query: searchKeyword.trim(), source: 'home' });
    }
  }, [locationFilter, sortMode, fetchPosts]);

  const handleLoadMore = useCallback(() => {
    const nextPage = page + 1;
    setPage(nextPage);
    fetchPosts(nextPage, selectedCategory, keyword, locationFilter, { sort: sortMode });
  }, [page, selectedCategory, keyword, locationFilter, sortMode, fetchPosts]);

  useEffect(() => {
    fetchPosts(1, 'Tất cả', '', 'Tất cả khu vực');
    fetchCategories();
    
    const timer = setInterval(() => {
      setCurrentBanner((prev) => (prev + 1) % bannerImages.length);
    }, 3500);
    
    return () => clearInterval(timer);
  }, [fetchPosts, fetchCategories, bannerImages.length]);

  const toggleFavorite = useCallback(async (e, postId) => {
      e.stopPropagation(); 
      e.preventDefault();
      if (!user) { toast.warning('Yêu cầu đăng nhập', 'Vui lòng đăng nhập để lưu tin yêu thích!'); navigate('/login'); return; }
      
      const isFav = favoriteIds.includes(postId);
      setFavoriteIds(prev => isFav ? prev.filter(id => id !== postId) : [...prev, postId]);
      
      try {
          await axiosClient.post(`/api/users/favorites`, { userId: user._id, postId: postId });
          trackAnalytics(isFav ? 'favorite_remove' : 'favorite_add', { productId: postId });
          toast.success(isFav ? 'Đã bỏ lưu tin' : 'Đã lưu tin thành công!');
      } catch (error) { 
          setFavoriteIds(prev => isFav ? [...prev, postId] : prev.filter(id => id !== postId));
          toast.error('Lỗi', 'Không thể thao tác lúc này');
      }
  }, [user, favoriteIds, API_URL, navigate, toast]);

  const locations = useMemo(() => ['Tất cả khu vực', 'Hà Nội', 'TP. Hồ Chí Minh', 'Đà Nẵng'], []);

  return (
    <div className="bg-[#FFFBEB] min-h-screen text-[#1C1917] font-sans">
      <AppHeader onSearch={handleSearch} onHome={() => {
        setKeyword('');
        setSelectedCategory('Tất cả');
        setLocationFilter('Tất cả khu vực');
        setSortMode('feed');
        setPage(1);
        fetchPosts(1, 'Tất cả', '', 'Tất cả khu vực', { sort: 'feed' });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }} />
      <main className="max-w-[1200px] mx-auto px-4 py-8 space-y-10">
        
        {/* Banner Section */}
        <section className="bg-white rounded-2xl shadow-sm overflow-hidden flex flex-col md:flex-row items-stretch border border-[#E7E5E4] min-h-[360px] transition-shadow duration-300 hover:shadow-md">
           <div className="flex-1 space-y-5 p-8 md:p-12 flex flex-col justify-center">
             <span className="inline-flex self-start items-center gap-1 text-sm bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full font-semibold border border-emerald-200">
               Mùa dọn nhà đón Tết
             </span>
             <h1 className="text-3xl md:text-4xl font-bold tracking-tight leading-snug">
               Dọn nhà đón Tết — Thanh lý đồ cũ giá tốt
             </h1>
             <p className="text-stone-500 max-w-md leading-relaxed text-lg">
               Giải phóng không gian sống, chuyển giao vật dụng thân yêu cho người cần với hơn 50.000+ người mua đang tìm kiếm mỗi ngày.
             </p>
             <div className="pt-2 flex flex-wrap gap-3 items-center">
               <Button variant="primary" className="transition-transform duration-300 hover:-translate-y-0.5" onClick={() => handleCategoryClick('Tất cả')}>Khám phá ngay</Button>
               <a 
                 href="/register-seller" 
                 target="_blank" 
                 rel="noopener noreferrer" 
                 className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg font-bold text-sm bg-stone-900 text-white hover:bg-stone-800 transition-transform duration-300 hover:-translate-y-0.5 shadow-sm text-decoration-none"
               >
                 <i className="fas fa-store text-amber-400"></i> Đăng ký bán hàng B2C
               </a>
             </div>
           </div>
           <div className="w-full md:w-[45%] lg:w-[50%] relative shrink-0 min-h-[250px] md:min-h-full group">
             <div className="absolute inset-0 w-full h-full bg-stone-100">
               {bannerImages.map((img, idx) => (
                 <img 
                   key={idx}
                   src={img} 
                   alt={`Banner ${idx + 1}`} 
                   loading="lazy"
                   className={`absolute top-0 left-0 w-full h-full object-cover transition-opacity duration-1000 ease-in-out ${currentBanner === idx ? 'opacity-100' : 'opacity-0'}`} 
                 />
               ))}
               {/* Indicators */}
               <div className="absolute bottom-4 left-0 right-0 flex justify-center gap-2 z-10">
                 {bannerImages.map((_, idx) => (
                   <button 
                     key={idx}
                     onClick={() => setCurrentBanner(idx)}
                     className={`h-2 rounded-full transition-all duration-300 ${currentBanner === idx ? 'bg-[#FACC15] w-8' : 'bg-white/70 w-2 hover:bg-white'}`}
                     aria-label={`Go to slide ${idx + 1}`}
                   />
                 ))}
               </div>
               
               {/* Navigation Arrows */}
               <button 
                 onClick={() => setCurrentBanner(prev => (prev === 0 ? bannerImages.length - 1 : prev - 1))}
                 className="absolute left-0 top-1/2 -translate-y-1/2 bg-black/20 hover:bg-black/50 text-white py-4 px-2 transition-all duration-300 opacity-0 group-hover:opacity-100 z-10"
                 aria-label="Previous slide"
               >
                 <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" /></svg>
               </button>
               <button 
                 onClick={() => setCurrentBanner(prev => (prev === bannerImages.length - 1 ? 0 : prev + 1))}
                 className="absolute right-0 top-1/2 -translate-y-1/2 bg-black/20 hover:bg-black/50 text-white py-4 px-2 transition-all duration-300 opacity-0 group-hover:opacity-100 z-10"
                 aria-label="Next slide"
               >
                 <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" /></svg>
               </button>
               
             </div>
           </div>
        </section>

        {/* Categories Section */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold tracking-tight">Khám phá danh mục đồ cũ</h2>
            <button className="text-[#EA580C] text-sm font-semibold hover:underline flex items-center gap-1 transition-colors hover:text-[#C2410C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] rounded">
              Tất cả danh mục
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
            </button>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
            {isLoadingCategories ? (
              Array.from({ length: 8 }).map((_, i) => <CategorySkeleton key={i} />)
            ) : (
              categories.map((cat, idx) => (
                <button 
                  key={idx} 
                  onClick={() => handleCategoryClick(cat.name)}
                  aria-pressed={selectedCategory === cat.name}
                  className={`flex flex-col items-center justify-center p-3 bg-white rounded-xl border transition-all duration-300 hover:shadow-md hover:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#FACC15] ${selectedCategory === cat.name ? 'border-[#FACC15] ring-2 ring-[#FACC15]/20 shadow-md' : 'border-[#E7E5E4]'} text-center h-28 w-full`}
                >
                  <div className="w-12 h-12 mb-2 flex items-center justify-center bg-stone-50 rounded-full overflow-hidden text-2xl shadow-xs">
                    {cat.image ? (
                      <img 
                        src={cat.image?.startsWith('http') ? cat.image : `${API_URL}/uploads/${cat.image}`} 
                        className="w-full h-full object-cover" 
                        loading="lazy"
                        alt={cat.name} 
                        onError={(e) => {
                          e.target.style.display = 'none';
                          if (e.target.nextSibling) {
                            e.target.nextSibling.style.display = 'block';
                          }
                        }}
                      />
                    ) : null}
                    <span className={cat.image ? "hidden only:block text-2xl" : "text-2xl"}>{cat.icon || getCategoryIcon(cat.name)}</span>
                  </div>
                  <span className={`text-xs font-semibold ${selectedCategory === cat.name ? 'text-[#1C1917]' : 'text-stone-600'} line-clamp-2`}>{cat.name}</span>
                </button>
              ))
            )}
          </div>
        </section>

        {/* Filters */}
        <section className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-stone-500 font-medium text-sm mr-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-[#EA580C]" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" /></svg>
            Bộ lọc nhanh:
          </div>
          {locations.map(loc => (
            <button 
              key={loc}
              onClick={() => handleLocationClick(loc)}
              aria-pressed={locationFilter === loc}
              className={`px-4 py-1.5 rounded-full text-sm font-semibold border transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#FACC15] ${locationFilter === loc ? 'bg-[#FACC15] text-[#1C1917] border-[#EAB308] shadow-sm' : 'bg-white text-stone-600 border-[#E7E5E4] hover:bg-stone-50 hover:border-stone-300'}`}
            >
              {loc}
            </button>
          ))}
        </section>

        {/* Unified Recommendation: DUY NHẤT 1 KHỐI GỢI Ý THÔNG MINH (Ưu tiên: Danh mục -> Title) */}
        {selectedCategory === 'Tất cả' && !keyword.trim() && <RecommendationSection
          key={
            selectedCategory !== 'Tất cả' && selectedCategory !== 'Kết quả tìm kiếm'
              ? `cat-${selectedCategory}`
              : (latestViewed ? (latestViewed._id || latestViewed.id) : 'unified-recommendations')
          }
          title={
            selectedCategory !== 'Tất cả' && selectedCategory !== 'Kết quả tìm kiếm'
              ? `Gợi ý theo danh mục: ${selectedCategory}`
              : (latestViewed ? 'Gợi ý phù hợp cho bạn' : 'Gợi ý dành cho bạn')
          }
          subtitle={
            selectedCategory !== 'Tất cả' && selectedCategory !== 'Kết quả tìm kiếm'
              ? `Ưu tiên sản phẩm cùng mục "${selectedCategory}" và các gợi ý theo xu hướng phù hợp nhất`
              : (latestViewed?.category
                  ? `Ưu tiên sản phẩm cùng danh mục "${latestViewed.category}" và theo "${(latestViewed.title || latestViewed.name || 'đồ bạn vừa xem').slice(0, 32)}${(latestViewed.title || latestViewed.name || '').length > 32 ? '...' : ''}"`
                  : 'Sản phẩm nổi bật và cá nhân hóa theo xu hướng quan tâm của bạn')
          }
          icon="✨"
          fetchUrl={
            selectedCategory !== 'Tất cả' && selectedCategory !== 'Kết quả tìm kiếm'
              ? `/api/recommendations/related-to-recent?category=${encodeURIComponent(selectedCategory)}`
              : (latestViewed
                  ? `/api/recommendations/related-to-recent?productId=${latestViewed._id || latestViewed.id}&title=${encodeURIComponent(latestViewed.title || latestViewed.name || '')}&category=${encodeURIComponent(latestViewed.category || '')}`
                  : '/api/recommendations/for-you')
          }
          catalogPool={posts}
          relatedToProduct={
            selectedCategory !== 'Tất cả' && selectedCategory !== 'Kết quả tìm kiếm'
              ? { category: selectedCategory, title: selectedCategory }
              : latestViewed
          }
          sourceName="smart_recommendations"
          currentUser={user}
          favoriteIds={favoriteIds}
          onFavorite={toggleFavorite}
          limit={15}
        />}

        {/* Shop khớp từ khóa tìm kiếm */}
        <ShopSearchResults keyword={keyword} />

        {/* Product Grid */}
        <section>
          <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-bold tracking-tight">
                {selectedCategory !== 'Tất cả'
                  ? selectedCategory
                  : (sortMode === 'feed' ? 'Dành cho bạn' : sortMode === 'newest' ? 'Tin mới đăng' : 'Giá tốt nhất')}
              </h2>
              {!isLoadingPosts && (
                <div className="flex items-center gap-2 bg-white border border-[#E7E5E4] px-3 py-1.5 rounded-full text-stone-500 text-sm shadow-sm">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span className="font-medium">Vừa cập nhật</span>
                </div>
              )}
            </div>
            
            <div className="flex gap-2 text-sm font-semibold">
               {SORT_OPTIONS.map((opt) => (
                 <button
                   key={opt.value}
                   type="button"
                   aria-pressed={sortMode === opt.value}
                   onClick={() => handleSortClick(opt.value)}
                   className={sortMode === opt.value
                     ? 'px-4 py-1.5 border border-[#1C1917] rounded-full bg-[#1C1917] text-white transition-colors'
                     : 'px-4 py-1.5 border border-[#E7E5E4] rounded-full bg-white text-stone-500 hover:bg-stone-50 transition-colors'}
                 >
                   {opt.label}
                 </button>
               ))}
            </div>
          </div>
          
          {isLoadingPosts ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {Array.from({ length: 10 }).map((_, i) => <ProductSkeleton key={i} />)}
            </div>
          ) : posts.length === 0 ? (
             <div className="space-y-6">
               <div className="flex flex-col items-center justify-center py-16 px-4 text-stone-500 bg-white rounded-2xl shadow-sm border border-[#E7E5E4] min-h-[260px]">
                  <div className="w-20 h-20 bg-stone-50 rounded-full flex items-center justify-center mb-4">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 text-stone-300" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 002-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
                  </div>
                  <h3 className="text-xl font-bold text-[#1C1917] mb-2">Không tìm thấy kết quả</h3>
                  <p className="max-w-md text-center mb-6 text-sm">Chúng tôi không tìm thấy tin đăng nào phù hợp với yêu cầu của bạn. Hãy thử đổi bộ lọc hoặc xem tất cả tin đăng nhé.</p>
                  <Button variant="secondary" onClick={() => handleCategoryClick('Tất cả')}>Xem tất cả tin</Button>
               </div>
               {selectedCategory === 'Tất cả' && !keyword.trim() && <RecommendationSection
                 title="Có thể bạn quan tâm"
                 subtitle="Sản phẩm nổi bật khác dành riêng cho bạn"
                 icon="💡"
                 fetchUrl="/api/recommendations/for-you"
                 sourceName="search_fallback"
                 currentUser={user}
                 favoriteIds={favoriteIds}
                 onFavorite={toggleFavorite}
                 limit={5}
               />}
             </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {posts.map((post) => {
                  const mapped = mapPostToProductCard(post, user, favoriteIds);
                  if (!mapped) return null;

                  return (
                    <div key={post._id} className="transition-transform duration-300 hover:-translate-y-1">
                      <ProductCard 
                        product={mapped.product}
                        isFavorited={mapped.isFavorited}
                        isAuthor={mapped.isAuthor}
                        onFavorite={(e) => toggleFavorite(e, post._id)}
                      />
                    </div>
                  );
                })}
              </div>
              
              {hasMore && (
                <div className="mt-10 flex justify-center">
                  <Button variant="secondary" onClick={handleLoadMore} disabled={isLoadingMore} className="px-8 py-3 group relative overflow-hidden transition-all duration-300">
                    <span className={`flex items-center transition-opacity duration-300 ${isLoadingMore ? 'opacity-0' : 'opacity-100'}`}>
                      Xem thêm tin đăng khác <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 ml-2 transition-transform duration-300 group-hover:translate-x-1" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                    </span>
                    {isLoadingMore && (
                      <span className="absolute inset-0 flex items-center justify-center">
                        <svg className="animate-spin h-5 w-5 text-stone-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                      </span>
                    )}
                  </Button>
                </div>
              )}
            </>
          )}
        </section>

      </main>
      <AppFooter />
    </div>
  );
};
