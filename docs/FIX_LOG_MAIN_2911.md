# FIX LOG – rà soát nhánh main 29/11/2026

Làm trên bản code tải lên ngày 29/11/2026 (không có `.git`, nên commit trong log là commit của repo tạm
dùng để tạo patch; khi áp patch vào repo thật bạn sẽ có hash mới).

## PHASE 1 – Lỗ hổng chiếm tài khoản / tiền

| ID | Trạng thái | File chính | Test |
|---|---|---|---|
| A8 | ĐÃ SỬA (một phần cần bạn làm: `git rm --cached repomix-output.xml`) | `backend/utils/config.js` (mới), `server.js`, `utils/b2c.js`, `utils/vnpay.js`, `admin/app.js` | `test/phase1/a8_secrets.test.js` |
| A1 | ĐÃ SỬA | `middleware/auth.js`, `frontend/src/api/axiosClient.js`, `Header.js`, `AppHeader.js`, `SellerLayout.js`, `ProfilePage.js` | `a1_protect.test.js` |
| A3 | ĐÃ SỬA | `server.js` (`/api/admin/login`, sanitizer toàn cục), `middleware/validate.js`, `admin/app.js`, `admin/utils/password.js`, `admin/middleware/sanitize.js` | `a3_adminLogin.test.js` |
| A2 | ĐÃ SỬA | `services/walletService.js` (mới), `server.js`, `routes/adminPortal.js`, `admin/app.js`, `admin/models/User.js`, 2 file `withdrawals.ejs`, `HaiPayDashboard.jsx` | `a2_withdraw.test.js`, `a2_adminAppWithdraw.test.js` |
| A5 | ĐÃ SỬA | `server.js` (PUT/DELETE/GET `/api/posts/:id`), `models/Product.js`, `EditPostPage.js`, `CreatePostPage.js` | `a5_products.test.js` |
| A6 | ĐÃ SỬA | `utils/b2c.js`, `models/User.js`, `server.js`, `routes/haipay.js`, `routes/adminPortal.js`, `AuthContext.js`, `Header.js` | `a6_privacy.test.js` |
| A4 | ĐÃ SỬA (cần bạn cấu hình Firebase service account) | `utils/firebaseAdmin.js` (mới), `routes/haipay.js`, `socket/index.js`, `HaiPayLogin.jsx`, `HaiPayRegister.jsx`, `axiosClient.js` | `a4_firebase.test.js` |
| A9 | ĐÃ SỬA | `server.js` (send-otp, reset-password-otp), `utils/otpService.js`, `models/User.js` (`tokenVersion`), `utils/b2c.js`, `middleware/auth.js` | `a9_resetOtp.test.js` |
| A7 | ĐÃ SỬA | `server.js`, `middleware/security.js`, `routes/track.js`, `utils/vnpay.js`, `admin/app.js` | `a7_rateLimit.test.js` |

Mọi test mới nằm trong `backend/test/phase1/` và đã được thêm vào `npm test` (đối số `test/phase1`).
Các test route chạy trên `server.js` thật, model Mongo được thay bằng bản giả lập trong bộ nhớ
(`test/phase1/fakeModel.js`, `serverHarness.js`) vì môi trường không có MongoDB. Đã kiểm tra các test
Critical/High (A1, A2, A3, A5, A8) **FAIL trên code gốc** và **PASS sau khi sửa**.

## Kết quả cuối Phase 1

- `cd backend && npm test`: Jest **102/102 pass** (gốc: 41), `node --test` **23/23 pass**.
- Test cũ không nằm trong `npm test`: `test/adminPortal.test.js` phải sửa mock (route giờ gọi `.select('+password')`), nay 3/3 pass.
- `cd frontend && npx react-scripts build`: **build thành công** ("Compiled with warnings": các cảnh báo eslint có từ trước; cảnh báo do Phase 1 để lại ở `SellerLayout.js`/`AppHeader.js` đã dọn, còn 1 cảnh báo react-hooks ở `HaiPayDashboard.jsx`).
- Khởi động thử: `NODE_ENV=production node server.js` thiếu secret → dừng với thông báo liệt kê đủ biến thiếu; đủ biến → chạy, `/api/haipay/me` không token trả 401, `verify-firebase` khi chưa cấu hình Firebase trả 503. App admin khởi động, `GET /login` 200; production thiếu `SESSION_SECRET` → dừng.
- Lưu ý: test của app admin cần `cd admin && npm install` (thêm `bcryptjs`, `express-rate-limit`).

## Route → middleware (các route Phase 1 đã đụng tới)

| Route | Middleware / kiểm tra |
|---|---|
| Mọi route dùng `protect` (checkout, orders, seller/*, addresses, shipping/calculate, POST /api/posts…) | `protect` = `protectStrict`: chỉ Bearer JWT, chặn token ví, user bị khóa/xóa, `tokenVersion` |
| `POST /api/users/:userId/withdraw` | `withdrawLimiter`, `protectUserOrWallet`, chính chủ, PIN ví, số nguyên ≥ 50.000, `$inc` có điều kiện |
| `PUT /api/users/:userId/wallet-pin` (**mới**) | `protectUserOrWallet`, chính chủ; đổi PIN cần PIN cũ |
| `PUT /api/admin/withdraw/:id/approve` | `requireAdminJWT`, cổng nguyên tử, lặp lại → 409 |
| `PUT /api/admin/withdraw/:id/reject` (**mới**) | `requireAdminJWT`, cổng nguyên tử, hoàn tiền 1 lần, lặp lại → 409 |
| `POST /admin/withdrawals/approve|reject/:id` (backend portal + app admin) | `checkLogin` (session), cổng nguyên tử, reject hoàn tiền, lặp lại → 409 |
| `POST /api/admin/login` | `loginLimiter`, ép chuỗi, `verifyPassword`, chặn khóa |
| `POST /login`, `POST /api/users/login`, `POST /api/users/register`, `POST /register` (app admin) | sanitizer, limiter (login), bcrypt |
| `PUT /api/posts/:id` | `protectStrict` → kiểm chủ/Admin (trước khi upload ảnh) → whitelist field |
| `DELETE /api/posts/:id` | `protectStrict`, chủ/Admin, xóa mềm |
| `GET /api/users/:id` | `optionalUserOrWallet`: chính chủ/Admin → đầy đủ, khác → `publicUser` |
| `GET /api/users/profile` | `protectStrict` (bỏ `?id=`, header `userid`) |
| `GET /api/users/public-profile/:userId` | công khai, trả `publicUser` |
| `GET /api/users/:userId/transactions` | `protectUserOrWallet`, chính chủ/Admin |
| `GET /api/users/search` | `protectStrict`, escape regex, ≤ 20, không email |
| `GET /api/notifications` | `scope=admin` → `requireAdmin` (session hoặc JWT admin); còn lại `optionalJwtAuth` |
| `PUT /api/notifications/:id/read`, `read-all`, `read-by-type` | `protectStrict`, chỉ thông báo của mình |
| `POST /api/haipay/verify-firebase` | `otpLimiter`, Firebase `verifyIdToken`, chưa cấu hình → 503 |
| `POST /api/users/send-otp`, `reset-password-otp` | `otpLimiter`, `otpService`, thông báo chung |
| `POST /api/chatbot/ask` | `chatbotLimiter` |
| `POST /api/image-search/search` | `imageSearchLimiter` (5/phút) |
| Toàn bộ `/api` | `globalLimiter`, `mongoSanitizeMiddleware` |
| Socket.io | chặn token ví |

Các route khác (cart, favorites, follow, reports, reviews, `/api/users/:userId/checkout`, chatbot `userId`
trong body…) **chưa** đụng tới ở Phase 1 – thuộc C1/C5. Bảng đầy đủ mọi route sẽ có ở cuối Phase 3.

## Route / field / biến môi trường mới hoặc đã đổi

- Route mới: `PUT /api/users/:userId/wallet-pin` (`{ pin, currentPin? }`), `PUT /api/admin/withdraw/:id/reject` (`{ reason? }`).
- `POST /api/users/:userId/withdraw` giờ **bắt buộc** `pin` (6 số) và token. Lỗi `428 WALLET_PIN_NOT_SET` khi chưa có PIN.
- `POST /api/haipay/verify-firebase` nhận `{ idToken, fullName?, email? }`; bỏ `phoneNumber`, `firebaseUid`.
- JWT ví có thêm `aud: 'haipay'`; JWT thường có thêm `tv` (tokenVersion).
- Response user: không còn `password`, `walletPin`, `firebaseUid`, `cart`, `addresses`, `otp*`; có thêm `hasWalletPin`.
  Người khác xem chỉ nhận `publicUser` (`_id, name, avatar, avatarFrame, profileTitle, bio, isSeller, sellerStatus, shopInfo công khai, rating, lastActive, createdAt`).
- Model: `User.password`, `User.walletPin` `select:false`; `User.tokenVersion` (mới); `Product.deletedAt/deletedBy` (mới); app admin `User.walletBalance` (khai báo thêm).
- Không còn header `userid` ở frontend. Mobile đã gửi Bearer sẵn nên không phải sửa.
- Biến môi trường (bản tải lên **không có** `.env.example`/`.gitignore` vì file ẩn không được tải lên, nên tôi không sửa 2 file đó – hãy tự thêm):

```
# Bắt buộc khi NODE_ENV=production (thiếu -> server dừng)
JWT_SECRET=
SESSION_SECRET=          # dùng cho cả backend và app admin
VNP_HASHSECRET=
VNP_TMNCODE=
# A4 – Firebase Admin (chọn 1 trong 2 cách)
FIREBASE_SERVICE_ACCOUNT_JSON=
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=    # giữ "\n" trong một dòng
```

- `.gitignore`: thêm dòng `repomix-output.xml`.

## Việc bạn phải tự làm

1. Đổi khóa **Cloudinary** và **VNPay** (hash secret cũ `BBZJ…` từng nằm trong mã nguồn, khóa Cloudinary nằm trong `repomix-output.xml`). Không viết lại lịch sử git.
2. `git rm --cached repomix-output.xml` rồi thêm vào `.gitignore` (patch không làm được việc này vì bản tải lên không có git).
3. Đặt `JWT_SECRET`, `SESSION_SECRET` mạnh (ví dụ `openssl rand -hex 32`). Đổi `JWT_SECRET` sẽ đăng xuất mọi người dùng.
4. Tạo Firebase service account và điền biến A4. Trước khi có, đăng nhập/đăng ký Ví bằng SMS trả 503 (đăng nhập ví bằng email/mật khẩu vẫn dùng được).
5. `cd backend && npm install` (thêm `firebase-admin`), `cd admin && npm install` (thêm `bcryptjs`, `express-rate-limit`).
6. Người dùng cũ chưa có PIN ví sẽ được yêu cầu đặt PIN ở lần rút tiền đầu tiên.

## Quyết định cần bạn xác nhận (Phase 1)

- **Token ví vs token marketplace (A4):** API marketplace và socket chỉ nhận token HaiHand; `requireWalletAuth` (API `/api/haipay/*`) nhận cả hai; các API ví nằm ngoài `/api/haipay` (rút tiền, lịch sử giao dịch, `GET /api/users/:id`) cũng nhận cả hai.
- **Đặt PIN lần đầu (A2):** tài khoản chưa có PIN được đặt PIN chỉ với phiên đăng nhập hợp lệ (không hỏi mật khẩu, vì người đăng ký bằng SMS không có mật khẩu). Đổi PIN đã có thì phải nhập PIN cũ.
- **Hồ sơ chính chủ (A6):** `sanitizeUser` vẫn trả `cccd`, `taxId`, `bankInfo` cho **chính chủ/Admin** vì form hồ sơ cần hiển thị lại (bỏ đi thì bấm Lưu sẽ ghi đè thành rỗng). Người khác không bao giờ thấy các field này. Khác với prompt, ghi lại theo quy tắc 9.
- **Xóa sản phẩm (A5):** luôn xóa mềm (`status: 'DELETED'`), kể cả khi chưa có đơn.

## Khác biệt giữa prompt và code thực tế

- `x-forwarded-for` thô còn ở `utils/vnpay.js` và 2 chỗ tính `vnp_IpAddr` trong `server.js` (ngoài danh sách) – đã đổi sang `req.ip`.
- Express 5: `req.query` là getter, nên sanitizer cũ không xóa được key trong query. Đã sửa bằng cách ghi đè bằng bản sạch.
- Từ chối rút tiền: app admin và portal backend vốn **không có nút từ chối** trong giao diện; đã thêm nút "Từ chối & hoàn tiền" và hiển thị đúng trạng thái lệnh.
- Model `User` của app admin thiếu `walletBalance`, nên `$inc` hoàn tiền sẽ bị Mongoose bỏ qua âm thầm – đã khai báo thêm.
- `send-otp` khi đang trong 60 giây chờ: trả cùng thông báo chung (200) thay vì 429, để không lộ email đã đăng ký. Giới hạn theo IP vẫn do `otpLimiter` (429).
- `HaiPayPage.js` (trang ví cũ) không còn được route trong `App.js` nên không sửa.

## Phát hiện thêm (chưa sửa)

- Đăng nhập Ví HaiPay trước đây ghi đè `localStorage.user` và làm mất token HaiHand. Đã sửa ở A4 (`persistWalletUser`). Người chỉ đăng nhập bằng Ví (không có token HaiHand) giờ phải đăng nhập HaiHand để dùng giỏ hàng/đơn hàng, vì fallback `userid` đã bị bỏ.
- `GET /api/posts/:id` populate `phone`, `email` của người bán ra công khai → nên thu hẹp ở C1/C2.
- `GET /api/users/:userId/follow-list`, cart, favorites, follow-status vẫn nhận `userId` từ URL không xác thực (C1).
- `requireAdmin`/`isAdmin`/`requireAdminJWT` vẫn tin `role` trong JWT, chưa đối chiếu DB (C6).
- Multipart (multer) body không đi qua sanitizer toàn cục; các route multipart đã sửa ở Phase 1 tự ép kiểu.
- Sanitizer loại cả key có dấu `.` trong body JSON; nếu form nào gửi key dạng `a.b` sẽ bị bỏ (chưa thấy chỗ nào dùng).
- Limiter đăng nhập của app admin (cổng 4001) chưa bật `trust proxy`; chạy sau proxy thì giới hạn theo (IP proxy + username).
- Lệnh rút bị từ chối: nếu ghi hoàn tiền lỗi sau khi đã chuyển trạng thái `Thất bại` (mất kết nối DB giữa 2 bước) thì cần xử lý tay; Mongo không có transaction ở cấu hình hiện tại.
