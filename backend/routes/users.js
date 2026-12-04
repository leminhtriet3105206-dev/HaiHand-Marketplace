// ============================================================================
// Cụm chức năng: Người dùng, hồ sơ & theo dõi
// API người dùng: tìm kiếm, đổi mật khẩu, hồ sơ, hồ sơ công khai, theo dõi, giao dịch ví, rút tiền, PIN ví.
// ============================================================================
// R5 (RESTRUCTURE): người dùng: tìm kiếm, đổi mật khẩu, hồ sơ, public-profile, theo dõi, giao dịch ví, rút tiền, PIN ví.
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const Message = require('../models/Message');
const User = require('../models/User');
const { Post } = require('../models/Product');
const { protectStrict, protectUserOrWallet, optionalJwtAuth, optionalUserOrWallet } = require('../middleware/auth');
const walletService = require('../services/walletService');
const Transaction = require('../models/Transaction');
const { sanitizeUser, publicUser, signUserToken, JWT_SECRET } = require('../utils/b2c');
const { verifyPassword, hashPassword } = require('../utils/password');
const { escapeRegex } = require('../middleware/validate');
const Review = require('../models/Review');
const Follow = require('../models/Follow');
const { requireSelfParam } = require('../middleware/adminGuards');

// Sản phẩm hiện trên trang Shop / hồ sơ công khai: đã duyệt, đang bán hoặc tạm hết hàng, không bị ẩn
const PUBLIC_LISTING_FILTER = {
  status: { $in: ['active', 'APPROVED', 'out_of_stock'] },
  adminHidden: { $ne: true },
  sellerHidden: { $ne: true }
};

module.exports = function createUsersRouter({ sendAdminNotification, sendNotification, upload }) {
  const router = express.Router();

  // C8: GET/POST /users/edit/:id đã có trong routes/adminPortal.js (checkLogin) -> bỏ bản trùng không xác thực





  // ---------- Tìm kiếm người dùng ----------
  // A6: tìm người dùng cần đăng nhập, escape regex, giới hạn 20 kết quả, không trả email
  router.get('/api/users/search', protectStrict, async (req, res) => {
    try {
      const raw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!raw) return res.status(200).json([]);
      const query = escapeRegex(raw.slice(0, 50));
      const excludeId = mongoose.Types.ObjectId.isValid(req.query.exclude) ? req.query.exclude : req.user._id;
      const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 20));

      const users = await User.find({
        _id: { $ne: excludeId },
        isDeleted: { $ne: true },
        name: { $regex: query, $options: 'i' }
      }).select('name avatar isSeller shopInfo').limit(limit);
      res.status(200).json(users.map(publicUser));
    } catch (error) { res.status(500).json({ message: 'Lỗi server khi tìm kiếm' }); }
  });

  // ---------- Đổi mật khẩu ----------
  router.put('/api/users/change-password/:id', protectStrict, async (req, res) => { // C6
    try {
      const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
      if (!bearer) return res.status(401).json({ message: 'Vui lòng đăng nhập.' });
      const decoded = jwt.verify(bearer, JWT_SECRET);
      if (String(decoded.id || decoded._id) !== req.params.id) return res.status(403).json({ message: 'Không thể đổi mật khẩu người khác.' });
      const { oldPassword, newPassword } = req.body;
      const user = await User.findById(req.params.id).select('+password');
      if (!user) return res.status(404).json({ message: 'Không tìm thấy người dùng' });
      if (!(await verifyPassword(oldPassword, user.password))) return res.status(400).json({ message: 'Mật khẩu hiện tại không đúng!' });
      user.password = await hashPassword(newPassword);
      user.tokenVersion = (Number(user.tokenVersion) || 0) + 1; // C6: đổi mật khẩu -> thu hồi mọi phiên cũ
      await user.save();
      // Trả token mới để phiên hiện tại tiếp tục dùng được
      res.status(200).json({ message: 'Đổi mật khẩu thành công!', token: signUserToken(user) });
    } catch (err) { res.status(err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError' ? 401 : 500).json({ message: 'Không thể đổi mật khẩu. Vui lòng đăng nhập lại.' }); }
  });

  // ---------- Hồ sơ ----------
  // A6: hồ sơ của chính mình, chỉ xác định người dùng từ JWT (bỏ ?id= / header userid)
  router.get('/api/users/profile', protectStrict, async (req, res) => {
    try {
      const user = await User.findById(req.user._id).select('+walletPin');
      if (!user) {
        return res.status(404).json({ message: 'Không tìm thấy người dùng trong hệ thống' });
      }

      res.status(200).json(sanitizeUser(user));
    } catch (error) {
      console.error('Lỗi khi lấy thông tin người dùng:', error);
      res.status(500).json({ message: 'Lỗi server khi lấy thông tin cá nhân' });
    }
  });

  // C6: protectStrict trước -> token đã thu hồi (tokenVersion) / tài khoản khóa bị chặn
  router.put('/api/users/profile/:id', protectStrict, upload.single('avatar'), async (req, res) => {
    try {
      const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
      if (!bearer) return res.status(401).json({ message: 'Vui lòng đăng nhập.' });
      const decoded = jwt.verify(bearer, JWT_SECRET);
      if (String(decoded.id || decoded._id) !== req.params.id) return res.status(403).json({ message: 'Không thể sửa hồ sơ người khác.' });
      const allowed = ['name', 'phone', 'address', 'bio', 'cccd', 'username', 'taxId', 'gender', 'dob', 'avatarFrame', 'profileTitle'];
      const updateData = Object.fromEntries(allowed.filter(key => req.body[key] !== undefined).map(key => [key, req.body[key]]));
      if (req.file) updateData.avatar = req.file.path;
      const updatedUser = await User.findByIdAndUpdate(req.params.id, updateData, { new: true }).select('-password');
      if (!updatedUser) return res.status(404).json({ message: 'Không tìm thấy người dùng.' });
      res.status(200).json(sanitizeUser(updatedUser));
    } catch (err) { res.status(err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError' ? 401 : 500).json({ message: 'Không thể cập nhật hồ sơ. Vui lòng đăng nhập lại.' }); }
  });

  // ---------- Tìm Shop (công khai) ----------
  // Người mua tìm Shop theo tên Shop hoặc tên người bán. Chỉ Shop đã duyệt, không bị khóa/xóa.
  // Trả thông tin công khai (publicUser) + số sản phẩm đang bán.
  router.get('/api/shops/search', async (req, res) => {
    try {
      const raw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!raw) return res.status(200).json([]);
      const query = escapeRegex(raw.slice(0, 50));
      const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 6));
      const shops = await User.find({
        isSeller: true,
        sellerStatus: 'approved',
        isDeleted: { $ne: true },
        isBanned: { $ne: true },
        status: { $ne: 'locked' },
        $or: [
          { 'shopInfo.shopName': { $regex: query, $options: 'i' } },
          { name: { $regex: query, $options: 'i' } }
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
      res.status(200).json(result);
    } catch (error) { res.status(500).json({ message: 'Lỗi server khi tìm Shop' }); }
  });

  router.get('/api/users/public-profile/:userId', async (req, res) => {
    try {
      const { userId } = req.params;

      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(404).json({ message: "ID không hợp lệ" });
      }

      const user = await User.findById(userId).select('-password');
      if (!user) return res.status(404).json({ message: "Không tìm thấy user" });

      let followersCount = 0;
      let followingCount = 0;
      try {
        followersCount = await Follow.countDocuments({ following: userId });
        followingCount = await Follow.countDocuments({ follower: userId });
      } catch (err) { console.log("Lỗi đếm follow:", err.message); }

      // Trang công khai chỉ hiện sản phẩm đang bán / tạm hết hàng; không hiện tin chờ duyệt, bị ẩn hay đã xóa
      const ownerFilter = { $or: [{ author: user._id }, { sellerId: user._id }] };
      const posts = await Post.find({ ...ownerFilter, ...PUBLIC_LISTING_FILTER }).sort({ createdAt: -1 });
      const soldAgg = await Post.aggregate([
        { $match: { ...ownerFilter, status: { $nin: ['deleted', 'DELETED'] } } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$soldCount', 0] } } } }
      ]);
      const soldCount = Number(soldAgg?.[0]?.total) || 0;
      const reviews = await Review.find({ seller: userId }).populate('buyer', 'name avatar');
      let avgRating = reviews.length > 0 ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1) : 5.0;

      const conversationsReceived = await Message.distinct('sender', { receiver: userId });
      let repliedCount = 0;
      for (const senderId of conversationsReceived) {
        const hasReplied = await Message.exists({ sender: userId, receiver: senderId });
        if (hasReplied) repliedCount++;
      }
      const responseRate = conversationsReceived.length > 0 ? Math.round((repliedCount / conversationsReceived.length) * 100) : 100;

      // A6: hồ sơ công khai chỉ trả thông tin công khai của người dùng
      return res.status(200).json({ user: publicUser(user), posts, reviews, followersCount, followingCount, avgRating, responseRate, soldCount });
    } catch (error) {
      console.error("Lỗi sập Profile:", error.message);

      return res.status(200).json({ user: {}, posts: [], reviews: [], followersCount: 0, followingCount: 0, avgRating: 5, soldCount: 0 });
    }
  });

  // ---------- Theo dõi ----------
  router.get('/api/users/follow-status', optionalJwtAuth, async (req, res) => {
    try {
      // C1: người theo dõi lấy từ token (không tin followerId trên URL)
      const followerId = req.user ? String(req.user._id) : null;
      const { followingId } = req.query;


      if (!followerId || followerId === 'undefined' || !mongoose.Types.ObjectId.isValid(followerId)) {
        return res.status(200).json({ isFollowing: false });
      }
      if (!followingId || followingId === 'undefined' || !mongoose.Types.ObjectId.isValid(followingId)) {
        return res.status(200).json({ isFollowing: false });
      }

      const follow = await Follow.findOne({ follower: followerId, following: followingId });
      return res.status(200).json({ isFollowing: !!follow });
    } catch (e) {
      console.error("Lỗi API follow-status:", e.message);

      return res.status(200).json({ isFollowing: false });
    }
  });

  // ------------------------------------------


  // ---------- Ví: giao dịch, rút tiền, PIN ----------
  router.get('/api/users/:userId/transactions', protectUserOrWallet, async (req, res) => {
    try {
      if (String(req.user._id) !== String(req.params.userId) && req.user.role !== 'Admin') {
        return res.status(403).json({ message: 'Bạn không thể xem lịch sử giao dịch của người khác' });
      }
      const trans = await Transaction.find({ user: req.params.userId }).sort({ createdAt: -1 }).limit(500);
      res.json(trans);
    } catch (error) { res.status(500).json({ message: 'Lỗi lấy lịch sử' }); }
  });

  router.post('/api/users/:userId/withdraw', protectUserOrWallet, async (req, res) => {
    try {
      if (String(req.user._id) !== String(req.params.userId)) {
        return res.status(403).json({ message: 'Bạn không thể rút tiền từ ví của người khác' });
      }
      const { amount, pin, bankName, bankAccount } = req.body || {};
      const result = await walletService.requestWithdrawal({
        userId: req.user._id, amount, pin, bankName, bankAccount
      });

      try {
        await sendNotification(req.user._id, '🏦 Đã tạo lệnh rút tiền!',
          `Lệnh rút ${result.amount.toLocaleString('vi-VN')}đ về tài khoản ${result.bankName} đang được xử lý. Tiền sẽ về trong 2-4 tiếng nữa nhé.`,
          'PAYMENT', '/haipay');
        await sendAdminNotification(
          '💸 Yêu cầu rút tiền mới!',
          `Khách hàng ${req.user.name} vừa yêu cầu rút ${result.amount.toLocaleString('vi-VN')}đ. Bác mau vào kiểm tra và chuyển khoản nhé!`,
          '/admin/withdrawals',
          'WITHDRAWAL'
        );
      } catch (notifyErr) {
        console.warn('Withdraw notification warning:', notifyErr.message);
      }

      res.status(200).json({ message: 'Tạo lệnh rút tiền thành công!', user: sanitizeUser(result.user) });
    } catch (error) {
      if (error instanceof walletService.WalletError) {
        return res.status(error.status).json({ message: error.message, code: error.code });
      }
      res.status(500).json({ message: 'Lỗi hệ thống khi rút tiền' });
    }
  });

  router.put('/api/users/:userId/wallet-pin', protectUserOrWallet, async (req, res) => {
    try {
      if (String(req.user._id) !== String(req.params.userId)) {
        return res.status(403).json({ message: 'Không thể đổi mã PIN của người khác' });
      }
      await walletService.setWalletPin(req.user._id, { pin: req.body?.pin, currentPin: req.body?.currentPin });
      res.json({ message: 'Đã lưu mã PIN ví' });
    } catch (error) {
      if (error instanceof walletService.WalletError) {
        return res.status(error.status).json({ message: error.message, code: error.code });
      }
      res.status(500).json({ message: 'Lỗi hệ thống khi lưu mã PIN' });
    }
  });

  // ---------- Theo dõi ----------
  router.post('/api/users/follow', protectStrict, async (req, res) => {
    try {
      // C1: người theo dõi lấy từ token
      const followerId = String(req.user._id);
      const followingId = String((req.body && req.body.followingId) || '');
      if (!mongoose.Types.ObjectId.isValid(followingId)) return res.status(400).json({ message: 'Người dùng không hợp lệ' });
      if (followerId === followingId) return res.status(400).json({ message: "Không thể tự theo dõi chính mình!" });

      const existingFollow = await Follow.findOne({ follower: followerId, following: followingId });

      if (existingFollow) {
        await Follow.findByIdAndDelete(existingFollow._id);
        return res.json({ message: "Đã bỏ theo dõi", isFollowing: false });
      } else {
        await Follow.create({ follower: followerId, following: followingId });

        await sendNotification(followingId, '👤 Có người theo dõi mới!',
          'Một người dùng vừa bắt đầu theo dõi bạn.', 'SYSTEM', `/public-profile/${followerId}`);
        return res.json({ message: "Đã theo dõi", isFollowing: true });
      }
    } catch (e) { res.status(500).json({ error: "Lỗi hệ thống" }); }
  });

  router.get('/api/users/:userId/follow-list', protectStrict, requireSelfParam('userId'), async (req, res) => {
    try {
      const { type } = req.query;
      const { userId } = req.params;

      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(200).json([]);
      }

      let list = [];
      if (type === 'followers') {
        list = await mongoose.models.Follow.find({ following: userId }).populate('follower', 'name avatar');
      } else {
        list = await mongoose.models.Follow.find({ follower: userId }).populate('following', 'name avatar');
      }


      list = list.filter(item => item.follower && item.following);

      res.status(200).json(list);
    } catch (e) {
      console.error("Lỗi get follow list:", e.message);

      res.status(200).json([]);
    }
  });

  // ---------- Hồ sơ ----------
  // A6: chính chủ / Admin -> hồ sơ đầy đủ (đã làm sạch); người khác -> hồ sơ công khai
  router.get('/api/users/:id', optionalUserOrWallet, async (req, res) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(404).json({ message: 'Không tìm thấy user' });
      const isSelf = req.user && String(req.user._id) === String(req.params.id);
      const isAdminViewer = req.user && req.user.role === 'Admin';
      const user = await User.findById(req.params.id).select(isSelf || isAdminViewer ? '+walletPin' : '');
      if (!user) return res.status(404).json({ message: 'Không tìm thấy user' });
      res.status(200).json(isSelf || isAdminViewer ? sanitizeUser(user) : publicUser(user));
    } catch (err) { res.status(500).json({ message: 'Lỗi server' }); }
  });

  return router;
};
