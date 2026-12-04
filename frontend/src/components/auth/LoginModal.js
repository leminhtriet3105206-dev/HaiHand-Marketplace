// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// Pop-up đăng nhập nổi trên trang hiện tại, nền phía sau được làm mờ.
// Gồm: đăng nhập email/mật khẩu, quên mật khẩu (OTP), link sang đăng ký.
// Đóng bằng nút X, phím Esc hoặc bấm ra nền; khóa cuộn trang khi mở.
// ============================================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { useToast } from '../common/Toast';
import './LoginModal.css';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:4000';
const CLOSE_ANIMATION_MS = 180;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

// Khóa cuộn body, bù độ rộng thanh cuộn để trang nền không bị giật sang ngang.
function useBodyScrollLock() {
  useEffect(() => {
    const { body } = document;
    const prevOverflow = body.style.overflow;
    const prevPadding = body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = 'hidden';
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
    return () => {
      body.style.overflow = prevOverflow;
      body.style.paddingRight = prevPadding;
    };
  }, []);
}

const EyeButton = ({ shown, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={shown ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-stone-500 hover:text-stone-800 rounded-lg"
  >
    {shown ? (
      <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7-.4 1-1.2 2.3-2.4 3.5M6.6 6.6C4.4 8 2.8 10.1 2 12c1 2.5 5 7 10 7 1.6 0 3.1-.4 4.4-1.1" /></svg>
    ) : (
      <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
    )}
  </button>
);

const Label = ({ htmlFor, children }) => (
  <label htmlFor={htmlFor} className="block text-[13px] font-semibold text-stone-600 mb-1.5">{children}</label>
);

/**
 * @param {() => void} onClose   gọi sau khi hiệu ứng đóng chạy xong
 * @param {(user) => void} onSuccess gọi sau khi đăng nhập thành công (đã lưu localStorage)
 */
const LoginModal = ({ onClose, onSuccess }) => {
  const toast = useToast();
  const panelRef = useRef(null);
  const emailRef = useRef(null);
  const closingRef = useRef(false);
  const [isClosing, setIsClosing] = useState(false);

  const [isForgotMode, setIsForgotMode] = useState(false);
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [forgotEmail, setForgotEmail] = useState('');
  const [otpForm, setOtpForm] = useState({ otp: '', newPassword: '' });
  const [isOtpSent, setIsOtpSent] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [showForgotPass, setShowForgotPass] = useState(false);

  useBodyScrollLock();

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setIsClosing(true);
    setTimeout(() => onClose && onClose(), CLOSE_ANIMATION_MS);
  }, [onClose]);

  // Focus ô email khi mở; trả focus về phần tử cũ khi đóng.
  useEffect(() => {
    const previouslyFocused = document.activeElement;
    emailRef.current?.focus();
    return () => {
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
    };
  }, []);

  // Esc để đóng, Tab xoay vòng trong pop-up.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [requestClose]);

  // Chỉ đóng khi cả nhấn và thả chuột đều ở nền (tránh đóng khi bôi đen chữ kéo ra ngoài).
  const downOnOverlay = useRef(false);
  const onOverlayMouseDown = (e) => { downOnOverlay.current = e.target === e.currentTarget; };
  const onOverlayClick = (e) => {
    if (downOnOverlay.current && e.target === e.currentTarget) requestClose();
    downOnOverlay.current = false;
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    try {
      const { data } = await axios.post(`${API_URL}/api/users/login`, loginForm);
      localStorage.setItem('user', JSON.stringify(data));
      window.dispatchEvent(new Event('userUpdated'));
      toast.success('Đăng nhập thành công', `Chào mừng ${data?.name || 'bạn'} quay lại HaiHand!`);
      closingRef.current = true;
      if (onSuccess) onSuccess(data);
    } catch (error) {
      toast.error('Lỗi', '❌ ' + (error.response?.data?.message || 'Đăng nhập thất bại!'));
      setIsLoggingIn(false);
    }
  };

  // Quên mật khẩu: giữ nguyên luồng gửi OTP của trang đăng nhập cũ.
  const handleSendOtp = async (e) => {
    e.preventDefault();
    if (!forgotEmail) return toast.warning('Chú ý', 'Vui lòng nhập Email!');
    setIsLoading(true);
    try {
      const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();
      await axios.post(`${API_URL}/api/users/send-otp`, { email: forgotEmail, generatedOtp });
      const emailParams = {
        service_id: 'service_4q86uoa',
        template_id: 'template_v64f5jg',
        user_id: 'FxVTIoEF4YTi7S87P',
        template_params: { email: forgotEmail, otp: generatedOtp },
      };
      await axios.post('https://api.emailjs.com/api/v1.0/email/send', emailParams);
      toast.info('Thông báo', '📩 Hệ thống HaiHand đã gửi mã xác nhận. Bác check hòm thư nhé!');
      setIsOtpSent(true);
    } catch (error) {
      console.error('LỖI GỬI OTP:', error);
      const detail = error.response?.data || error.message;
      toast.error('Lỗi', '❌ Lỗi hệ thống: ' + (typeof detail === 'string' ? detail : 'Vui lòng thử lại sau!'));
    }
    setIsLoading(false);
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (otpForm.newPassword.length < 6) return toast.error('Lỗi', '❌ Mật khẩu mới phải có ít nhất 6 ký tự!');
    try {
      const { data } = await axios.post(`${API_URL}/api/users/reset-password-otp`, {
        email: forgotEmail,
        otp: otpForm.otp,
        newPassword: otpForm.newPassword,
      });
      toast.success('Thành công', '✅ ' + data.message);
      setIsForgotMode(false);
      setIsOtpSent(false);
      setLoginForm((f) => ({ ...f, email: forgotEmail }));
      setForgotEmail('');
      setOtpForm({ otp: '', newPassword: '' });
    } catch (error) {
      toast.error('Lỗi', '❌ ' + (error.response?.data?.message || 'Mã xác thực không chính xác!'));
    }
  };

  const title = isForgotMode ? 'Lấy lại mật khẩu' : 'Chào mừng trở lại';
  const subtitle = isForgotMode
    ? (isOtpSent ? `Nhập mã 6 số đã gửi tới ${forgotEmail}` : 'Nhập email để nhận mã xác thực (OTP) gồm 6 chữ số.')
    : 'Đăng nhập để mua bán, nhắn tin và theo dõi đơn hàng.';

  const primaryBtn = 'w-full rounded-full bg-[#FACC15] hover:bg-[#EAB308] active:scale-[0.99] text-[#1C1917] font-bold py-3 text-[15px] shadow-sm transition disabled:opacity-60 disabled:cursor-not-allowed';
  const linkBtn = 'w-full text-center text-[13px] font-semibold text-stone-500 hover:text-stone-800 py-2';

  return (
    <div
      className={`hh-login-overlay${isClosing ? ' is-closing' : ''}`}
      onMouseDown={onOverlayMouseDown}
      onClick={onOverlayClick}
      data-testid="login-modal-overlay"
    >
      <div
        ref={panelRef}
        className="hh-login-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hh-login-title"
      >
        <div className="relative bg-[#FACC15] px-6 pt-6 pb-5 text-center">
          <img src="/logo.png" alt="HaiHand" className="h-9 mx-auto object-contain" />
          <button
            type="button"
            onClick={requestClose}
            aria-label="Đóng"
            className="absolute right-3 top-3 w-9 h-9 flex items-center justify-center rounded-full text-[#1C1917] hover:bg-black/10 transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <div className="px-6 sm:px-8 pt-6 pb-7">
          <h2 id="hh-login-title" className="text-[22px] font-extrabold text-[#1C1917] mb-1">{title}</h2>
          <p className="text-[14px] text-stone-500 mb-5">{subtitle}</p>

          {!isForgotMode ? (
            <form onSubmit={handleLogin}>
              <div className="mb-4">
                <Label htmlFor="hh-login-email">Email</Label>
                <input
                  id="hh-login-email"
                  ref={emailRef}
                  type="email"
                  autoComplete="email"
                  className="hh-login-input"
                  placeholder="ban@gmail.com"
                  required
                  value={loginForm.email}
                  onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                />
              </div>
              <div className="mb-5">
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="hh-login-password" className="text-[13px] font-semibold text-stone-600">Mật khẩu</label>
                  <button type="button" className="text-[13px] font-semibold text-amber-600 hover:text-amber-700" onClick={() => setIsForgotMode(true)}>
                    Quên mật khẩu?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="hh-login-password"
                    type={showLoginPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    className="hh-login-input pr-11"
                    required
                    value={loginForm.password}
                    onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                  />
                  <EyeButton shown={showLoginPass} onClick={() => setShowLoginPass((v) => !v)} />
                </div>
              </div>
              <button type="submit" className={primaryBtn} disabled={isLoggingIn}>
                {isLoggingIn ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
              <p className="text-center mt-5 mb-0 text-[14px] text-stone-500">
                Chưa có tài khoản?{' '}
                <Link to="/register" className="font-bold text-[#1C1917] underline decoration-[#FACC15] decoration-2 underline-offset-4 hover:decoration-[#EAB308]">
                  Tham gia HaiHand
                </Link>
              </p>
            </form>
          ) : !isOtpSent ? (
            <form onSubmit={handleSendOtp}>
              <div className="mb-5">
                <Label htmlFor="hh-forgot-email">Email tài khoản</Label>
                <input
                  id="hh-forgot-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  className="hh-login-input"
                  placeholder="ban@gmail.com"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                />
              </div>
              <button type="submit" className={primaryBtn} disabled={isLoading}>
                {isLoading ? 'Đang gửi mã...' : 'Gửi mã OTP'}
              </button>
              <button type="button" onClick={() => setIsForgotMode(false)} className={`${linkBtn} mt-2`}>
                ← Quay lại đăng nhập
              </button>
            </form>
          ) : (
            <form onSubmit={handleResetPassword}>
              <div className="mb-4">
                <Label htmlFor="hh-otp">Mã xác thực OTP</Label>
                <input
                  id="hh-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  className="hh-login-input text-center font-bold text-2xl tracking-[0.5em]"
                  maxLength={6}
                  required
                  value={otpForm.otp}
                  onChange={(e) => setOtpForm({ ...otpForm, otp: e.target.value })}
                />
              </div>
              <div className="mb-5">
                <Label htmlFor="hh-new-password">Mật khẩu mới</Label>
                <div className="relative">
                  <input
                    id="hh-new-password"
                    type={showForgotPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="hh-login-input pr-11"
                    required
                    value={otpForm.newPassword}
                    onChange={(e) => setOtpForm({ ...otpForm, newPassword: e.target.value })}
                  />
                  <EyeButton shown={showForgotPass} onClick={() => setShowForgotPass((v) => !v)} />
                </div>
              </div>
              <button type="submit" className={primaryBtn}>Cập nhật mật khẩu</button>
              <button type="button" onClick={() => setIsOtpSent(false)} className={`${linkBtn} mt-2`}>
                Dùng email khác
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default LoginModal;
