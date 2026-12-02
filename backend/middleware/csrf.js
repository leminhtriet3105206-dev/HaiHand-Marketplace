// ============================================================================
// Cụm chức năng: Hạ tầng dùng chung
// Chống CSRF cho trang admin dùng session (cookie XSRF_TOKEN).
// ============================================================================
/**
 * C2 – Chống CSRF cho trang quản trị dùng session cookie (double-submit cookie).
 *
 * - issueCsrfCookie: cấp cookie XSRF_TOKEN (JS đọc được) nếu chưa có hoặc sai định dạng.
 * - requireCsrf: với POST/PUT/PATCH/DELETE đang dựa vào session (không có Bearer JWT),
 *   bắt buộc gửi lại token qua header X-XSRF-TOKEN / X-CSRF-Token, hoặc field _csrf
 *   (body, hoặc query cho form multipart vì multer chưa parse body lúc này).
 * Request dùng Bearer JWT hoặc không có session thì không mang quyền ngầm qua cookie -> bỏ qua.
 */
const crypto = require('crypto');

const COOKIE = 'XSRF_TOKEN';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const TOKEN_RE = /^[a-f0-9]{48}$/;

function readCookie(req, name) {
  const raw = req.headers && req.headers.cookie;
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try { return decodeURIComponent(part.slice(idx + 1).trim()); } catch { return ''; }
    }
  }
  return '';
}

function issueCsrfCookie({ secure = false } = {}) {
  return (req, res, next) => {
    let token = readCookie(req, COOKIE);
    if (!TOKEN_RE.test(token)) {
      token = crypto.randomBytes(24).toString('hex');
      res.cookie(COOKIE, token, { httpOnly: false, sameSite: 'strict', secure, path: '/' });
    }
    req.csrfToken = token;
    res.locals.csrfToken = token;
    next();
  };
}

function sameToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function requireCsrf({ exempt = [] } = {}) {
  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) return next();
    const hasSession = Boolean(req.session && (req.session.user || req.session.adminId));
    if (!hasSession) return next();
    if (exempt.some((p) => (p instanceof RegExp ? p.test(req.path) : req.path === p))) return next();

    const cookieToken = readCookie(req, COOKIE);
    const sent = req.headers['x-xsrf-token'] || req.headers['x-csrf-token']
      || (req.body && req.body._csrf) || (req.query && req.query._csrf) || '';
    if (TOKEN_RE.test(cookieToken) && sameToken(String(sent), cookieToken)) return next();

    const wantsJson = req.originalUrl.startsWith('/api/') || req.xhr
      || String(req.headers.accept || '').includes('application/json');
    if (wantsJson) return res.status(403).json({ success: false, message: 'CSRF token không hợp lệ', code: 'CSRF_INVALID' });
    return res.status(403).send('CSRF token không hợp lệ. Vui lòng tải lại trang và thử lại.');
  };
}

module.exports = { issueCsrfCookie, requireCsrf, readCookie, CSRF_COOKIE: COOKIE };
