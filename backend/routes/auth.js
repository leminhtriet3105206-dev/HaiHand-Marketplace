// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// API đăng ký, đăng nhập, gửi OTP, quên/đặt lại mật khẩu (/api/users/...).
// ============================================================================
// R5 (RESTRUCTURE): đăng ký, đăng nhập, OTP, quên/đặt lại mật khẩu.
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const User = require('../models/User');
const { sanitizeUser, signUserToken } = require('../utils/b2c');
const { isHash, verifyPassword, hashPassword } = require('../utils/password');
const { trackServerEvent } = require('../tracking/track');
const { mergeUserIdentity } = require('../services/behaviorAnalysisService');

const otpService = require('../utils/otpService');

const RESET_OTP_GENERIC_MESSAGE = 'Nếu email này đã đăng ký, mã OTP đã được gửi đến hộp thư của bạn.';

module.exports = function createAuthRouter() {
  const router = express.Router();

  // ---------- Quên mật khẩu / OTP ----------
  router.post('/api/users/forgot-password', async (req, res) => {
    res.status(410).json({ message: 'Vui lòng đặt lại mật khẩu bằng mã OTP.' });
  });

  // ---------- Đăng nhập / đăng ký ----------
  router.post('/api/users/login', async (req, res) => {
    try {
      const { email, password, anonymousId } = req.body;
      const user = await User.findOne({ email: String(email || '').trim().toLowerCase() }).select('+password');
      if (!user || !(await verifyPassword(String(password || ''), user.password))) return res.status(401).json({ message: 'Sai email hoặc mật khẩu' });
      if (user.status === 'locked' || user.isBanned) {
        return res.status(403).json({ message: 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ ban quản trị để được hỗ trợ.' });
      }
      if (!isHash(user.password)) {
        user.password = await hashPassword(password);
        await user.save();
      }
      const safe = sanitizeUser(user);
      const token = signUserToken(user);

      // Merge anonymous browsing events if anonymousId was passed
      if (anonymousId && typeof anonymousId === 'string') {
        setImmediate(() => {
          mergeUserIdentity(anonymousId, user._id).catch((e) => console.warn('Login merge warning:', e.message));
        });
      }

      res.status(200).json({ ...safe, token });
    } catch (err) {
      res.status(500).json({ message: 'Lỗi server khi đăng nhập: ' + err.message });
    }
  });

  router.post('/api/users/register', async (req, res) => {
    try {
      // 1. Strict Input Sanitization: Whitelist ONLY safe fields
      const { name, phone, address, email, password } = req.body;
      if (!name || !email || !password) return res.status(400).json({ message: 'Điền đủ Họ tên, Email, Mật khẩu!' });

      // 2. Privilege Escalation Guard: Reject any attempt to pass Admin roles or privileges
      const requestedRole = req.body.role || req.body.roles;
      if (requestedRole && /(admin|quản trị|root|superuser)/i.test(String(requestedRole))) {
        return res.status(403).json({ message: 'Không được phép chỉ định vai trò Quản trị viên!' });
      }

      const cleanEmail = email.trim().toLowerCase();
      const existingUser = await User.findOne({ email: cleanEmail });
      if (existingUser) return res.status(400).json({ message: 'Email này đã được sử dụng!' });

      // 3. Force default safe role ('Khách hàng') and reset seller flags
      const newUser = new User({
        name: name.trim(),
        email: cleanEmail,
        password: await hashPassword(password),
        phone: phone ? phone.trim() : '',
        address: address ? address.trim() : '',
        role: 'Khách hàng', // Strictly forced safe default
        sellerStatus: 'none',
        isSeller: false
      });
      await newUser.save();

      trackServerEvent('signup', {
        userId: newUser._id,
        sessionId: req.headers['x-hh-sid'],
        anonymousId: req.headers['x-hh-aid'],
        props: { method: 'email' }
      });

      // Merge anonymous browsing events if anonymousId was passed
      if (req.body.anonymousId && typeof req.body.anonymousId === 'string') {
        setImmediate(() => {
          mergeUserIdentity(req.body.anonymousId, newUser._id).catch((e) => console.warn('Register merge warning:', e.message));
        });
      }

      const safe = sanitizeUser(newUser);
      res.status(201).json({ message: 'Đăng ký thành công', user: { ...safe, token: signUserToken(newUser) } });
    } catch (error) { res.status(500).json({ message: 'Lỗi server khi đăng ký' }); }
  });

  // ---------- Quên mật khẩu / OTP ----------
  // A9: dùng otpService (cooldown 60s, đếm sai nguyên tử); không tiết lộ email có tồn tại hay không
  router.post('/api/users/send-otp', async (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ message: 'Vui lòng cung cấp email hợp lệ!' });
      }
      const user = await User.findOne({ email }).select('_id isDeleted');
      if (user && !user.isDeleted) {
        try {
          await otpService.createAndSaveOtp(email, 'RESET_PASSWORD');
        } catch (otpErr) {
          // Đang trong thời gian chờ 60s: vẫn trả thông báo chung để không lộ email đã đăng ký
          if (otpErr.statusCode !== 429) throw otpErr;
        }
      }
      res.json({ success: true, message: RESET_OTP_GENERIC_MESSAGE });
    } catch (err) {
      console.error('Lỗi khi gửi OTP đặt lại mật khẩu:', err.message);
      res.status(500).json({ message: 'Lỗi máy chủ khi gửi OTP!' });
    }
  });

  router.post('/api/users/reset-password-otp', async (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const otp = typeof req.body?.otp === 'string' || typeof req.body?.otp === 'number' ? String(req.body.otp).trim() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (!email || !otp || !newPassword) {
        return res.status(400).json({ message: 'Vui lòng cung cấp đầy đủ email, mã OTP và mật khẩu mới!' });
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        return res.status(400).json({ message: 'Mật khẩu mới phải có từ 6 đến 128 ký tự' });
      }

      const result = await otpService.verifyOtp(email, otp, 'RESET_PASSWORD');
      if (!result.valid) {
        return res.status(400).json({ message: result.message || 'Mã OTP không chính xác hoặc đã hết hạn!' });
      }

      // Băm mật khẩu mới + tăng tokenVersion để thu hồi mọi phiên đăng nhập cũ
      const updated = await User.findOneAndUpdate(
        { email },
        { $set: { password: await hashPassword(newPassword) }, $inc: { tokenVersion: 1 } },
        { new: true }
      );
      if (!updated) {
        return res.status(400).json({ message: 'Mã OTP không chính xác hoặc đã hết hạn!' });
      }

      res.json({ success: true, message: 'Đổi mật khẩu thành công! Vui lòng đăng nhập lại.' });
    } catch (err) {
      console.error('Lỗi khi đặt lại mật khẩu bằng OTP:', err.message);
      res.status(500).json({ message: 'Lỗi hệ thống khi đặt lại mật khẩu!' });
    }
  });

  return router;
};
