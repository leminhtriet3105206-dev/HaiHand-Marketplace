// R0 (RESTRUCTURE): tạo app Express, middleware, Socket.IO và mount route.
// Kết nối MongoDB và listen nằm ở server.js. Nạp file này không mở kết nối DB, không listen.
require('dotenv').config();
const { assertRequiredConfig, getSessionSecret, getVnpayHashSecret } = require('./utils/config');
assertRequiredConfig();

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const querystring = require('qs');
const Notification = require('./models/Notification');
const Message = require('./models/Message');
const User = require('./models/User');
const SupportConversation = require('./models/SupportConversation');
const Order = require('./models/Order');
const { Product, Post } = require('./models/Product');
const { protect, protectStrict, protectUserOrWallet, optionalJwtAuth, optionalUserOrWallet, isSeller, verifyAdminBearer } = require('./middleware/auth');
const walletService = require('./services/walletService');
const { initSocket } = require('./socket');
const Transaction = require('./models/Transaction');
const Settings = require('./models/Settings');
const {
  createHelmetMiddleware,
  isOriginAllowed,
  createCorsMiddleware,
  globalLimiter,
  loginLimiter,
  otpLimiter,
  chatbotLimiter,
  imageSearchLimiter,
  withdrawLimiter
} = require('./middleware/security');
const {
  CATALOG_VISIBLE,
  PENDING_PRODUCT_STATUSES,
  DELETED_PRODUCT_STATUSES,
  isDeletedProductStatus,
  canonicalStatus,
  productOwnerId,
  orderBuyerId,
  orderSellerId,
  isEscrow,
  sanitizeUser,
  publicUser,
  signUserToken,
  displayProductName,
  JWT_SECRET
} = require('./utils/b2c');
const createSellerRouter = require('./routes/seller');
const createMessagesRouter = require('./routes/messages');
const haipayRouter = require('./routes/haipay');
const { refreshProductSearch } = require('./services/chatbotService');
const shippingRouter = require('./routes/shipping');
const addressRouter = require('./routes/address');
const PaymentSession = require('./models/PaymentSession');
const { checkPrice, checkStock } = require('./utils/productInput');
const { contentChanged, isAutoApproveOn, statusAfterSellerEdit } = require('./utils/productModeration');
const { cancelOrder, transitionOrder, refundEscrow, releaseEscrow, OrderError } = require('./services/orderService');
const { feePercentFromSetting, orderSellerReceive, orderPlatformFee, orderCommissionRate, platformFeeExpr } = require('./utils/fees');
const { processCheckout, settlePaymentSession } = require('./controllers/checkoutController');
const { buildVnpayPaymentUrl: buildSignedVnpayPaymentUrl, formatVnpayDate, verifyVnpayChecksumStrict } = require('./utils/vnpay');
const { isHash, verifyPassword, hashPassword } = require('./utils/password');
const { mongoSanitizeMiddleware, escapeRegex } = require('./middleware/validate');
const trackRouter = require('./routes/track');
const { trackServerEvent } = require('./analytics/track');
const recommendationsRouter = require('./routes/recommendations');
const createAdminPortalRouter = require('./routes/adminPortal');
const createPostsRouter = require('./routes/posts');
const createOrdersRouter = require('./routes/orders');
const createAuthRouter = require('./routes/auth');
const createUsersRouter = require('./routes/users');
const createCartRouter = require('./routes/cart');
const createFavoritesRouter = require('./routes/favorites');
const createReportsRouter = require('./routes/reports');
const createReviewsRouter = require('./routes/reviews');
const createNotificationsRouter = require('./routes/notifications');
const createPaymentsRouter = require('./routes/payments');
const createChatbotRouter = require('./routes/chatbot');
const createSupportRouter = require('./routes/support');
const UserEvent = require('./models/UserEvent');
const {
  recordServerEvent,
  mergeUserIdentity,
  runNightlyMaintenance
} = require('./services/behaviorAnalysisService');

const app = express();
app.set('trust proxy', 1);

// ============================================================================
// SECTION 2: CẤU HÌNH CORS, SECURITY HEADERS (HELMET) & SOCKET.IO
// ============================================================================
const corsMiddleware = createCorsMiddleware();
app.use(corsMiddleware);
app.options(/.*/, corsMiddleware);
app.use(createHelmetMiddleware());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin(origin, callback) {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by Socket.IO CORS'), false);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'userid',
      'UserId',
      'X-Requested-With',
      'Origin',
      'X-CSRF-Token',
      'x-anonymous-id',
      'X-Anonymous-Id'
    ],
    credentials: true
  }
});

app.use(express.json({ limit: '7mb' }));
app.use(express.urlencoded({ extended: true }));
// A3: loại bỏ toán tử Mongo ($ne, $gt, ...) khỏi body/params/query trên toàn bộ API
app.use(mongoSanitizeMiddleware);

// A7: bật các giới hạn tần suất đã viết sẵn trong middleware/security.js
app.use('/api', globalLimiter);
app.use(['/api/users/login', '/api/admin/login', '/api/haipay/login', '/login', '/admin/login'], (req, res, next) => (
  req.method === 'POST' ? loginLimiter(req, res, next) : next()
));
app.use(['/api/users/send-otp', '/api/users/reset-password-otp', '/api/haipay/send-otp', '/api/haipay/register', '/api/haipay/verify-firebase'], (req, res, next) => (
  req.method === 'POST' ? otpLimiter(req, res, next) : next()
));
app.use('/api/chatbot/ask', chatbotLimiter);
app.use('/api/image-search', imageSearchLimiter);
app.use(/^\/api\/users\/[^/]+\/withdraw$/, withdrawLimiter);
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/uploads', express.static(path.join(__dirname, 'public', 'uploads')));



const fs = require('fs');
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));


const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');


cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});


const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: 'HaiHand_Images',
    allowed_formats: ['jpg', 'png', 'jpeg', 'webp']
  }
});

const upload = multer({ storage: storage });





const Category = require('./models/Category');
const Revenue = require('./models/Revenue');
const Review = require('./models/Review');
const UserNotification = require('./models/UserNotification');
const Report = require('./models/Report');
const Follow = require('./models/Follow');

const socketHub = initSocket(io);

const notificationService = require('./utils/notificationService');
notificationService.init(io);
const sendNotification = notificationService.sendNotification;
const sendAdminNotification = notificationService.sendAdminNotification;

const session = require('express-session');
const isCookieSecure = process.env.COOKIE_SECURE === 'true';

app.use(session({
  secret: getSessionSecret(),
  resave: false,
  saveUninitialized: false,
  proxy: true,
  cookie: {
    httpOnly: true,
    sameSite: 'strict', // C2: session chỉ dùng cho trang admin
    secure: isCookieSecure,
    maxAge: 8 * 60 * 60 * 1000
  }
}));

// C2: cookie XSRF_TOKEN trước đây được cấp nhưng không hề kiểm -> thêm middleware kiểm tra
// cho mọi request thay đổi dữ liệu dựa vào session admin (Bearer JWT không bị ảnh hưởng).
const { issueCsrfCookie, requireCsrf } = require('./middleware/csrf');
app.use(issueCsrfCookie({ secure: isCookieSecure }));
app.use(requireCsrf({ exempt: ['/login', '/register', '/api/admin/login'] }));

const { requireAdmin, requireAdminJWT, requireSelfParam } = require('./middleware/adminGuards');

app.use(createSellerRouter({ upload, sendNotification, sendAdminNotification, io }));
const webhookRouter = require('./routes/webhook');
// C8: POST /api/seller/orders/:orderId/ship đã có trong routes/seller.js (protect + isSeller, mount phía trên) -> bỏ bản trùng
app.use('/api/webhook', webhookRouter);
app.use('/api/haipay', haipayRouter);
app.use('/api/shipping', shippingRouter);
app.use('/api/users/me/addresses', addressRouter);
app.use('/api/addresses', addressRouter);
app.use('/api', trackRouter);
app.use('/api', recommendationsRouter);
app.post('/api/checkout', protect, processCheckout);

// Schedule nightly maintenance for behavioral engine (runs once every 24h)
setInterval(() => {
  runNightlyMaintenance().catch((err) => console.warn('Nightly maintenance schedule error:', err.message));
}, 24 * 60 * 60 * 1000).unref();

app.use(
  createAdminPortalRouter({
    User,
    Product,
    Post,
    Order,
    Revenue,
    Transaction,
    Report,
    Notification,
    Message,
    SupportConversation,
    Category,
    GlobalSetting: Settings,
    UserEvent,
    UserNotification,
    upload,
    sanitizeUser,
    verifyPassword,
    hashPassword,
    isHash,
    trackServerEvent
  })
);

app.post('/api/admin/login', async (req, res) => {
  try {
    // A3: ép kiểu chuỗi để chặn NoSQL injection, so khớp mật khẩu bằng bcrypt
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!username || !password) {
      return res.status(400).json({ message: 'Vui lòng nhập tên đăng nhập và mật khẩu' });
    }
    const admin = await User.findOne({
      role: 'Admin',
      $or: [{ username }, { email: username.toLowerCase() }]
    }).select('+password');
    const passwordOk = admin ? await verifyPassword(password, admin.password) : false;
    if (!admin || !passwordOk) {
      return res.status(401).json({ message: 'Sai tên đăng nhập hoặc mật khẩu!' });
    }
    if (admin.status === 'locked' || admin.isBanned) {
      return res.status(403).json({ message: 'Tài khoản quản trị viên này đã bị khóa!' });
    }
    if (!isHash(admin.password)) {
      try {
        admin.password = await hashPassword(password);
        await admin.save();
      } catch (upgradeErr) {
        console.warn('Admin password hash upgrade warning:', upgradeErr.message);
      }
    }
    const token = jwt.sign({ id: admin._id, role: admin.role, tv: typeof admin.tokenVersion === 'number' ? admin.tokenVersion : 0 }, JWT_SECRET, { expiresIn: '1d' });
    res.status(200).json({ message: 'Đăng nhập thành công', token, user: sanitizeUser(admin) });
  } catch (error) {
    res.status(500).json({ message: 'Lỗi server' });
  }
});

app.get('/api/admin/dashboard-stats', requireAdminJWT, async (req, res) => {
  const safe = async (label, fn, fallback) => {
    try { return await fn(); } catch (e) { console.error(`Dashboard error [${label}]:`, e.message); return fallback; }
  };
  try {
    const now = new Date();
    const notDeleted = { isDeleted: { $ne: true } };
    const lockedFilter = {
      ...notDeleted,
      $or: [
        { isBanned: true },
        { status: 'locked', $or: [{ lockedUntil: null }, { lockedUntil: { $gt: now } }] }
      ]
    };
    const PENDING = PENDING_PRODUCT_STATUSES;
    const COMPLETED = ['Completed', 'Delivered', 'Hoàn thành', 'Đã giao thành công', 'Đã thanh toán (Admin giữ tiền)'];

    const setting = (await safe('settings', () => Settings.findOne().lean(), null)) || { platformFeePercentage: 5 };
    const feePercent = feePercentFromSetting(setting);

    const [userCount, lockedUserCount, postCount, pendingCount, gmvAgg] = await Promise.all([
      safe('userCount', () => User.countDocuments(notDeleted), 0),
      safe('lockedUserCount', () => User.countDocuments(lockedFilter), 0),
      safe('productCount', () => Product.countDocuments({ status: { $nin: [...DELETED_PRODUCT_STATUSES, ...PENDING] } }), 0),
      safe('pendingCount', () => Product.countDocuments({ status: { $in: PENDING } }), 0),
      safe('gmv', () => Order.aggregate([
        { $match: { status: { $in: COMPLETED } } },
        { $group: { _id: null, total: { $sum: '$totalPrice' }, fee: { $sum: platformFeeExpr(feePercent) } } }
      ]), [])
    ]);

    const gmv = (gmvAgg[0] && gmvAgg[0].total) || 0;
    const platformRevenue = (gmvAgg[0] && gmvAgg[0].fee) || 0;
    res.json({
      stats: {
        userCount,
        activeUserCount: Math.max(0, userCount - lockedUserCount),
        lockedUserCount,
        postCount,
        pendingCount,
        gmv,
        revenue: Math.round(platformRevenue),
        platformFeePercentage: feePercent
      }
    });
  } catch (error) {
    console.error('Dashboard error:', error);
    res.json({
      stats: { userCount: 0, activeUserCount: 0, lockedUserCount: 0, postCount: 0, pendingCount: 0, gmv: 0, revenue: 0, platformFeePercentage: 5 },
      degraded: true
    });
  }
});

// Thêm Admin REST APIs cho React Frontend
app.get('/api/admin/users', requireAdminJWT, async (req, res) => {
  try {
    const { search, status, page = 1, limit = 10 } = req.query;
    let query = {};
    if (search) {
      query.$or = [
        { username: { $regex: search, $options: 'i' } },
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }
    if (status && status !== 'all') {
      if (status === 'banned') query.isBanned = true;
      else if (status === 'active') { query.isBanned = { $ne: true }; query.isDeleted = { $ne: true }; }
      else if (status === 'deleted') query.isDeleted = true;
      else if (status === 'seller') { query.isSeller = true; query.sellerStatus = 'approved'; }
    } else {
      // By default don't show deleted users unless filtered
      query.isDeleted = { $ne: true };
    }

    const users = await User.find(query)
      .select('-password')
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .sort({ createdAt: -1 });

    const total = await User.countDocuments(query);
    res.json({ users, total, totalPages: Math.ceil(total / limit) });
  } catch (error) { res.status(500).json({ message: 'Lỗi server' }); }
});

app.put('/api/admin/users/:id/ban', requireAdminJWT, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'Không tìm thấy người dùng' });
    if (user.role === 'Admin') return res.status(403).json({ message: 'Không thể khóa Admin!' });

    user.isBanned = !user.isBanned;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1; // C6: khóa/mở khóa -> thu hồi JWT cũ
    await user.save();
    res.json({ message: user.isBanned ? 'Đã khóa tài khoản!' : 'Đã mở khóa tài khoản!', isBanned: user.isBanned });
  } catch (error) { res.status(500).json({ message: 'Lỗi server' }); }
});

app.delete('/api/admin/users/:id', requireAdminJWT, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'Không tìm thấy người dùng' });
    if (user.role === 'Admin') return res.status(403).json({ message: 'Không thể xóa Admin!' });

    user.isDeleted = true;
    user.deletedAt = new Date();
    user.isBanned = true;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1; // C6
    await user.save();
    res.json({ message: 'Đã xóa mềm tài khoản người dùng!', user: sanitizeUser(user) });
  } catch (error) { res.status(500).json({ message: 'Lỗi khi xóa người dùng' }); }
});

app.put('/api/admin/users/:id/restore', requireAdminJWT, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'Không tìm thấy người dùng' });

    user.isDeleted = false;
    user.deletedAt = null;
    user.isBanned = false;
    await user.save();
    res.json({ message: 'Đã khôi phục tài khoản người dùng!', user: sanitizeUser(user) });
  } catch (error) { res.status(500).json({ message: 'Lỗi khi khôi phục người dùng' }); }
});

// Admin Global Settings APIs
app.get('/api/admin/settings', requireAdminJWT, async (req, res) => {
  try {
    const settings = await Settings.getGlobal();
    res.json({ settings });
  } catch (error) { res.status(500).json({ message: 'Lỗi lấy cấu hình hệ thống' }); }
});

app.put('/api/admin/settings', requireAdminJWT, async (req, res) => {
  try {
    const settings = await Settings.getGlobal();
    // B9: phí sàn chỉ lưu ở platformFeePercentage (commissionRate giữ đồng bộ để client cũ đọc)
    const rawFee = req.body.platformFeePercentage !== undefined ? req.body.platformFeePercentage : req.body.commissionRate;
    if (rawFee !== undefined) {
      const n = Number(rawFee);
      if (!Number.isFinite(n) || n < 0 || n > 50) {
        return res.status(400).json({ message: 'Phí sàn phải từ 0 đến 50%' });
      }
      settings.platformFeePercentage = n;
      settings.commissionRate = n;
    }
    const updatable = [
      'maintenanceMode', 'bannerAnnouncement',
      'allowNewSellerRegistration', 'codEnabled', 'vnpayEnabled', 'haipayEnabled',
      'supportHotline', 'supportEmail'
    ];
    updatable.forEach(key => {
      if (req.body[key] !== undefined) settings[key] = req.body[key];
    });
    await settings.save();
    res.json({ message: 'Đã lưu cấu hình hệ thống thành công!', settings });
  } catch (error) { res.status(500).json({ message: 'Lỗi cập nhật cấu hình hệ thống' }); }
});

// Public Global Settings (Safe read for clients)
app.get('/api/settings', async (req, res) => {
  try {
    const settings = await Settings.getGlobal();
    res.json({
      bannerAnnouncement: settings.bannerAnnouncement,
      maintenanceMode: settings.maintenanceMode,
      commissionRate: feePercentFromSetting(settings),
      platformFeePercentage: feePercentFromSetting(settings),
      allowNewSellerRegistration: settings.allowNewSellerRegistration,
      codEnabled: settings.codEnabled,
      vnpayEnabled: settings.vnpayEnabled,
      haipayEnabled: settings.haipayEnabled,
      supportHotline: settings.supportHotline,
      supportEmail: settings.supportEmail
    });
  } catch (error) { res.status(500).json({ message: 'Lỗi tải cấu hình' }); }
});

app.get('/api/admin/posts', requireAdminJWT, async (req, res) => {
  try {
    const { search, status, page = 1, limit = 10 } = req.query;
    let query = {};
    if (search) query.title = { $regex: search, $options: 'i' };
    if (status && status !== 'all') query.status = status;

    const posts = await Post.find(query)
      .populate('author', 'name username')
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .sort({ createdAt: -1 });

    const total = await Post.countDocuments(query);
    res.json({ posts, total, totalPages: Math.ceil(total / limit) });
  } catch (error) { res.status(500).json({ message: 'Lỗi server' }); }
});

app.delete('/api/admin/posts/:id', requireAdminJWT, async (req, res) => {
  try {
    const deletedPost = await Post.findByIdAndDelete(req.params.id);
    if (!deletedPost) return res.status(404).json({ message: 'Không tìm thấy bài đăng' });

    // Xoá bài đăng khỏi mảng cart & favorites của mọi users
    await mongoose.model('User').updateMany({}, {
      $pull: {
        cart: { product: deletedPost._id },
        favorites: deletedPost._id
      }
    });

    res.json({ message: 'Đã xóa bài đăng và dữ liệu liên quan thành công!' });
  } catch (error) { res.status(500).json({ message: 'Lỗi server' }); }
});

// Legacy Admin SSR routes removed (handled by routes/adminPortal.js)

// Replace existing /api/admin/orders with JWT auth and pagination
app.get('/api/admin/orders', requireAdminJWT, async (req, res) => {
  try {
    const { search, status, page = 1, limit = 10 } = req.query;
    let query = {};
    if (status && status !== 'all') query.status = status;

    const orders = await Order.find(query)
      .populate('buyer', 'name username')
      .populate('seller', 'name username')
      .populate('items')
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .sort({ createdAt: -1 });

    const total = await Order.countDocuments(query);
    res.status(200).json({ orders, total, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    res.status(500).json({ message: 'Lỗi server', error });
  }
});


// Legacy post/order/category SSR routes removed (handled by routes/adminPortal.js)


// C2: API JSON đổi trạng thái đơn cho admin (dùng bởi admin app qua JWT); đi qua transitionOrder/cancelOrder
app.post('/api/admin/orders/:orderId/status', requireAdmin, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(String(req.params.orderId))) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    const target = canonicalStatus(req.body && req.body.status);
    const adminUserId = req.adminId || (req.session && req.session.user && req.session.user._id);
    if (target === 'Cancelled') {
      const result = await cancelOrder(req.params.orderId, { by: { role: 'admin', userId: adminUserId }, reason: 'Admin hủy đơn' });
      return res.json({ message: 'Đã hủy đơn', status: result.order && result.order.status, refunded: result.refunded });
    }
    const order = await transitionOrder(req.params.orderId, target, { role: 'admin', userId: adminUserId });
    return res.json({ message: 'Đã cập nhật trạng thái', status: order && order.status });
  } catch (error) {
    if (error instanceof OrderError) return res.status(error.status).json({ message: error.message, code: error.code });
    return res.status(500).json({ message: 'Lỗi server khi cập nhật trạng thái' });
  }
});

app.post('/api/admin/release-funds/:orderId', requireAdmin, async (req, res) => {
  try {
    // B5: chỉ đơn Completed + cổng nguyên tử escrow -> released; trả snapshot sellerReceive đúng 1 lần
    const { order, amount } = await releaseEscrow(req.params.orderId);
    const platformFee = orderPlatformFee(order);
    const feeRate = orderCommissionRate(order);
    const sellerRef = orderSellerId(order);

    try {
      await Revenue.create({
        orderId: order._id,
        commissionAmount: platformFee,
        description: `Thu chiết khấu ${feeRate}% từ đơn hàng #${order._id.toString().slice(-6).toUpperCase()}`
      });
      // C3: thông báo đi qua sendNotification (collection Notification mà frontend đọc)
      await sendNotification(sellerRef, '💰 Tiền đã về ví HaiPay!',
        `Tuyệt vời! Bạn vừa được giải ngân ${amount.toLocaleString('vi-VN')}đ từ đơn hàng #${order._id.toString().slice(-6).toUpperCase()} (Đã trừ ${feeRate}% phí sàn).`,
        'PAYMENT', '/haipay', { targetRole: 'seller', orderId: order._id });
    } catch (logErr) {
      console.warn('Ghi doanh thu / thông báo giải ngân lỗi:', logErr.message);
    }

    res.json({ message: "Giải ngân và bắn thông báo thành công!", amount });
  } catch (error) {
    if (error instanceof OrderError) return res.status(error.status).json({ message: error.message, code: error.code });
    console.error(error);
    res.status(500).json({ message: "Lỗi hệ thống khi giải ngân" });
  }
});


app.post('/api/admin/refund-order/:orderId', requireAdmin, async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId);
    if (!order) return res.status(404).json({ message: "Không tìm thấy đơn hàng" });

    // B5: chỉ hoàn khi tiền đang ở escrow; cổng nguyên tử escrow -> refunded (không dựa vào status 'Cancelled')
    if (order.paymentStatus === 'unpaid') {
      return res.status(400).json({ message: "Đơn hàng chưa được thanh toán, không có tiền để hoàn!" });
    }
    if (order.paymentStatus !== 'escrow') {
      return res.status(409).json({ message: "Đơn hàng đã được hoàn tiền hoặc đã giải ngân cho người bán!" });
    }

    let refunded = 0;
    const current = canonicalStatus(order.status);
    if (['Pending', 'Processing', 'Shipped'].includes(current)) {
      // Đơn còn mở -> hủy đơn (hoàn tiền + trả kho) qua cancelOrder
      const result = await cancelOrder(order._id, { by: { role: 'admin', userId: req.adminId }, reason: 'Admin hoàn tiền' });
      refunded = result.refunded;
    } else {
      const result = await refundEscrow(order, { reason: 'Admin hoàn tiền' });
      refunded = result.amount;
    }
    if (!refunded) {
      return res.status(409).json({ message: "Đơn hàng đã được hoàn tiền hoặc đã giải ngân cho người bán!" });
    }

    try {
      await sendNotification(orderBuyerId(order), '💸 Đã nhận được tiền hoàn!',
        `Hệ thống đã hoàn lại ${refunded.toLocaleString('vi-VN')}đ vào ví HaiPay của bạn từ đơn hàng #${order._id.toString().slice(-6).toUpperCase()}.`,
        'PAYMENT', '/haipay', { orderId: order._id });
    } catch (e) { /* bỏ qua */ }

    trackServerEvent('order_cancelled', {
      userId: order.buyerId || order.buyer,
      props: { orderId: order._id, by: 'admin' }
    });

    res.json({ message: "✅ Hoàn tiền thành công và đã cộng vào ví HaiPay của người mua!", amount: refunded });
  } catch (error) {
    if (error instanceof OrderError) return res.status(error.status).json({ message: error.message, code: error.code });
    console.error("Lỗi hoàn tiền:", error);
    res.status(500).json({ message: "Lỗi hệ thống khi hoàn tiền" });
  }
});


app.use(createPostsRouter({ sendAdminNotification, upload }));
// Legacy /api/admin/notifications & /admin/reports removed (handled by routes/adminPortal.js)

/** [API] Lấy thông tin Admin đầu mối để mở chat CSKH (fallback sang Settings mặc định để tránh lỗi console) */
app.get('/api/admin/contact', async (req, res) => {
  try {
    let settings = null;
    let admin = null;
    if (mongoose.connection.readyState === 1) {
      [admin, settings] = await Promise.all([
        User.findOne({ role: 'Admin' }).select('_id name avatar').lean().catch(() => null),
        Settings.getGlobal().catch(() => null)
      ]);
    }

    const supportHotline = settings?.supportHotline || '1900-6868';
    const supportEmail = settings?.supportEmail || settings?.contactEmail || 'cskh@haihand.vn';

    if (admin) {
      return res.status(200).json({
        ...admin,
        supportHotline,
        supportEmail
      });
    }

    return res.status(200).json({
      _id: null,
      name: 'Hỗ trợ CSKH HaiHand',
      avatar: '',
      supportHotline,
      supportEmail,
      isFallback: true
    });
  } catch (error) {
    console.error('Lỗi lấy thông tin Admin (/api/admin/contact):', error.message);
    return res.status(200).json({
      _id: null,
      name: 'Hỗ trợ CSKH HaiHand',
      avatar: '',
      supportHotline: '1900-6868',
      supportEmail: 'cskh@haihand.vn',
      isFallback: true
    });
  }
});

// C8: GET /api/admin/unread-chats và /api/admin/test-notif đã có trong routes/adminPortal.js (checkLogin) -> bỏ bản trùng không xác thực


app.put('/api/admin/withdraw/:id/approve', requireAdminJWT, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Mã lệnh rút không hợp lệ' });
    }
    await walletService.approveWithdrawal(req.params.id);
    res.json({ message: 'Đã duyệt lệnh rút tiền thành công!' });
  } catch (err) {
    if (err instanceof walletService.WalletError) return res.status(err.status).json({ message: err.message, code: err.code });
    res.status(500).json({ message: 'Lỗi khi duyệt lệnh' });
  }
});

app.put('/api/admin/withdraw/:id/reject', requireAdminJWT, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Mã lệnh rút không hợp lệ' });
    }
    const { amount } = await walletService.rejectWithdrawal(req.params.id, { reason: req.body?.reason });
    res.json({ message: `Đã từ chối lệnh rút và hoàn ${amount.toLocaleString('vi-VN')}đ vào ví khách hàng.` });
  } catch (err) {
    if (err instanceof walletService.WalletError) return res.status(err.status).json({ message: err.message, code: err.code });
    res.status(500).json({ message: 'Lỗi khi từ chối lệnh rút' });
  }
});

app.use(createUsersRouter({ sendAdminNotification, sendNotification, upload }));
app.use(createAuthRouter());
app.use(createPaymentsRouter());
app.use(createOrdersRouter());
app.use(createReviewsRouter());
app.use(createNotificationsRouter());

app.use(createReportsRouter({ sendAdminNotification }));








app.use(createFavoritesRouter());
app.use(createCartRouter());






// Mount /api/messages router (A3: bắt buộc JWT protectStrict, xóa clear-all)
app.use('/api/messages', createMessagesRouter({ io, sendNotification }));




app.use(createSupportRouter());
app.use(createChatbotRouter());
module.exports = { app, server, io };
