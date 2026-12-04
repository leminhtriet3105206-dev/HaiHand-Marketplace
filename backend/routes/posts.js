// ============================================================================
// Cụm chức năng: Sản phẩm / bài đăng & danh mục
// API bài đăng/sản phẩm: danh sách, chi tiết, tạo, sửa, xóa; banner trang chủ; danh mục.
// ============================================================================
// R5 (RESTRUCTURE): bài đăng/sản phẩm (danh sách, chi tiết, tạo, sửa, xóa), banner và danh mục.
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const { Post } = require('../models/Product');
const { protect, protectStrict, isSeller } = require('../middleware/auth');
const { CATALOG_VISIBLE, isDeletedProductStatus, productOwnerId } = require('../utils/b2c');
const { refreshProductSearch } = require('../services/chatbotService');
const { checkPrice, checkStock } = require('../utils/productInput');
const { contentChanged, isAutoApproveOn, statusAfterSellerEdit } = require('../utils/productModeration');
const Category = require('../models/Category');
const { resolveUserIdentity } = require('../middleware/trackAuth');
const { getFeedPage, normalizeSeed, FEED } = require('../services/homeFeedService');

const DEFAULT_HERO_BANNERS = [
  {
    _id: 'default-banner-1',
    title: 'Săn Đồ Cũ Chất - Giá Tốt Mỗi Ngày',
    imageUrl: '/banners/default-1.svg',
    targetUrl: '/products',
    openInNewTab: false,
    order: 0,
    isActive: true,
    isFallback: true
  },
  {
    _id: 'default-banner-2',
    title: 'An Tâm Mua Sắm Với HaiPay Escrow',
    imageUrl: '/banners/default-2.svg',
    targetUrl: '/register-seller',
    openInNewTab: false,
    order: 1,
    isActive: true,
    isFallback: true
  },
  {
    _id: 'default-banner-3',
    title: 'Đăng Bán Nhanh - Giao Hàng Toàn Quốc',
    imageUrl: '/banners/default-3.svg',
    targetUrl: '/create-post',
    openInNewTab: false,
    order: 2,
    isActive: true,
    isFallback: true
  }
];

// Socket.IO connection & presence được quản lý tập trung tại backend/socket/index.js (initSocket)

const STANDARD_CATEGORIES = [
  {
    name: 'Thú cưng & Đồ dùng',
    icon: '🐾',
    image: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=200&auto=format&fit=crop',
    description: 'Chó, mèo, rùa cảnh, thức ăn hạt, pate, phụ kiện chăm sóc'
  },
  {
    name: 'Điện thoại & Phụ kiện',
    icon: '📱',
    image: 'https://images.unsplash.com/photo-1512054502232-10a0a035d672?w=300&auto=format&fit=crop',
    description: 'Smartphone, máy tính bảng, ốp lưng, tai nghe, sạc cáp'
  },
  {
    name: 'Điện tử & Công nghệ',
    icon: '💻',
    image: 'https://images.unsplash.com/photo-1498049794561-7780e7231661?w=200&auto=format&fit=crop',
    description: 'Laptop, máy tính bàn, máy ảnh, loa, màn hình'
  },
  {
    name: 'Xe cộ & Phụ tùng',
    icon: '🚲',
    image: 'https://images.unsplash.com/photo-1485965120184-e220f721d03e?w=200&auto=format&fit=crop',
    description: 'Xe đạp địa hình, xe đạp điện, xe máy, phụ tùng xe'
  },
  {
    name: 'Thời trang & Phụ kiện',
    icon: '👕',
    image: 'https://images.unsplash.com/photo-1445205170230-053b83016050?w=200&auto=format&fit=crop',
    description: 'Quần áo nam nữ, giày dép, túi xách, đồng hồ'
  },
  {
    name: 'Đồ gia dụng & Nội thất',
    icon: '🛋️',
    image: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=200&auto=format&fit=crop',
    description: 'Bàn ghế, tủ quần áo, thiết bị nhà bếp, đồ sinh hoạt'
  },
  {
    name: 'Đồ chơi, Mẹ & Bé',
    icon: '🧸',
    image: 'https://images.unsplash.com/photo-1558060370-d644479cb6f7?w=200&auto=format&fit=crop',
    description: 'Labubu, mô hình sưu tầm, xe đẩy, đồ chơi phát triển'
  },
  {
    name: 'Thể thao & Dã ngoại',
    icon: '⚽',
    image: 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=300&auto=format&fit=crop',
    description: 'Dụng cụ thể hình, cắm trại, nhạc cụ'
  },
  { name: 'Bất Động Sản', icon: '🏠', description: 'Nhà, căn hộ, đất và biệt thự' },
  { name: 'Sách & Văn phòng phẩm', icon: '📚', description: 'Sách, bút và dụng cụ học tập' },
  { name: 'Thực phẩm & Đồ uống', icon: '🍬', description: 'Thực phẩm, bánh kẹo và đồ uống' },
  { name: 'Linh tinh', icon: '📦', description: 'Các mặt hàng khác chưa thuộc danh mục chuyên biệt' },
  { name: 'Sức khỏe & Làm đẹp', icon: '💆', description: 'Chăm sóc sức khỏe, mỹ phẩm và làm đẹp' }
].map(category => ({ ...category, _id: `category:${category.name}` }));

const { PUBLIC_SELLER_FIELDS } = require('../utils/publicSellerFields');
const { vnRegexSource } = require('../utils/vnSearch');

module.exports = function createPostsRouter({ sendAdminNotification, upload }) {
  const router = express.Router();

  // Legacy /admin/revenue removed (handled by routes/adminPortal.js)

  function canManageProduct(user, product) {
    if (!user || !product) return false;
    if (user.role === 'Admin') return true;
    const ownerId = productOwnerId(product);
    return Boolean(ownerId) && ownerId === String(user._id);
  }

  async function loadManageableProduct(req, res, next) {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ message: 'Không tìm thấy sản phẩm' });
      }
      const product = await Post.findById(req.params.id).select('sellerId author status');
      if (!product || isDeletedProductStatus(product.status)) return res.status(404).json({ message: 'Không tìm thấy sản phẩm' });
      if (!canManageProduct(req.user, product)) {
        return res.status(403).json({ message: 'Bạn không có quyền sửa sản phẩm này' });
      }
      req.product = product;
      return next();
    } catch (err) {
      return res.status(500).json({ message: 'Lỗi kiểm tra quyền sản phẩm' });
    }
  }

  // ---------- Bài đăng / sản phẩm ----------
  // A5: chỉ chủ sản phẩm hoặc Admin được xóa; luôn xóa mềm (giữ lịch sử đơn hàng)
  router.delete('/api/posts/:id', protectStrict, async (req, res) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ message: "Không tìm thấy bài đăng để xóa" });
      }
      const post = await Post.findById(req.params.id).select('sellerId author status');
      if (!post || isDeletedProductStatus(post.status)) return res.status(404).json({ message: "Không tìm thấy bài đăng để xóa" });
      if (!canManageProduct(req.user, post)) {
        return res.status(403).json({ message: 'Bạn không có quyền xóa sản phẩm này' });
      }

      await Post.updateOne({ _id: post._id }, { $set: { status: 'deleted', deletedAt: new Date(), deletedBy: req.user._id } });

      // Gỡ sản phẩm khỏi giỏ hàng / yêu thích của những người đang có nó
      await User.updateMany(
        { $or: [{ 'cart.product': post._id }, { favorites: post._id }] },
        { $pull: { cart: { product: post._id }, favorites: post._id } }
      );

      res.status(200).json({ message: "Đã xóa sản phẩm" });
    } catch (error) {
      res.status(500).json({ message: "Lỗi Server khi xóa bài" });
    }
  });

  // ---------- Banner trang chủ ----------
  /** Lấy danh sách Banner Hero đang hoạt động cho trang chủ (fallback mặc định) */
  router.get('/api/banners', async (req, res) => {
    return res.status(200).json(DEFAULT_HERO_BANNERS);
  });

  // ---------- Bài đăng / sản phẩm ----------
  /**
   * Lấy danh sách sản phẩm công khai (lọc theo CATALOG_VISIBLE, tìm kiếm, giá, khu vực, sắp xếp, phân trang).
   * sort=feed: feed trang chủ kiểu Shopee/TikTok (services/homeFeedService.js), cần kèm seed
   * để các trang "Xem thêm" giữ cùng thứ tự. Không truyền sort thì vẫn là mới nhất như cũ.
   */
  router.get('/api/posts', resolveUserIdentity, async (req, res) => {
    try {
      if (mongoose.connection.readyState !== 1) {
        console.warn('[DB WARNING] Truy vấn /api/posts khi MongoDB chưa hoàn tất kết nối (readyState: ' + mongoose.connection.readyState + ')');
        return res.status(200).json([]);
      }

      const { page = 1, limit = 8, category, search, location, sort, minPrice, maxPrice } = req.query;
      let query = { status: { $in: CATALOG_VISIBLE } };

      if (category && category !== 'Tất cả' && category !== 'Kết quả tìm kiếm') {
        let cleanCat = String(category).trim();

        // Khắc phục triệt để trường hợp URL bị cắt bởi ký tự '&' chưa encode
        if (req.query[' Phụ kiện'] !== undefined || req.query['Phụ kiện'] !== undefined) {
          if (cleanCat.includes('Điện thoại')) cleanCat = 'Điện thoại & Phụ kiện';
          else if (cleanCat.includes('Thời trang')) cleanCat = 'Thời trang & Phụ kiện';
          else if (cleanCat.includes('Xe cộ')) cleanCat = 'Xe cộ & Phụ tùng';
        }
        if (req.query[' Công nghệ'] !== undefined || req.query['Công nghệ'] !== undefined) {
          cleanCat = 'Điện tử & Công nghệ';
        }
        if (req.query[' Nội thất'] !== undefined || req.query['Nội thất'] !== undefined) {
          cleanCat = 'Đồ gia dụng & Nội thất';
        }
        if (req.query[' Bé'] !== undefined || req.query['Bé'] !== undefined) {
          cleanCat = 'Đồ chơi, Mẹ & Bé';
        }
        if (req.query[' Dã ngoại'] !== undefined || req.query['Dã ngoại'] !== undefined) {
          cleanCat = 'Thể thao & Dã ngoại';
        }
        if (req.query[' Đồ dùng'] !== undefined || req.query['Đồ dùng'] !== undefined) {
          cleanCat = 'Thú cưng & Đồ dùng';
        }

        const CATEGORY_MAP = {
          'Đồ điện tử': ['Điện tử & Công nghệ', 'Đồ điện tử'],
          'Điện tử': ['Điện tử & Công nghệ', 'Đồ điện tử'],
          'Điện tử & Công nghệ': ['Điện tử & Công nghệ'],
          'Điện tử - Công nghệ': ['Điện tử & Công nghệ'],
          'Laptop & Máy tính': ['Điện tử & Công nghệ'],
          'Điện thoại & Phụ kiện': ['Điện thoại & Phụ kiện'],
          'Điện thoại & Tablet': ['Điện thoại & Phụ kiện'],
          'Điện thoại': ['Điện thoại & Phụ kiện', 'Điện thoại'],
          'Xe cộ': ['Xe cộ & Phụ tùng', 'Xe cộ'],
          'Xe cộ & Phụ tùng': ['Xe cộ & Phụ tùng'],
          'Xe máy & Phương tiện': ['Xe cộ & Phụ tùng'],
          'Thời trang': ['Thời trang & Phụ kiện', 'Thời trang'],
          'Thời trang & Phụ kiện': ['Thời trang & Phụ kiện'],
          'Đồ gia dụng': ['Đồ gia dụng & Nội thất', 'Đồ gia dụng'],
          'Đồ gia dụng & Nội thất': ['Đồ gia dụng & Nội thất'],
          'Nội thất': ['Đồ gia dụng & Nội thất'],
          'Nhà cửa & Đời sống': ['Đồ gia dụng & Nội thất'],
          'Điện tử & Phụ kiện': ['Điện tử & Công nghệ', 'Điện thoại & Phụ kiện'],
          'Thể thao & Du lịch': ['Thể thao & Dã ngoại'],
          'Bất Động Sản': ['Bất Động Sản'],
          'Thú cưng': ['Thú cưng & Đồ dùng', 'Thú cưng'],
          'Thú cưng & Đồ dùng': ['Thú cưng & Đồ dùng'],
          'Đồ chơi': ['Đồ chơi, Mẹ & Bé', 'Đồ chơi'],
          'Đồ chơi, Mẹ': ['Đồ chơi, Mẹ & Bé', 'Đồ chơi'],
          'Mẹ & Bé': ['Đồ chơi, Mẹ & Bé'],
          'Đồ chơi, Mẹ & Bé': ['Đồ chơi, Mẹ & Bé'],
          'Thể thao': ['Thể thao & Dã ngoại', 'Thể thao'],
          'Dã ngoại': ['Thể thao & Dã ngoại'],
          'Thể thao & Dã ngoại': ['Thể thao & Dã ngoại']
        };
        const mapped = CATEGORY_MAP[cleanCat] || [cleanCat];
        query.category = mapped.length === 1 ? mapped[0] : { $in: mapped };
      }

      if (search && String(search).trim()) {
        // Không phân biệt dấu: "dien thoai" khớp "Điện thoại"
        const escapedSearch = vnRegexSource(String(search).slice(0, 100));
        query.$or = [
          { title: { $regex: escapedSearch, $options: 'i' } },
          { name: { $regex: escapedSearch, $options: 'i' } }
        ];
      }

      if (location && location !== 'Toàn quốc' && location !== 'Tất cả khu vực') {
        const escapedLocation = String(location).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        query.location = { $regex: escapedLocation, $options: 'i' };
      }

      if (minPrice || maxPrice) {
        query.price = {};
        const numMin = Number(minPrice);
        const numMax = Number(maxPrice);
        if (!isNaN(numMin) && numMin >= 0) query.price.$gte = numMin;
        if (!isNaN(numMax) && numMax > 0) query.price.$lte = numMax;
      }

      let sortOption = { createdAt: -1, _id: -1 };
      if (sort === 'price-asc') sortOption = { price: 1, _id: -1 };
      if (sort === 'price-desc') sortOption = { price: -1, _id: -1 };

      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.max(1, parseInt(limit, 10) || 8);

      if (sort === 'feed') {
        const feed = await getFeedPage({
          query,
          seed: normalizeSeed(req.query.seed),
          page: pageNum,
          limit: Math.min(FEED.MAX_LIMIT, limitNum),
          userId: req.userId,
          anonymousId: req.anonymousId
        });
        return res.status(200).json(feed);
      }

      const posts = await Post.find(query)
        .populate('author sellerId', PUBLIC_SELLER_FIELDS)
        .sort(sortOption)
        .limit(limitNum)
        .skip((pageNum - 1) * limitNum)
        .lean()
        .exec();

      res.status(200).json(posts || []);
    } catch (error) {
      console.error("Lỗi lọc bài đăng (/api/posts):", error.message);
      res.status(200).json([]);
    }
  });

  router.get('/api/posts/:id', async (req, res, next) => {
    try {
      if (req.params.id === 'user' || !mongoose.Types.ObjectId.isValid(req.params.id)) {
        return next();
      }
      const post = await Post.findById(req.params.id)
        .populate('author sellerId', PUBLIC_SELLER_FIELDS);
      if (!post || isDeletedProductStatus(post.status)) return res.status(404).json({ message: 'Không tìm thấy sản phẩm' });
      res.status(200).json(post);
    } catch (error) { res.status(500).json({ message: 'Lỗi' }); }
  });

  // A5: chỉ chủ sản phẩm hoặc Admin được sửa; chỉ nhận các field mô tả sản phẩm
  router.put('/api/posts/:id', protectStrict, loadManageableProduct, upload.array('images', 5), async (req, res) => {
    try {
      const body = req.body || {};
      const updateData = {};

      const title = body.title ?? body.name;
      if (title !== undefined) {
        const clean = String(title).trim();
        if (!clean || clean.length > 200) return res.status(400).json({ message: 'Tên sản phẩm không hợp lệ' });
        updateData.title = clean;
        updateData.name = clean;
      }
      if (body.price !== undefined) {
        const price = Number(body.price);
        if (!Number.isInteger(price) || price < 1000 || price > 10000000000) {
          return res.status(400).json({ message: 'Giá phải là số nguyên từ 1.000đ trở lên' });
        }
        updateData.price = price;
      }
      const stockRaw = body.stockQuantity ?? body.quantity;
      if (stockRaw !== undefined) {
        const stock = Number(stockRaw);
        if (!Number.isInteger(stock) || stock < 0 || stock > 100000) {
          return res.status(400).json({ message: 'Số lượng tồn kho phải là số nguyên không âm' });
        }
        updateData.stockQuantity = stock;
        updateData.quantity = stock;
      }
      for (const field of ['category', 'location', 'description', 'condition']) {
        if (body[field] !== undefined) updateData[field] = String(body[field]).slice(0, field === 'description' ? 5000 : 200);
      }

      if (body.details) {
        try {
          const parsed = typeof body.details === 'string' ? JSON.parse(body.details) : body.details;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const details = {};
            for (const [k, v] of Object.entries(parsed).slice(0, 30)) {
              if (typeof k === 'string' && !k.startsWith('$') && !k.includes('.')) details[k] = String(v ?? '').slice(0, 200);
            }
            updateData.details = details;
            if (details.condition) updateData.condition = details.condition;
          }
        } catch (e) { }
      }

      if (req.files && req.files.length > 0) {
        updateData.images = req.files.map(file => file.path || file.filename);
      }

      // B8: trạng thái tính lại phía server (sửa nội dung khi tắt tự duyệt -> chờ duyệt lại; nhập hàng -> mở bán lại)
      const current = await Post.findById(req.product._id);
      const nextState = statusAfterSellerEdit(current || req.product, {
        changedContent: contentChanged(updateData, req.files, current || req.product),
        stock: updateData.stockQuantity,
        autoApprove: await isAutoApproveOn()
      });
      updateData.status = nextState.status;
      updateData.sellerHidden = nextState.sellerHidden;
      const updatedPost = await Post.findByIdAndUpdate(req.product._id, { $set: updateData }, { new: true });
      if (updatedPost) refreshProductSearch(updatedPost, Boolean(req.files?.length)).catch((e) => console.warn('refreshProductSearch:', e.message)); // Tạo vector tìm kiếm chạy nền: không bắt người bán chờ khi LM Studio chậm/tắt
      res.status(200).json(updatedPost);
    } catch (error) { res.status(500).json({ message: "Lỗi Server khi cập nhật sản phẩm" }); }
  });

  router.post('/api/posts', protect, isSeller, upload.array('images', 5), async (req, res) => {
    try {
      const { title, name, price, category, location, description, quantity, stockQuantity, details, sku } = req.body;
      const displayName = (name || title || '').trim();

      if (!displayName || !price || !category) {
        return res.status(400).json({ message: 'Vui lòng điền đầy đủ tên, giá và danh mục sản phẩm!' });
      }

      let imagePaths = [];
      if (req.files && req.files.length > 0) {
        imagePaths = req.files.map(file => file.path || file.secure_url || file.filename);
      }

      let parsedDetails = {};
      let condition = 'Mới';
      if (details) {
        try {
          parsedDetails = JSON.parse(details);
          if (parsedDetails.condition) condition = parsedDetails.condition;
        } catch (e) { }
      }

      // B7: giá nguyên >= 1.000đ, tồn kho nguyên >= 0 (mặc định 1 nếu không gửi)
      const priceCheck = checkPrice(price, { required: true });
      if (priceCheck.error) return res.status(400).json({ message: priceCheck.error });
      const stockCheck = checkStock(stockQuantity != null ? stockQuantity : quantity);
      if (stockCheck.error) return res.status(400).json({ message: stockCheck.error });
      const stock = stockCheck.value ?? 1;

      // Check Auto-Approve setting from GlobalSetting
      let isAutoApprove = false;
      try {
        const Settings = require('../models/Settings');
        const setting = await Settings.findOne();
        isAutoApprove = setting && setting.autoApprovePosts === true;
      } catch(e) {}

      // B2: chưa bật tự duyệt -> luôn 'pending'
      const initialStatus = !isAutoApprove ? 'pending' : (stock <= 0 ? 'out_of_stock' : 'active');

      const newPost = new Post({
        name: displayName,
        title: displayName,
        sku: sku || '',
        price: priceCheck.value,
        category,
        location: location || '',
        description: description || '',
        quantity: stock,
        stockQuantity: stock,
        images: imagePaths,
        author: req.user._id,
        sellerId: req.user._id,
        status: initialStatus,
        condition,
        details: parsedDetails
      });

      await newPost.save();

      refreshProductSearch(newPost).catch((e) => console.warn('refreshProductSearch:', e.message)); // Tạo vector tìm kiếm chạy nền: không bắt người bán chờ khi LM Studio chậm/tắt

      // Trigger 1: When a user creates a new Product/Post (and auto-approve is false), automatically create a notification for Admins
      if (!isAutoApprove && initialStatus === 'pending') {
        try {
          await sendAdminNotification(
            'Tin đăng mới',
            'Có tin đăng mới chờ duyệt!',
            '/posts',
            'PRODUCT'
          );
        } catch (e) {
          console.error('Lỗi tạo thông báo duyệt tin:', e);
        }
      }

      res.status(201).json({ message: 'Đã tạo sản phẩm.', post: newPost, product: newPost });
    } catch (error) {
      console.error("Lỗi đăng sản phẩm:", error);
      res.status(500).json({ message: error.message || 'Lỗi server khi tạo sản phẩm' });
    }
  });

  router.get('/api/posts/user/:userId', async (req, res) => {
    try {
      const posts = await Post.find({
        $or: [{ author: req.params.userId }, { sellerId: req.params.userId }]
      }).sort({ createdAt: -1 });
      res.status(200).json(posts);
    } catch (error) { res.status(500).json({ message: 'Lỗi server khi lấy tin cá nhân' }); }
  });

  // ---------- Danh mục ----------
  router.get('/api/categories', async (req, res) => {
    try {
      const categories = await Category.find().lean();
      if (!categories || categories.length === 0) {
        Category.insertMany(STANDARD_CATEGORIES.map(c => ({
          name: c.name,
          image: c.image,
          description: c.description
        }))).catch(() => {});
        return res.status(200).json(STANDARD_CATEGORIES);
      }
      // Keep the existing display order and include categories added in Atlas.
      const standardNames = new Set(STANDARD_CATEGORIES.map(category => category.name));
      const enriched = STANDARD_CATEGORIES.map(sc => {
        const match = categories.find(c => c.name === sc.name);
        if (match) {
          return {
            ...match,
            icon: sc.icon
          };
        }
        return sc;
      });
      res.status(200).json([...enriched, ...categories.filter(category => !standardNames.has(category.name))]);
    } catch (error) {
      res.status(200).json(STANDARD_CATEGORIES);
    }
  });

  return router;
};
