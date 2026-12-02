// ============================================================================
// Cụm chức năng: Hạ tầng dùng chung
// Đọc và kiểm tra biến môi trường bắt buộc (secret, VNPay).
// ============================================================================
const crypto = require('crypto');

/**
 * Cấu hình bí mật dùng chung (A8).
 * - Production: thiếu biến bắt buộc -> ném lỗi để server dừng khởi động.
 * - Dev/test: cảnh báo một lần và dùng giá trị ngẫu nhiên theo tiến trình
 *   (không còn chuỗi cố định nằm trong mã nguồn).
 */
const ephemeral = {};

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function readRequired(name) {
  const value = process.env[name];
  if (typeof value === 'string' && value.trim()) return value;
  if (isProduction()) {
    throw new Error(`[config] Thiếu biến môi trường bắt buộc: ${name}`);
  }
  if (!ephemeral[name]) {
    ephemeral[name] = crypto.randomBytes(32).toString('hex');
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`⚠️  [config] Chưa đặt ${name}. Đang dùng giá trị ngẫu nhiên tạm thời (mất khi khởi động lại).`);
    }
  }
  return ephemeral[name];
}

function getJwtSecret() {
  return readRequired('JWT_SECRET');
}

function getSessionSecret() {
  return readRequired('SESSION_SECRET');
}

function getVnpayHashSecret() {
  return readRequired('VNP_HASHSECRET');
}

const REQUIRED_IN_PRODUCTION = ['JWT_SECRET', 'SESSION_SECRET', 'VNP_HASHSECRET', 'VNP_TMNCODE'];

/** Gọi khi khởi động: production thiếu biến -> dừng với thông báo rõ. */
function assertRequiredConfig() {
  if (!isProduction()) return;
  const missing = REQUIRED_IN_PRODUCTION.filter((name) => !(process.env[name] || '').trim());
  if (missing.length) {
    throw new Error(`[config] Thiếu biến môi trường bắt buộc khi chạy production: ${missing.join(', ')}`);
  }
}

module.exports = {
  getJwtSecret,
  getSessionSecret,
  getVnpayHashSecret,
  assertRequiredConfig,
  REQUIRED_IN_PRODUCTION
};
