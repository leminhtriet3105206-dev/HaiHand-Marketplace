/**
 * A8 – Không còn secret mặc định trong mã nguồn.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function withEnv(patch, fn) {
  const saved = { ...process.env };
  Object.assign(process.env, patch);
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete process.env[k];
  try {
    jest.resetModules();
    return fn();
  } finally {
    process.env = saved;
    jest.resetModules();
  }
}

describe('A8 – secrets', () => {
  test('production thiếu JWT_SECRET -> dừng khởi động', () => {
    withEnv({ NODE_ENV: 'production', JWT_SECRET: undefined }, () => {
      expect(() => require('../../utils/b2c')).toThrow(/JWT_SECRET/);
    });
  });

  test('production thiếu biến bắt buộc -> assertRequiredConfig ném lỗi liệt kê đủ biến', () => {
    withEnv({ NODE_ENV: 'production', JWT_SECRET: 'x', SESSION_SECRET: undefined, VNP_HASHSECRET: undefined, VNP_TMNCODE: undefined }, () => {
      const { assertRequiredConfig } = require('../../utils/config');
      expect(() => assertRequiredConfig()).toThrow(/SESSION_SECRET, VNP_HASHSECRET, VNP_TMNCODE/);
    });
  });

  test('dev không đặt JWT_SECRET -> không dùng chuỗi "secret123"', () => {
    withEnv({ NODE_ENV: 'test', JWT_SECRET: undefined }, () => {
      const { JWT_SECRET } = require('../../utils/b2c');
      expect(JWT_SECRET).not.toBe('secret123');
      expect(JWT_SECRET.length).toBeGreaterThanOrEqual(32);
    });
  });

  test('mã nguồn backend/admin không còn secret cố định', () => {
    const files = ['server.js', 'app.js', 'utils/b2c.js', 'utils/vnpay.js'].map((f) => path.join(ROOT, f));
    files.push(path.join(ROOT, '..', 'admin', 'app.js'));
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src).not.toMatch(/secret123|khoa-bi-mat-haihand|secret-key-vip-pro|BBZJECZFZLUQSVOBCVTQSPDPYQZKGUEB/);
    }
  });
});
