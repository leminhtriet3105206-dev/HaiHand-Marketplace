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
const createAdminApiRouter = require('./routes/adminApi');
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

app.use(createAdminApiRouter({ sendNotification }));



app.use(createPostsRouter({ sendAdminNotification, upload }));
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
