// ============================================================================
// Cụm chức năng: Quản trị (admin)
// Middleware quyền admin (session hoặc JWT) và kiểm tra chính chủ theo tham số URL.
// ============================================================================
// R5 (RESTRUCTURE): middleware quyền admin / chính chủ, dời nguyên văn từ backend/app.js.
const { verifyAdminBearer } = require('./auth');

const requireAdmin = (req, res, next) => {
  if (req.session?.user?.role === 'Admin' && req.session.user.status !== 'locked' && !req.session.user.isBanned) {
    return next();
  }
  if (req.session?.adminId) return next();

  // Support Bearer JWT for API endpoints (C6: role từ DB + tokenVersion)
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return verifyAdminBearer(authHeader.split(' ')[1])
      .then((result) => {
        // Giữ contract cũ của requireAdmin: mọi Bearer không hợp lệ -> 401
        if (!result.user) return res.status(401).json({ message: 'Truy cập bị từ chối' });
        req.adminId = result.user._id;
        req.adminUser = result.user;
        return next();
      })
      .catch(() => res.status(500).json({ message: 'Lỗi xác thực quản trị' }));
  }

  if (req.originalUrl && req.originalUrl.startsWith('/api/')) {
    return res.status(401).json({ message: 'Truy cập bị từ chối' });
  }
  res.redirect('/login');
};

// Middleware xác thực JWT cho Admin
// C6: role lấy từ DB + so khớp tokenVersion (verifyAdminBearer)
const requireAdminJWT = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Truy cập bị từ chối' });
  }
  try {
    const result = await verifyAdminBearer(authHeader.split(' ')[1]);
    if (!result.user) return res.status(result.status).json({ message: result.message });
    req.adminId = result.user._id;
    req.adminUser = result.user;
    return next();
  } catch (err) {
    return res.status(500).json({ message: 'Lỗi xác thực quản trị' });
  }
};

// C1: route có :userId trên URL chỉ cho chính chủ hoặc Admin (dùng sau protectStrict)
function requireSelfParam(param) {
  return (req, res, next) => {
    if (req.user && (String(req.user._id) === String(req.params[param]) || req.user.role === 'Admin')) return next();
    return res.status(403).json({ message: 'Bạn không có quyền truy cập dữ liệu của người khác' });
  };
}

module.exports = { requireAdmin, requireAdminJWT, requireSelfParam };
