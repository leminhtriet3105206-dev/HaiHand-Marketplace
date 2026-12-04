// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// Chọn trang hiển thị phía sau pop-up đăng nhập (/login) và báo cho các route
// guard biết chúng đang được vẽ làm nền (để không chuyển hướng lần nữa).
// ============================================================================
import { createContext, useContext } from 'react';

// Trang xác thực: không bao giờ dùng làm nền cho pop-up.
const AUTH_PATHS = ['/login', '/register'];

// Trang cần đăng nhập: không vẽ làm nền khi chưa đăng nhập (sẽ trống hoặc lặp chuyển hướng).
const PROTECTED_PREFIXES = [
  '/create-post', '/profile', '/chat', '/inbox', '/favorites', '/orders',
  '/cart', '/checkout', '/edit-post', '/followed', '/seller-channel', '/haipay/dashboard',
];

export const HOME_LOCATION = { pathname: '/', search: '', hash: '', state: null, key: 'login-home' };

const matchesPrefix = (pathname, prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Trang có được dùng làm nền cho pop-up đăng nhập không. */
export function canBeLoginBackground(pathname) {
  if (!pathname) return false;
  if (AUTH_PATHS.includes(pathname)) return false;
  return !PROTECTED_PREFIXES.some((p) => matchesPrefix(pathname, p));
}

/**
 * Chọn nền cho /login.
 * 1. state.backgroundLocation (nút Đăng nhập ở header truyền vào).
 * 2. Trang vừa xem gần nhất (bỏ trang đích `from` và trang cần đăng nhập).
 * 3. Trang chủ (vào thẳng /login hoặc tải lại trang).
 */
export function pickLoginBackground(location, recentLocations = []) {
  const state = location?.state || {};
  if (state.backgroundLocation && canBeLoginBackground(state.backgroundLocation.pathname)) {
    return state.backgroundLocation;
  }
  const fromPath = state.from?.pathname;
  for (let i = recentLocations.length - 1; i >= 0; i -= 1) {
    const candidate = recentLocations[i];
    if (candidate.pathname !== fromPath && canBeLoginBackground(candidate.pathname)) return candidate;
  }
  return HOME_LOCATION;
}

/** true khi component đang nằm trong trang nền phía sau pop-up đăng nhập. */
export const LoginBackgroundContext = createContext(false);
export const useIsLoginBackground = () => useContext(LoginBackgroundContext);
