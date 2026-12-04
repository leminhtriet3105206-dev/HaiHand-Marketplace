// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// Route /login: hiện pop-up đăng nhập nổi trên trang nền (App.js chọn trang nền,
// mặc định là trang chủ khi vào thẳng /login).
// - Đăng nhập xong: về trang đích `state.from` (do RequireAuth truyền) hoặc ở lại trang nền.
// - Đóng pop-up: quay lại trang trước trong lịch sử, hoặc về trang nền nếu vào thẳng /login.
// ============================================================================
import React, { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import LoginModal from '../../components/auth/LoginModal';
import { HOME_LOCATION } from '../../components/auth/loginBackground';

const toPath = (loc) => ({ pathname: loc.pathname || '/', search: loc.search || '', hash: loc.hash || '' });

const LoginPage = ({ backgroundLocation = HOME_LOCATION }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from;

  const handleSuccess = useCallback(() => {
    navigate(toPath(from || backgroundLocation), { replace: true });
  }, [navigate, from, backgroundLocation]);

  const handleClose = useCallback(() => {
    // react-router lưu vị trí trong lịch sử ở history.state.idx; > 0 nghĩa là có trang trước trong app.
    const idx = window.history.state?.idx;
    if (typeof idx === 'number' && idx > 0) navigate(-1);
    else navigate(toPath(backgroundLocation), { replace: true });
  }, [navigate, backgroundLocation]);

  return <LoginModal onClose={handleClose} onSuccess={handleSuccess} />;
};

export default LoginPage;
