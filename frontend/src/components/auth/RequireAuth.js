// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// Bảo vệ route cần đăng nhập.
// ============================================================================
import React, { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useToast } from '../common/Toast';
import { useIsLoginBackground } from './loginBackground';

/**
 * RequireAuth - bọc route cần đăng nhập.
 * Chưa đăng nhập: báo toast và mở pop-up đăng nhập (/login), nhớ trang đích ở state.from
 * để quay lại sau khi đăng nhập xong.
 */
const RequireAuth = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const inLoginBackground = useIsLoginBackground();

  const user = (() => {
    try {
      const stored = localStorage.getItem('user');
      return stored && stored !== "undefined" ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  })();
  const hasUser = Boolean(user);

  useEffect(() => {
    // Đang là trang nền phía sau pop-up đăng nhập: không chuyển hướng lần nữa.
    if (hasUser || inLoginBackground) return;
    toast.warning('Yêu cầu đăng nhập', 'Vui lòng đăng nhập để sử dụng chức năng này!');
    navigate('/login', { replace: true, state: { from: location } });
  }, [hasUser, inLoginBackground]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!hasUser) return null;

  return children;
};

export default RequireAuth;
