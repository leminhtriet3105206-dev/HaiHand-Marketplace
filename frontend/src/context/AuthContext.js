// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// Trạng thái đăng nhập dùng chung (user, token, đăng nhập/đăng xuất).
// ============================================================================
import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import axiosClient from '../api/axiosClient';

const AuthContext = createContext(null);

const getStoredUser = () => {
  try {
    const stored = localStorage.getItem('user');
    if (!stored || stored === 'undefined') return null;
    return JSON.parse(stored);
  } catch {
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => getStoredUser());

  // Re-fetch the latest user data from the API and update localStorage + state
  const refreshProfile = useCallback(async () => {
    const stored = getStoredUser();
    if (!stored?._id) {
      setUser(null);
      return;
    }
    if (!stored.token) {
      setUser(stored);
      return;
    }
    try {
      // A6: hồ sơ đầy đủ chỉ lấy theo token của chính mình
      const { data } = await axiosClient.get('/api/users/profile');
      if (data) {
        const merged = { ...stored, ...data, token: data.token || stored.token };
        localStorage.setItem('user', JSON.stringify(merged));
        setUser(merged);
      }
    } catch {
      // Fallback: keep the stored user as-is
      setUser(stored);
    }
  }, []);

  // Sync state whenever another part of the app updates localStorage
  useEffect(() => {
    const handleUserUpdated = () => {
      setUser(getStoredUser());
    };

    window.addEventListener('userUpdated', handleUserUpdated);
    return () => window.removeEventListener('userUpdated', handleUserUpdated);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('user');
    setUser(null);
    window.dispatchEvent(new Event('userUpdated'));
  }, []);

  return (
    <AuthContext.Provider value={{ user, setUser, refreshProfile, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
};

export default AuthContext;
