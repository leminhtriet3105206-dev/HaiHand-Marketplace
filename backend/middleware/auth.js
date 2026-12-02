// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// Middleware xác thực JWT: protect, protectStrict, optionalJwtAuth, isSeller, xác thực admin bằng Bearer.
// ============================================================================
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { JWT_SECRET } = require('../utils/b2c');

function isWalletToken(decoded) {
  return Boolean(decoded) && (decoded.sessionType === 'HAIPAY_WALLET' || decoded.aud === 'haipay');
}

function createJwtGuard({ allowWalletToken = false } = {}) {
  return async function jwtGuard(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập (thiếu token xác thực)' });
    }

    const rawToken = authHeader.split(' ')[1];
    if (!rawToken || rawToken === 'undefined' || rawToken === 'null') {
      return res.status(401).json({ message: 'Token xác thực không hợp lệ' });
    }

    let decoded;
    try {
      decoded = jwt.verify(rawToken, JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ message: 'Token không hợp lệ hoặc đã hết hạn' });
    }

    if (decoded.type === 'refresh') {
      return res.status(401).json({ message: 'Không thể sử dụng refresh token cho API này' });
    }

    if (!allowWalletToken && isWalletToken(decoded)) {
      return res.status(401).json({ message: 'Phiên Ví HaiPay không dùng được cho API này, vui lòng đăng nhập HaiHand' });
    }

    const userId = decoded.id || decoded._id;
    if (!userId) {
      return res.status(401).json({ message: 'Token không chứa thông tin người dùng' });
    }

    const user = await User.findById(userId).select('-password');
    if (!user) {
      return res.status(401).json({ message: 'Không tìm thấy người dùng' });
    }

    if (user.isDeleted) {
      return res.status(403).json({ message: 'Tài khoản đã bị xóa' });
    }

    const isLocked = user.isBanned || (user.status === 'locked' && (!user.lockedUntil || new Date(user.lockedUntil) > new Date()));
    if (isLocked) {
      return res.status(403).json({ message: 'Tài khoản của bạn đã bị khóa' });
    }

    // Token cũ không có `tv` được coi là phiên bản 0, nên bị thu hồi ngay khi tokenVersion tăng
    if (!tokenVersionMatches(decoded, user)) {
      return res.status(401).json({ message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại' });
    }

    req.user = user;
    req.tokenPayload = decoded;
    return next();
  } catch (err) {
    return res.status(500).json({ message: 'Lỗi xác thực người dùng' });
  }
  };
}

/**
 * Strict JWT-only authentication middleware.
 * - Chỉ chấp nhận `Authorization: Bearer <token>`, KHÔNG fallback sang header/body/query userId.
 * - Từ chối token Ví HaiPay, tài khoản bị khóa/ban/xóa mềm hoặc tokenVersion không khớp.
 */
const protectStrict = createJwtGuard({ allowWalletToken: false });

/**
 * A1: `protect` giữ tên cũ để không vỡ import, nhưng giờ chính là `protectStrict`
 * (không còn fallback header `userid` / body.userId / query.userId).
 */
const protect = protectStrict;

/** Như protectStrict nhưng nhận cả token Ví HaiPay (dùng cho API ví: rút tiền, lịch sử giao dịch). */
const protectUserOrWallet = createJwtGuard({ allowWalletToken: true });

function isSeller(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ message: 'Vui lòng đăng nhập' });
  }
  if (req.user.isSeller === true && req.user.sellerStatus === 'approved') {
    return next();
  }
  return res.status(403).json({ message: 'Bạn cần được Admin duyệt Seller Registration để vào Kênh Người Bán.' });
}

/** Phiên bản token trong JWT; token cũ không có `tv` coi là 0. */
function tokenVersionMatches(decoded, user) {
  const tokenTv = typeof decoded.tv === 'number' ? decoded.tv : 0;
  return typeof user.tokenVersion !== 'number' || tokenTv === user.tokenVersion;
}

/**
 * C6: xác minh JWT admin theo DB: role Admin lấy từ DB (không tin claim), tài khoản không khóa/xóa,
 * tokenVersion khớp. Trả { user, decoded } hoặc { status, message }.
 */
async function verifyAdminBearer(rawToken) {
  let decoded;
  try {
    decoded = jwt.verify(rawToken, JWT_SECRET);
  } catch (e) {
    return { status: 401, message: 'Token không hợp lệ hoặc đã hết hạn' };
  }
  if (decoded.type === 'refresh' || isWalletToken(decoded)) return { status: 401, message: 'Token không hợp lệ cho trang quản trị' };
  const userId = decoded.id || decoded._id;
  if (!userId) return { status: 401, message: 'Token không chứa thông tin người dùng' };
  const user = await User.findById(String(userId)).select('-password');
  if (!user) return { status: 401, message: 'Không tìm thấy người dùng' };
  if (!tokenVersionMatches(decoded, user)) return { status: 401, message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại' };
  if (user.isDeleted || user.isBanned || user.status === 'locked') return { status: 403, message: 'Tài khoản quản trị đã bị khóa' };
  if (user.role !== 'Admin') return { status: 403, message: 'Bạn không có quyền quản trị' };
  return { user, decoded };
}

async function isAdmin(req, res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const result = await verifyAdminBearer(authHeader.split(' ')[1]);
      if (!result.user) return res.status(result.status).json({ message: result.message });
      req.adminId = result.user._id;
      req.adminUser = result.user;
      return next();
    } catch (e) {
      return res.status(500).json({ message: 'Lỗi xác thực quản trị' });
    }
  }

  if (req.user && req.user.role === 'Admin') {
    req.adminId = req.user._id;
    return next();
  }

  if (req.session && req.session.adminId) {
    req.adminId = req.session.adminId;
    return next();
  }

  return res.status(403).json({ message: 'Bạn không có quyền quản trị' });
}

/**
 * Optional JWT-only authentication middleware (Product Analytics).
 * - Chỉ đọc `Authorization: Bearer <token>` (hoặc `req.body.auth` nếu gửi qua sendBeacon/fallback).
 * - KHÔNG bao giờ đọc header `userid`, `req.body.userId` hoặc `req.query.userId`.
 */
function createOptionalJwt({ allowWalletToken = false } = {}) {
  return async function optionalJwt(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    let rawToken = null;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.split(' ')[1];
    } else if (typeof req.body?.auth === 'string' && req.body.auth.trim()) {
      rawToken = req.body.auth.trim();
    }

    if (!rawToken || rawToken === 'undefined' || rawToken === 'null') {
      return next();
    }

    const decoded = jwt.verify(rawToken, JWT_SECRET);
    if (decoded.type === 'refresh') return next();
    if (!allowWalletToken && isWalletToken(decoded)) return next();
    const userId = decoded.id || decoded._id;
    if (!userId) return next();

    const user = await User.findById(userId).select('-password');
    if (user && !user.isDeleted && !user.isBanned) {
      req.user = user;
      req.tokenPayload = decoded;
    }
  } catch {
    // Ignore invalid/expired token for optional auth
  }
  return next();
  };
}

const optionalJwtAuth = createOptionalJwt({ allowWalletToken: false });
/** Như optionalJwtAuth nhưng chấp nhận cả token Ví HaiPay (trang ví đọc hồ sơ chính chủ). */
const optionalUserOrWallet = createOptionalJwt({ allowWalletToken: true });

module.exports = { protect, protectStrict, protectUserOrWallet, isWalletToken, optionalJwtAuth, optionalUserOrWallet, isSeller, isAdmin, verifyAdminBearer, tokenVersionMatches };
