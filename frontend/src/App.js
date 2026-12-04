// ============================================================================
// Cụm chức năng: Hạ tầng dùng chung
// Khai báo toàn bộ route của web, provider (Auth, Socket) và widget dùng chung.
// ============================================================================
import React, { useEffect, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ToastProvider } from './components/common/Toast';
import { ConfirmProvider } from './components/common/ConfirmModal';
import RequireAuth from './components/auth/RequireAuth';
import { LoginBackgroundContext, canBeLoginBackground, pickLoginBackground } from './components/auth/loginBackground';

import HomePage from './pages/buyer/HomePage';
import LoginPage from './pages/auth/LoginPage';
import RegisterPage from './pages/auth/RegisterPage'; 
import CreatePostPage from './pages/buyer/CreatePostPage';
import ProductDetailPage from './pages/buyer/ProductDetailPage';
import ProfilePage from './pages/buyer/ProfilePage';
import ChatPage from './pages/buyer/ChatPage'; 
import InboxPage from './pages/buyer/InboxPage'; 
import FavoritesPage from './pages/buyer/FavoritesPage';
import OrderReviewPage from './pages/buyer/OrderReviewPage';
import CartPage from './pages/buyer/CartPage';
import CheckoutPage from './pages/checkout/CheckoutPage';
import EditPostPage from './pages/buyer/EditPostPage';
import HaiPayReturn from './pages/haipay/HaiPayReturn';
import HaiPayLayout from './pages/haipay/HaiPayLayout';
import HaiPayDashboard from './pages/haipay/HaiPayDashboard';
import HaiPayLogin from './pages/haipay/HaiPayLogin';
import HaiPayRegister from './pages/haipay/HaiPayRegister';
import HaiPayAuthGuard from './pages/haipay/HaiPayAuthGuard';
import PublicProfile from './pages/buyer/PublicProfile';
import FollowPage from './pages/buyer/FollowPage';
import ProductListPage from './pages/buyer/ProductListPage';
import ImageSearchPage from './pages/buyer/ImageSearchPage';
import FloatingAIChat from './components/layout/FloatingAIChat';


// Seller Channel Components
import SellerRegistration from './pages/seller/SellerRegistration';
import SellerProtectedRoute from './components/auth/SellerProtectedRoute';
import SellerLayout from './pages/seller/SellerLayout';
import SellerDashboard from './pages/seller/SellerDashboard';
import SellerProducts from './pages/seller/SellerProducts';
import SellerAddEditProduct from './pages/seller/SellerAddEditProduct';
import SellerOrders from './pages/seller/SellerOrders';
import SellerSettings from './pages/seller/SellerSettings';
import SellerAnalytics from './pages/seller/SellerAnalytics';
import SellerMessages from './pages/seller/SellerMessages';
import ConsentBanner from './analytics/ConsentBanner';
import usePageViews from './analytics/usePageViews';

import TermsPage from './pages/info/TermsPage';
import PrivacyPage from './pages/info/PrivacyPage';
import HelpCenterPage from './pages/info/HelpCenterPage';
import SafeBuyingGuidePage from './pages/info/SafeBuyingGuidePage';
import DisputeResolutionPage from './pages/info/DisputeResolutionPage';
import FAQPage from './pages/info/FAQPage';
import AboutPage from './pages/info/AboutPage';
import CareersPage from './pages/info/CareersPage';
import CommunityStandardsPage from './pages/info/CommunityStandardsPage';
import { AuthProvider } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import EnvironmentalImpactPage from './pages/info/EnvironmentalImpactPage';
import FeeStructurePage from './pages/info/FeeStructurePage';

function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AuthProvider>
          <SocketProvider>
            <Router>
              <div className="App">
              <AppRoutes />
          <FloatingWidgets />
        </div>
        </Router>
          </SocketProvider>
        </AuthProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}

// /login không còn là trang riêng: các route bên dưới được vẽ với "trang nền"
// (trang đang xem trước đó, hoặc trang chủ) và pop-up đăng nhập nổi lên trên.
function AppRoutes() {
  const location = useLocation();
  const recentRef = useRef([]); // 2 trang gần nhất có thể làm nền

  useEffect(() => {
    if (!canBeLoginBackground(location.pathname)) return;
    const recent = recentRef.current;
    if (recent.length && recent[recent.length - 1].key === location.key) return;
    recentRef.current = [...recent, location].slice(-2);
  }, [location]);

  const isLogin = location.pathname === '/login';
  const background = isLogin ? pickLoginBackground(location, recentRef.current) : null;

  return (
    <>
      <LoginBackgroundContext.Provider value={isLogin}>
              <Routes location={background || location}>
                {/* Public routes */}
                {/* Cụm chức năng: Trang chủ */}
                <Route path="/" element={<HomePage />} />
                {/* Cụm chức năng: Xác thực */}
                <Route path="/register" element={<RegisterPage />} />
                {/* Cụm chức năng: Sản phẩm, tìm kiếm bằng ảnh, hồ sơ công khai */}
                <Route path="/post/:id" element={<ProductDetailPage />} />
                <Route path="/products" element={<ProductListPage />} />
                <Route path="/image-search" element={<ImageSearchPage />} />
                <Route path="/public-profile/:userId" element={<PublicProfile />} />
                <Route path="/shop/:userId" element={<PublicProfile />} />
                {/* Cụm chức năng: Trang thông tin & chính sách */}
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/help-center" element={<HelpCenterPage />} />
                <Route path="/safe-buying-guide" element={<SafeBuyingGuidePage />} />
                <Route path="/dispute-resolution" element={<DisputeResolutionPage />} />
                <Route path="/faq" element={<FAQPage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/careers" element={<CareersPage />} />
                <Route path="/community-standards" element={<CommunityStandardsPage />} />
                <Route path="/environmental-impact" element={<EnvironmentalImpactPage />} />
                <Route path="/fee-structure" element={<FeeStructurePage />} />
                {/* Cụm chức năng: Đăng ký người bán */}
                <Route path="/register-seller" element={<SellerRegistration />} />
                <Route path="/seller-register" element={<SellerRegistration />} />
                {/* Cụm chức năng: Kết quả thanh toán VNPay / HaiPay */}
                <Route path="/haipay/return" element={<HaiPayReturn />} />
                <Route path="/payment-result" element={<HaiPayReturn />} />
                <Route path="/haipay-result" element={<HaiPayReturn />} />

                {/* Protected routes - require login */}
                {/* Cụm chức năng: Đăng tin, hồ sơ, tin nhắn, yêu thích, giỏ hàng, thanh toán, theo dõi (cần đăng nhập) */}
                <Route path="/create-post" element={<RequireAuth><CreatePostPage /></RequireAuth>} />
                <Route path="/profile" element={<RequireAuth><ProfilePage /></RequireAuth>} />
                <Route path="/chat" element={<RequireAuth><ChatPage /></RequireAuth>} />
                <Route path="/inbox" element={<RequireAuth><InboxPage /></RequireAuth>} />
                <Route path="/favorites" element={<RequireAuth><FavoritesPage /></RequireAuth>} />
                <Route path="/orders/:orderId/review" element={<RequireAuth><OrderReviewPage /></RequireAuth>} />
                <Route path="/cart" element={<RequireAuth><CartPage /></RequireAuth>} />
                <Route path="/checkout" element={<RequireAuth><CheckoutPage /></RequireAuth>} />
                <Route path="/edit-post/:id" element={<RequireAuth><EditPostPage /></RequireAuth>} />
                <Route path="/followed/followed" element={<RequireAuth><FollowPage /></RequireAuth>} />

                {/* Standalone HaiPay Wallet Module */}
                <Route path="/haipay" element={<HaiPayLayout />}>
                  <Route index element={<Navigate to="/haipay/dashboard" replace />} />
                  <Route path="login" element={<HaiPayLogin />} />
                  <Route path="register" element={<HaiPayRegister />} />
                  <Route path="dashboard" element={
                    <HaiPayAuthGuard>
                      <HaiPayDashboard />
                    </HaiPayAuthGuard>
                  } />
                </Route>

                {/* Dedicated B2C Seller Channel */}
                <Route path="/seller-channel" element={<SellerProtectedRoute />}>
                  <Route element={<SellerLayout />}>
                    <Route index element={<SellerDashboard />} />
                    <Route path="products" element={<SellerProducts />} />
                    <Route path="products/create" element={<SellerAddEditProduct />} />
                    <Route path="products/edit/:id" element={<SellerAddEditProduct />} />
                    <Route path="orders" element={<SellerOrders />} />
                    <Route path="messages" element={<SellerMessages />} />
                    <Route path="analytics" element={<SellerAnalytics />} />
                    <Route path="settings" element={<SellerSettings />} />
                  </Route>
                </Route>

              </Routes>
      </LoginBackgroundContext.Provider>
      {isLogin && <LoginPage backgroundLocation={background} />}
    </>
  );
}

function AnalyticsTrackerMount() {
  usePageViews();
  return <ConsentBanner />;
}

function FloatingWidgets() {
  const { pathname } = useLocation();
  // Pop-up đăng nhập đang mở: ẩn nút chatbot để không đè lên hộp thoại.
  if (pathname.startsWith('/seller-channel/messages') || pathname === '/login') {
    return <AnalyticsTrackerMount />;
  }
  return (
    <>
      <FloatingAIChat />
      <AnalyticsTrackerMount />
    </>
  );
}

export default App;
