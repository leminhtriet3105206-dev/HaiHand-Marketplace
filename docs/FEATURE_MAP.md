# Bản đồ cụm chức năng HaiHand

Mỗi file mã nguồn có khối ghi chú `Cụm chức năng:` ở đầu. Trong các file route có nhiều nhóm, mỗi nhóm được đánh dấu bằng dòng `// ---------- <nhóm> ----------`. Trang này gom lại theo cụm.

Chỉ thêm ghi chú, không đổi code: thứ tự route, test và bản build frontend giữ nguyên.

## Mục lục

- Xác thực & tài khoản
- Người dùng, hồ sơ & theo dõi
- Sản phẩm / bài đăng & danh mục
- Giỏ hàng & yêu thích
- Đặt hàng & đơn hàng
- Ví HaiPay & thanh toán (VNPay)
- Vận chuyển & địa chỉ (GHN)
- Kênh người bán
- Tin nhắn & chat hỗ trợ
- Thông báo
- Đánh giá & báo cáo vi phạm
- Trợ lý AI: chatbot & tìm kiếm bằng ảnh
- Gợi ý sản phẩm & theo dõi hành vi
- Quản trị (admin)
- Hạ tầng dùng chung
- Trang thông tin & chính sách

## Xác thực & tài khoản

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/auth.js` | API đăng ký, đăng nhập, gửi OTP, quên/đặt lại mật khẩu (/api/users/...). |
| `backend/middleware/auth.js` | Middleware xác thực JWT: protect, protectStrict, optionalJwtAuth, isSeller, xác thực admin bằng Bearer. |
| `backend/utils/password.js` | Băm và kiểm tra mật khẩu. |
| `backend/utils/otpService.js` | Tạo, gửi và kiểm tra mã OTP. |
| `backend/utils/firebaseAdmin.js` | Khởi tạo Firebase Admin (xác minh số điện thoại cho HaiPay). |
| `backend/models/OtpToken.js` | Model mã OTP. |

<details><summary>API trong <code>auth.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Quên mật khẩu / OTP | POST | `/api/users/forgot-password` |
| Đăng nhập / đăng ký | POST | `/api/users/login` |
| Đăng nhập / đăng ký | POST | `/api/users/register` |
| Quên mật khẩu / OTP | POST | `/api/users/send-otp` |
| Quên mật khẩu / OTP | POST | `/api/users/reset-password-otp` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/config/firebase.js` | Cấu hình Firebase (xác minh số điện thoại). |
| `frontend/src/context/AuthContext.js` | Trạng thái đăng nhập dùng chung (user, token, đăng nhập/đăng xuất). |
| `frontend/src/components/auth/RequireAuth.js` | Bảo vệ route cần đăng nhập. |
| `frontend/src/pages/auth/LoginPage.js` | Trang đăng nhập. |
| `frontend/src/pages/auth/RegisterPage.js` | Trang đăng ký. |

## Người dùng, hồ sơ & theo dõi

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/users.js` | API người dùng: tìm kiếm, đổi mật khẩu, hồ sơ, hồ sơ công khai, theo dõi, giao dịch ví, rút tiền, PIN ví. |
| `backend/models/User.js` | Model người dùng (người mua, người bán, admin), ví và cài đặt cá nhân. |
| `backend/models/Follow.js` | Model quan hệ theo dõi giữa người dùng. |

<details><summary>API trong <code>users.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Tìm kiếm người dùng | GET | `/api/users/search` |
| Đổi mật khẩu | PUT | `/api/users/change-password/:id` |
| Hồ sơ | GET | `/api/users/profile` |
| Hồ sơ | PUT | `/api/users/profile/:id` |
| Hồ sơ | GET | `/api/users/public-profile/:userId` |
| Theo dõi | GET | `/api/users/follow-status` |
| Ví: giao dịch, rút tiền, PIN | GET | `/api/users/:userId/transactions` |
| Ví: giao dịch, rút tiền, PIN | POST | `/api/users/:userId/withdraw` |
| Ví: giao dịch, rút tiền, PIN | PUT | `/api/users/:userId/wallet-pin` |
| Theo dõi | POST | `/api/users/follow` |
| Theo dõi | GET | `/api/users/:userId/follow-list` |
| Hồ sơ | GET | `/api/users/:id` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/pages/buyer/FollowPage.js` | Danh sách đang theo dõi. |
| `frontend/src/pages/buyer/ProfilePage.js` | Hồ sơ cá nhân: thông tin, đơn mua, ví, đổi mật khẩu. |
| `frontend/src/pages/buyer/PublicProfile.js` | Hồ sơ công khai của người bán/người dùng. |

## Sản phẩm / bài đăng & danh mục

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/posts.js` | API bài đăng/sản phẩm: danh sách, chi tiết, tạo, sửa, xóa; banner trang chủ; danh mục. |
| `backend/utils/productInput.js` | Kiểm tra giá và tồn kho khi tạo/sửa sản phẩm. |
| `backend/utils/productModeration.js` | Trạng thái kiểm duyệt sản phẩm sau khi người bán sửa/ẩn/hiện. |
| `backend/models/Product.js` | Model sản phẩm/bài đăng (Product và Post dùng chung collection). |
| `backend/models/Category.js` | Model danh mục. |
| `backend/models/Banner.js` | Model banner trang chủ. |

<details><summary>API trong <code>posts.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Bài đăng / sản phẩm | DELETE | `/api/posts/:id` |
| Banner trang chủ | GET | `/api/banners` |
| Bài đăng / sản phẩm | GET | `/api/posts` |
| Bài đăng / sản phẩm | GET | `/api/posts/:id` |
| Bài đăng / sản phẩm | PUT | `/api/posts/:id` |
| Bài đăng / sản phẩm | POST | `/api/posts` |
| Bài đăng / sản phẩm | GET | `/api/posts/user/:userId` |
| Danh mục | GET | `/api/categories` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/utils/productMapper.js` | Chuyển dữ liệu sản phẩm từ API sang dạng hiển thị. |
| `frontend/src/components/layout/PostAdFAB.js` | Nút nổi "Đăng tin". |
| `frontend/src/components/product/ProductCard.js` | Thẻ sản phẩm. |
| `frontend/src/components/product/ConditionBadge.js` | Nhãn tình trạng sản phẩm. |
| `frontend/src/pages/buyer/HomePage.js` | Trang chủ: banner, danh mục, sản phẩm, gợi ý. |
| `frontend/src/pages/buyer/ProductListPage.js` | Danh sách sản phẩm có bộ lọc. |
| `frontend/src/pages/buyer/ProductDetailPage.js` | Chi tiết sản phẩm: mua, giỏ hàng, yêu thích, chat, báo cáo, gợi ý. |
| `frontend/src/pages/buyer/CreatePostPage.js` | Đăng tin mới. |
| `frontend/src/pages/buyer/EditPostPage.js` | Sửa tin đã đăng. |

## Giỏ hàng & yêu thích

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/cart.js` | API giỏ hàng của người mua (/api/users/cart). |
| `backend/routes/favorites.js` | API danh sách yêu thích (/api/users/favorites). |

<details><summary>API trong <code>cart.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | GET | `/api/users/cart/:userId` |
|  | DELETE | `/api/users/cart/clear/:userId` |
|  | DELETE | `/api/users/cart/:userId/:postId` |
|  | POST | `/api/users/cart` |

</details>

<details><summary>API trong <code>favorites.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | POST | `/api/users/favorites` |
|  | GET | `/api/users/favorites/:userId` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/pages/buyer/CartPage.js` | Giỏ hàng. |
| `frontend/src/pages/buyer/FavoritesPage.js` | Sản phẩm yêu thích. |

## Đặt hàng & đơn hàng

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/orders.js` | API đơn hàng: đặt hàng theo user, người bán xác nhận, hủy, người mua xác nhận đã nhận, danh sách đơn. |
| `backend/controllers/checkoutController.js` | Xử lý đặt hàng (POST /api/checkout): kiểm tra giỏ, giữ tồn kho, tạo đơn, phiên thanh toán VNPay/HaiPay/COD. |
| `backend/services/orderService.js` | Nghiệp vụ đơn hàng: hủy, chuyển trạng thái, giải ngân escrow cho người bán, hoàn tiền. |
| `backend/utils/fees.js` | Tính phí sàn, hoa hồng và tiền người bán nhận cho đơn hàng. |
| `backend/models/Order.js` | Model đơn hàng (trạng thái, phí, escrow, vận đơn). |

<details><summary>API trong <code>orders.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Đặt hàng | POST | `/api/users/:userId/checkout` |
| Phía người bán: danh sách, xác nhận | GET | `/api/orders/seller/:sellerId` |
| Phía người bán: danh sách, xác nhận | PUT | `/api/orders/:orderId/confirm` |
| Hủy đơn / xác nhận đã nhận | PUT | `/api/orders/:orderId/cancel` |
| Hủy đơn / xác nhận đã nhận | PUT | `/api/orders/:orderId/receive` |
| Danh sách đơn của người mua | GET | `/api/users/:userId/orders` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/components/order/OrderDetailModal.js` | Hộp thoại chi tiết đơn hàng. |
| `frontend/src/pages/checkout/CheckoutPage.jsx` | Thanh toán: địa chỉ, phí ship, phương thức (COD, VNPay, HaiPay), đặt hàng. |

## Ví HaiPay & thanh toán (VNPay)

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/payments.js` | API thanh toán: nạp ví HaiPay qua VNPay, tạo URL VNPay, xác minh kết quả và IPN. |
| `backend/routes/haipay.js` | API ví HaiPay (/api/haipay): OTP, đăng ký, đăng nhập, xác minh Firebase, trạng thái, thông tin ví. |
| `backend/services/walletService.js` | Nghiệp vụ rút tiền ví HaiPay (nguyên tử, idempotent). |
| `backend/utils/vnpay.js` | Ký và kiểm tra chữ ký VNPay. |
| `backend/models/PaymentSession.js` | Model phiên thanh toán VNPay/HaiPay. |
| `backend/models/Transaction.js` | Model giao dịch ví. |

<details><summary>API trong <code>payments.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Nạp ví HaiPay | POST | `/api/haipay/deposit` |
| Nạp ví HaiPay | POST | `/api/haipay/verify` |
| Thanh toán VNPay | POST | `/api/vnpay/create_payment_url` |
| Thanh toán VNPay | POST | `/api/vnpay/verify` |
| Thanh toán VNPay | GET | `/api/vnpay/vnpay_ipn` |

</details>

<details><summary>API trong <code>haipay.js</code> (mount tại <code>/api/haipay</code>)</summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Tài khoản ví: OTP, đăng ký, đăng nhập | POST | `/send-otp` |
| Tài khoản ví: OTP, đăng ký, đăng nhập | POST | `/register` |
| Tài khoản ví: OTP, đăng ký, đăng nhập | POST | `/login` |
| Tài khoản ví: OTP, đăng ký, đăng nhập | POST | `/verify-firebase` |
| Thông tin ví | GET | `/status` |
| Thông tin ví | GET | `/me` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/pages/buyer/PaymentResultPage.js` | Kết quả thanh toán đơn hàng. |
| `frontend/src/pages/haipay/HaiPayPage.js` | Trang ví HaiPay (nạp tiền). |
| `frontend/src/pages/haipay/HaiPayLayout.jsx` | Bố cục khu vực HaiPay. |
| `frontend/src/pages/haipay/HaiPayAuthGuard.jsx` | Bảo vệ trang HaiPay cần đăng nhập ví. |
| `frontend/src/pages/haipay/HaiPayLogin.jsx` | Đăng nhập ví HaiPay. |
| `frontend/src/pages/haipay/HaiPayRegister.jsx` | Đăng ký ví HaiPay. |
| `frontend/src/pages/haipay/HaiPayDashboard.jsx` | Bảng điều khiển ví HaiPay. |
| `frontend/src/pages/haipay/HaiPayReturn.jsx` | Trang VNPay trả về (nạp ví hoặc thanh toán đơn). |
| `frontend/src/pages/haipay/HaiPayResult.js` | Kết quả nạp ví / thanh toán HaiPay. |

## Vận chuyển & địa chỉ (GHN)

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/shipping.js` | API vận chuyển (/api/shipping): nhà vận chuyển, tỉnh/huyện/xã, tính phí. |
| `backend/routes/address.js` | API sổ địa chỉ của người dùng (/api/users/me/addresses và /api/addresses). |
| `backend/routes/webhook.js` | Webhook GHN cập nhật trạng thái vận đơn (/api/webhook/ghn). |
| `backend/controllers/shippingController.js` | Xử lý tạo vận đơn và cập nhật trạng thái giao hàng. |
| `backend/controllers/webhookController.js` | Xử lý webhook GHN: kiểm token, cập nhật trạng thái đơn. |
| `backend/services/shipping/index.js` | Chọn nhà vận chuyển (GHN hoặc mock) theo SHIPPING_PROVIDER. |
| `backend/services/shipping/ghnProvider.js` | Gọi API Giao Hàng Nhanh. |
| `backend/services/shipping/mockProvider.js` | Nhà vận chuyển giả để demo khi chưa có GHN. |
| `backend/services/shipping/vnLocations.js` | Dữ liệu tỉnh/huyện/xã dùng cho nhà vận chuyển giả. |
| `backend/models/schemas/Address.js` | Schema địa chỉ giao hàng (nhúng trong User/Order). |

<details><summary>API trong <code>shipping.js</code> (mount tại <code>/api/shipping</code>)</summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | GET | `/provider` |
|  | GET | `/provinces` |
|  | GET | `/districts` |
|  | GET | `/wards` |
|  | POST | `/calculate` |

</details>

<details><summary>API trong <code>address.js</code> (mount tại <code>/api/users/me/addresses (và /api/addresses)</code>)</summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | GET | `/` |
|  | POST | `/` |
|  | PUT | `/:id` |
|  | PATCH | `/:id/default` |
|  | DELETE | `/:id` |

</details>

<details><summary>API trong <code>webhook.js</code> (mount tại <code>/api/webhook</code>)</summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | POST | `/ghn` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/components/order/OrderTrackingTimeline.jsx` | Dòng thời gian trạng thái giao hàng. |
| `frontend/src/components/order/ShippingDashboard.jsx` | Bảng đối soát vận đơn GHN (mô phỏng). |

## Kênh người bán

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/seller.js` | API kênh người bán: đăng ký bán, duyệt người bán, dashboard, shop, sản phẩm, đơn hàng, giao GHN, trả lời nhanh, thống kê. |

<details><summary>API trong <code>seller.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Đăng ký và duyệt người bán | POST | `/api/users/apply-seller` |
| Đăng ký và duyệt người bán | GET | `/api/admin/seller-applications` |
| Đăng ký và duyệt người bán | PUT | `/api/admin/approve-seller/:id` |
| Đăng ký và duyệt người bán | PUT | `/api/admin/reject-seller/:id` |
| Dashboard và thông tin shop | GET | `/api/seller/dashboard` |
| Dashboard và thông tin shop | GET | `/api/seller/shop` |
| Dashboard và thông tin shop | PUT | `/api/seller/shop` |
| Sản phẩm của shop | GET | `/api/seller/products` |
| Sản phẩm của shop | POST | `/api/seller/products` |
| Sản phẩm của shop | PUT | `/api/seller/products/:id` |
| Sản phẩm của shop | DELETE | `/api/seller/products/:id` |
| Sản phẩm của shop | PATCH | `/api/seller/products/:id/visibility` |
| Đơn hàng và giao hàng GHN | GET | `/api/seller/orders` |
| Đơn hàng và giao hàng GHN | PUT | `/api/seller/orders/:id/status` |
| Đơn hàng và giao hàng GHN | POST | `/api/seller/orders/:id/prepare` |
| Đơn hàng và giao hàng GHN | POST | `/api/seller/orders/:orderId/ship` |
| Thông tin người mua | GET | `/api/seller/buyers/:buyerId/summary` |
| Trả lời nhanh | GET | `/api/seller/quick-replies` |
| Trả lời nhanh | POST | `/api/seller/quick-replies` |
| Trả lời nhanh | PUT | `/api/seller/quick-replies/:replyId` |
| Trả lời nhanh | DELETE | `/api/seller/quick-replies/:replyId` |
| Thống kê | GET | `/api/seller/analytics` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/components/auth/SellerProtectedRoute.js` | Bảo vệ route chỉ dành cho người bán. |
| `frontend/src/pages/seller/SellerRegistration.jsx` | Đăng ký trở thành người bán. |
| `frontend/src/pages/seller/SellerLayout.js` | Bố cục kênh người bán. |
| `frontend/src/pages/seller/SellerDashboard.js` | Tổng quan kênh người bán. |
| `frontend/src/pages/seller/SellerProducts.js` | Quản lý sản phẩm của shop. |
| `frontend/src/pages/seller/SellerAddEditProduct.js` | Thêm/sửa sản phẩm của shop. |
| `frontend/src/pages/seller/SellerOrders.js` | Quản lý đơn hàng của shop, tạo vận đơn GHN. |
| `frontend/src/pages/seller/SellerMessages.js` | Tin nhắn với khách của shop. |
| `frontend/src/pages/seller/SellerAnalytics.js` | Thống kê hiệu quả sản phẩm của shop. |
| `frontend/src/pages/seller/SellerSettings.js` | Cài đặt shop. |

## Tin nhắn & chat hỗ trợ

**Backend**

| File | Vai trò |
|---|---|
| `backend/socket/index.js` | Khởi tạo Socket.IO: xác thực JWT khi kết nối, phòng theo người dùng, sự kiện chat/thông báo realtime. |
| `backend/routes/messages.js` | API tin nhắn người mua - người bán (/api/messages): hội thoại, gửi, chuyển tiếp, chặn, đánh dấu đã đọc. |
| `backend/routes/support.js` | API chat hỗ trợ khách hàng với admin (/api/support). |
| `backend/models/Message.js` | Model tin nhắn. |
| `backend/models/SupportConversation.js` | Model hội thoại hỗ trợ khách hàng. |
| `backend/public/js/admin-support-chat.js` | Script chạy trên trình duyệt cho khung chat hỗ trợ trong trang admin. |

<details><summary>API trong <code>messages.js</code> (mount tại <code>/api/messages</code>)</summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Hội thoại và gửi tin | GET | `/conversations` |
| Hội thoại và gửi tin | GET | `/unread-count` |
| Hội thoại và gửi tin | GET | `/thread/:otherId` |
| Hội thoại và gửi tin | PUT | `/read/:otherId` |
| Hội thoại và gửi tin | POST | `/` |
| Chuyển tiếp tin nhắn | POST | `/:id/forward` |
| Chặn người dùng | POST | `/block/:userId` |
| Chặn người dùng | DELETE | `/block/:userId` |
| Endpoint cũ (giữ để tương thích) | GET | `/conversations/:userId` |
| Endpoint cũ (giữ để tương thích) | GET | `/unread-count/:userId` |
| Endpoint cũ (giữ để tương thích) | PUT | `/mark-read` |
| Endpoint cũ (giữ để tương thích) | GET | `/:user1/:user2` |

</details>

<details><summary>API trong <code>support.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | GET | `/api/support/conversation` |
|  | POST | `/api/support/start` |
|  | POST | `/api/support/messages` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/context/SocketContext.js` | Kết nối Socket.IO dùng chung. |
| `frontend/src/hooks/useChat.js` | Hook chat: tải hội thoại, gửi/nhận tin realtime. |
| `frontend/src/hooks/useUnreadMessages.js` | Hook đếm tin nhắn chưa đọc. |
| `frontend/src/components/chat/ConversationList.jsx` | Danh sách hội thoại. |
| `frontend/src/components/chat/MessageInput.jsx` | Ô nhập và gửi tin nhắn. |
| `frontend/src/components/chat/MessageText.jsx` | Hiển thị nội dung một tin nhắn. |
| `frontend/src/components/chat/MessageThread.jsx` | Khung hiển thị một cuộc trò chuyện. |
| `frontend/src/components/chat/ProductContextCard.jsx` | Thẻ sản phẩm đang được hỏi trong cuộc trò chuyện. |
| `frontend/src/components/layout/FloatingAdminChat.js` | Cửa sổ chat hỗ trợ với admin. |
| `frontend/src/pages/buyer/InboxPage.js` | Hộp thư: danh sách hội thoại. |
| `frontend/src/pages/buyer/ChatPage.js` | Trang trò chuyện với một người. |

## Thông báo

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/notifications.js` | API thông báo của người dùng và admin (/api/notifications). |
| `backend/utils/notificationService.js` | Gửi thông báo cho người dùng và admin qua DB + Socket.IO. |
| `backend/models/Notification.js` | Model thông báo. |
| `backend/models/UserNotification.js` | Model thông báo gửi riêng từng người dùng. |

<details><summary>API trong <code>notifications.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | GET | `/api/notifications` |
|  | PUT | `/api/notifications/:id/read` |
|  | PUT | `/api/notifications/read-all` |
|  | PUT | `/api/notifications/read-by-type` |

</details>

## Đánh giá & báo cáo vi phạm

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/reviews.js` | API đánh giá người bán sau khi nhận hàng (POST /api/reviews). |
| `backend/routes/reports.js` | API báo cáo bài đăng vi phạm (POST /api/reports). |
| `backend/models/Review.js` | Model đánh giá người bán. |
| `backend/models/Report.js` | Model báo cáo vi phạm. |

<details><summary>API trong <code>reviews.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | POST | `/api/reviews` |

</details>

<details><summary>API trong <code>reports.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | POST | `/api/reports` |

</details>

## Trợ lý AI: chatbot & tìm kiếm bằng ảnh

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/chatbot.js` | API trợ lý AI: hỏi đáp tìm sản phẩm và tìm kiếm bằng ảnh. |
| `backend/services/chatbotService.js` | Lõi trợ lý AI: gọi LM Studio, embedding, tìm kiếm vector văn bản và ảnh. |
| `backend/services/imageEmbeddingService.js` | Tạo embedding ảnh (SigLIP) cho tìm kiếm bằng ảnh. |
| `backend/services/imageVectorIndex.js` | Chỉ mục vector ảnh trên MongoDB Atlas: định nghĩa và truy vấn. |

<details><summary>API trong <code>chatbot.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Chatbot hỏi đáp | POST | `/api/chatbot/ask` |
| Tìm kiếm bằng ảnh | POST | `/api/image-search/search` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/components/layout/FloatingAIChat.js` | Cửa sổ trợ lý AI nổi (hỏi đáp, tìm bằng ảnh). |
| `frontend/src/pages/buyer/ImageSearchPage.js` | Tìm kiếm sản phẩm bằng ảnh. |

## Gợi ý sản phẩm & theo dõi hành vi

**Backend**

| File | Vai trò |
|---|---|
| `backend/config/behaviorConfig.js` | Tham số cho engine phân tích hành vi và gợi ý (trọng số sự kiện, half-life, giới hạn). |
| `backend/routes/recommendations.js` | API gợi ý (/api/recommendations): vừa xem, dành cho bạn, tương tự, người khác cũng xem, liên quan. |
| `backend/routes/track.js` | API ghi sự kiện (/api/track): sự kiện hành vi cho gợi ý (UserEvent) và product analytics (analytics_events); gộp danh tính. |
| `backend/services/recommendationService.js` | Tính danh sách gợi ý sản phẩm. |
| `backend/services/behaviorAnalysisService.js` | Phân tích hành vi: hồ sơ sở thích, ma trận đồng xem, bảo trì hằng đêm, gộp danh tính. |
| `backend/middleware/trackAuth.js` | Xác định danh tính an toàn cho tracking và gợi ý (chỉ tin JWT hợp lệ). |
| `backend/tracking/eventSpec.js` | Từ điển sự kiện product analytics (đọc analytics/event_spec.json) và lọc thuộc tính. |
| `backend/tracking/track.js` | trackServerEvent: ghi sự kiện product analytics phía server. |
| `backend/models/UserEvent.js` | Model sự kiện hành vi (gợi ý), tự xóa sau 90 ngày. |
| `backend/models/UserInterestProfile.js` | Model hồ sơ sở thích người dùng. |
| `backend/models/ProductCoView.js` | Model ma trận đồng xem sản phẩm. |
| `backend/models/AnalyticsEvent.js` | Model sự kiện product analytics (analytics_events). |

<details><summary>API trong <code>recommendations.js</code> (mount tại <code>/api</code>)</summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | GET | `/recommendations/recently-viewed` |
|  | GET | `/recommendations/for-you` |
|  | GET | `/recommendations/similar/:productId` |
|  | GET | `/recommendations/also-viewed/:productId` |
|  | GET | `/recommendations/related-to-recent` |

</details>

<details><summary>API trong <code>track.js</code> (mount tại <code>/api</code>)</summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Ghi sự kiện | POST | `/track` |
| Gộp danh tính sau đăng nhập | POST | `/track/merge` |
| Trạng thái theo dõi | GET | `/track/status` |

</details>

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/analytics/tracker.js` | Tracker product analytics (cần đồng ý), gửi events[].name tới /api/track. |
| `frontend/src/analytics/legacyTracker.js` | Tracker hành vi cho gợi ý (UserEvent), danh sách "vừa xem", tắt theo dõi. |
| `frontend/src/analytics/ConsentBanner.jsx` | Banner xin đồng ý theo dõi. |
| `frontend/src/analytics/usePageViews.js` | Hook ghi sự kiện xem trang. |
| `frontend/src/components/product/RecommendationSection.js` | Khối sản phẩm gợi ý. |

## Quản trị (admin)

**Backend**

| File | Vai trò |
|---|---|
| `backend/routes/adminApi.js` | API JSON cho admin (/api/admin/*): đăng nhập, thống kê, người dùng, cài đặt, bài đăng, đơn hàng, giải ngân/hoàn tiền, rút tiền; cấu hình công khai GET /api/settings. |
| `backend/routes/adminPortal.js` | Trang admin EJS (cổng 4000): đăng nhập, dashboard, doanh thu, rút tiền, đơn hàng, báo cáo, chat hỗ trợ, duyệt tin, người dùng, người bán, danh mục. |
| `backend/routes/adminAnalytics.js` | Trang và API phân tích sản phẩm cho admin (/admin/analytics). |
| `backend/middleware/adminGuards.js` | Middleware quyền admin (session hoặc JWT) và kiểm tra chính chủ theo tham số URL. |
| `backend/models/Revenue.js` | Model doanh thu sàn. |
| `backend/models/Settings.js` | Model cài đặt hệ thống (một document duy nhất) và GlobalSetting. |
| `backend/models/GlobalSetting.js` | Bí danh của GlobalSetting trong Settings.js. |

<details><summary>API trong <code>adminApi.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Đăng nhập admin (JWT) | POST | `/api/admin/login` |
| Thống kê tổng quan | GET | `/api/admin/dashboard-stats` |
| Quản lý người dùng | GET | `/api/admin/users` |
| Quản lý người dùng | PUT | `/api/admin/users/:id/ban` |
| Quản lý người dùng | DELETE | `/api/admin/users/:id` |
| Quản lý người dùng | PUT | `/api/admin/users/:id/restore` |
| Cài đặt hệ thống | GET | `/api/admin/settings` |
| Cài đặt hệ thống | PUT | `/api/admin/settings` |
| Cấu hình công khai | GET | `/api/settings` |
| Bài đăng | GET | `/api/admin/posts` |
| Bài đăng | DELETE | `/api/admin/posts/:id` |
| Đơn hàng, giải ngân, hoàn tiền | GET | `/api/admin/orders` |
| Đơn hàng, giải ngân, hoàn tiền | POST | `/api/admin/orders/:orderId/status` |
| Đơn hàng, giải ngân, hoàn tiền | POST | `/api/admin/release-funds/:orderId` |
| Đơn hàng, giải ngân, hoàn tiền | POST | `/api/admin/refund-order/:orderId` |
| Liên hệ | GET | `/api/admin/contact` |
| Duyệt rút tiền | PUT | `/api/admin/withdraw/:id/approve` |
| Duyệt rút tiền | PUT | `/api/admin/withdraw/:id/reject` |

</details>

<details><summary>API trong <code>adminPortal.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
| Đăng nhập / đăng ký / đăng xuất admin | GET | `/login` |
| Đăng nhập / đăng ký / đăng xuất admin | POST | `/login` |
| Đăng nhập / đăng ký / đăng xuất admin | POST | `/register` |
| Đăng nhập / đăng ký / đăng xuất admin | GET | `/logout` |
| Dashboard | GET | `/dashboard` |
| Dashboard | GET | `/` |
| Doanh thu | GET | `/admin/revenue` |
| Duyệt rút tiền | GET | `/admin/withdrawals` |
| Duyệt rút tiền | POST | `/admin/withdrawals/approve/:id` |
| Duyệt rút tiền | POST | `/admin/withdrawals/reject/:id` |
| Đơn hàng | GET | `/orders` |
| Đơn hàng | GET | `/admin/orders` |
| Đơn hàng | GET | `/order/:id` |
| Đơn hàng | POST | `/orders/update-status/:id` |
| Đơn hàng | POST | `/admin/orders/delete/:id` |
| Báo cáo vi phạm | GET | `/admin/reports` |
| Báo cáo vi phạm | POST | `/admin/posts/delete/:id` |
| Báo cáo vi phạm | POST | `/admin/reports/ignore/:id` |
| Chat hỗ trợ khách hàng | GET | `/admin/chat` |
| Chat hỗ trợ khách hàng | GET | `/api/admin/support/conversations` |
| Chat hỗ trợ khách hàng | GET | `/api/admin/support/messages/:customerId` |
| Chat hỗ trợ khách hàng | POST | `/api/admin/support/messages/:customerId` |
| Thông báo cho admin | GET | `/api/admin/notifications` |
| Thông báo cho admin | POST | `/api/admin/notifications/read` |
| Chat hỗ trợ khách hàng | GET | `/api/admin/unread-chats` |
| Thông báo cho admin | GET | `/api/admin/test-notif` |
| Duyệt tin đăng | GET | `/posts` |
| Duyệt tin đăng | POST | `/api/admin/posts/approve/:id` |
| Duyệt tin đăng | POST | `/api/admin/posts/hide/:id` |
| Duyệt tin đăng | POST | `/post/approve/:id` |
| Duyệt tin đăng | POST | `/posts/approve/:id` |
| Duyệt tin đăng | POST | `/post/delete/:id` |
| Duyệt tin đăng | POST | `/posts/delete/:id` |
| Quản lý người dùng | GET | `/users` |
| Duyệt người bán | GET | `/admin/seller-applications` |
| Duyệt người bán | POST | `/admin/approve-seller/:id` |
| Duyệt người bán | POST | `/admin/reject-seller/:id` |
| Quản lý người dùng | POST | `/api/admin/users/toggle-lock/:id` |
| Quản lý người dùng | POST | `/users/delete/:id` |
| Cài đặt tự duyệt tin | GET | `/api/admin/settings/auto-approve` |
| Cài đặt tự duyệt tin | POST | `/api/admin/settings/toggle-auto-approve` |
| Quản lý người dùng | GET | `/users/edit/:id` |
| Quản lý người dùng | POST | `/users/edit/:id` |
| Danh mục | GET | `/categories` |
| Danh mục | POST | `/categories/add` |
| Danh mục | GET | `/categories/create` |
| Danh mục | GET | `/categories/edit/:id` |
| Danh mục | POST | `/categories/edit/:id` |
| Danh mục | POST | `/categories/delete/:id` |
| Phân tích hành vi | GET | `/admin/behavior-analytics` |

</details>

<details><summary>API trong <code>adminAnalytics.js</code></summary>

| Nhóm | Method | Đường dẫn |
|---|---|---|
|  | GET | `/admin/analytics` |
|  | GET | `/admin/analytics/api/:section` |

</details>

## Hạ tầng dùng chung

**Backend**

| File | Vai trò |
|---|---|
| `backend/server.js` | Điểm chạy backend: kết nối MongoDB rồi listen cổng PORT (mặc định 4000). |
| `backend/app.js` | Tạo app Express: middleware bảo mật, giới hạn tần suất, upload, session/CSRF, Socket.IO và mount toàn bộ router theo đúng thứ tự. |
| `backend/config/db.js` | Hàm kết nối MongoDB. |
| `backend/middleware/csrf.js` | Chống CSRF cho trang admin dùng session (cookie XSRF_TOKEN). |
| `backend/middleware/security.js` | Helmet, CORS, các bộ giới hạn tần suất (đăng nhập, OTP, chatbot, tìm ảnh, rút tiền). |
| `backend/middleware/upload.js` | Cấu hình upload file. |
| `backend/middleware/validate.js` | Làm sạch dữ liệu đầu vào (chống NoSQL injection, ReDoS). |
| `backend/utils/b2c.js` | Hằng số và hàm dùng chung: trạng thái sản phẩm, chủ sở hữu, ẩn trường nhạy cảm của user, ký JWT. |
| `backend/utils/config.js` | Đọc và kiểm tra biến môi trường bắt buộc (secret, VNPay). |

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/index.js` | Điểm vào React: render App. |
| `frontend/src/App.js` | Khai báo toàn bộ route của web, provider (Auth, Socket) và widget dùng chung. |
| `frontend/src/reportWebVitals.js` | Đo hiệu năng (mẫu create-react-app). |
| `frontend/src/setupTests.js` | Cấu hình chung cho test Jest. |
| `frontend/src/api/axiosClient.js` | Axios dùng chung: base URL, gắn token, xử lý lỗi. |
| `frontend/src/utils/imageUrl.js` | Chuẩn hóa URL ảnh. |
| `frontend/src/components/common/Button.js` | Nút dùng chung. |
| `frontend/src/components/common/ConfirmModal.js` | Hộp thoại xác nhận dùng chung. |
| `frontend/src/components/common/Toast.js` | Thông báo nổi (toast) dùng chung. |
| `frontend/src/components/layout/AppHeader.js` | Header chung: tìm kiếm, giỏ hàng, thông báo, tài khoản. |
| `frontend/src/components/layout/AppFooter.js` | Footer chung. |

## Trang thông tin & chính sách

**Frontend**

| File | Vai trò |
|---|---|
| `frontend/src/pages/info/AboutPage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/CareersPage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/CommunityStandardsPage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/DisputeResolutionPage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/EnvironmentalImpactPage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/FAQPage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/FeeStructurePage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/HelpCenterPage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/SafeBuyingGuidePage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/TermsPage.js` | Trang thông tin tĩnh. |
| `frontend/src/pages/info/PrivacyPage.js` | Chính sách bảo mật, bật/tắt theo dõi hành vi. |

Ngoài ra: `POST /api/checkout` (cụm Đặt hàng) được khai báo trực tiếp trong `backend/app.js` và xử lý ở `controllers/checkoutController.js`.

Phần không nằm trong bảng: `backend/scripts/` (xem `backend/scripts/README.md`), `analytics/` (pipeline Python, xem `analytics/README.md`), `mobile/` (xem `mobile/README.md`), test trong `backend/test/`.
