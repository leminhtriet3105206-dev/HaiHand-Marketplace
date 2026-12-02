// ============================================================================
// Cụm chức năng: Hạ tầng dùng chung
// Làm sạch dữ liệu đầu vào (chống NoSQL injection, ReDoS).
// ============================================================================
/**
 * Middleware & helpers kiểm tra, làm sạch dữ liệu đầu vào (chống NoSQL injection & ReDoS).
 */

function stripDangerousKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stripDangerousKeys);
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const clean = {};
    for (const key of Object.keys(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = stripDangerousKeys(value[key]);
    }
    return clean;
  }
  return value;
}

function mongoSanitizeMiddleware(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = stripDangerousKeys(req.body);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = stripDangerousKeys(req.params);
  }
  if (req.query && typeof req.query === 'object') {
    // Express 5: req.query là getter (parse lại mỗi lần đọc) nên phải ghi đè bằng bản đã làm sạch
    const cleanQuery = {};
    for (const key of Object.keys(req.query)) {
      if (key.startsWith('$') || key.includes('.')) continue;
      const v = req.query[key];
      cleanQuery[key] = v && typeof v === 'object' ? stripDangerousKeys(v) : v;
    }
    Object.defineProperty(req, 'query', { value: cleanQuery, writable: true, configurable: true, enumerable: true });
  }
  next();
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = {
  mongoSanitizeMiddleware,
  escapeRegex,
  stripDangerousKeys
};
