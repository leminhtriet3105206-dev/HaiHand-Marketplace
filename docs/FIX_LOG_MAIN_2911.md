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
- **Xóa sản phẩm (A5):** luôn xóa mềm, kể cả khi chưa có đơn. (Từ B2 giá trị ghi là `'deleted'` chữ thường; vẫn đọc được `'DELETED'` cũ.)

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

---

## PHASE 2 – Tiền, đơn hàng, sản phẩm

| ID | Trạng thái | File chính | Test |
|---|---|---|---|
| B2 | ĐÃ SỬA | `models/Product.js`, `utils/b2c.js`, `routes/seller.js`, `server.js`, `routes/adminPortal.js`, `admin/app.js`, `admin/models/Product.js`, `admin/models/Post.js`, `SellerProducts.js`, `scripts/migrate-product-status.js` (mới, **chưa chạy**) | `test/phase2/b2_productStatus.test.js` |
| B9 | ĐÃ SỬA | `utils/fees.js` (mới), `models/Order.js`, `controllers/checkoutController.js`, `server.js`, `routes/seller.js`, `routes/adminPortal.js`, `admin/app.js` | `b9_platformFee.test.js` |
| B7 | ĐÃ SỬA | `controllers/checkoutController.js`, `utils/productInput.js` (mới), `routes/seller.js`, `server.js`, `models/Order.js` | `b7_checkoutStock.test.js` |
| B1 | ĐÃ SỬA | `controllers/checkoutController.js`, `server.js` (`/api/vnpay/verify` nhánh thất bại), `models/Order.js` | `b1_haipaySettle.test.js` |
| B3 | ĐÃ SỬA | `services/orderService.js` (mới, `cancelOrder`), `server.js`, `routes/seller.js`, `routes/adminPortal.js`, `controllers/webhookController.js`, `services/shipping/*` (hủy vận đơn GHN) | `b3_cancelOrder.test.js` |
| B4 | ĐÃ SỬA | `services/orderService.js` (`transitionOrder`), `routes/seller.js`, `server.js` (`/confirm`, `/receive`), `controllers/shippingController.js`, `routes/adminPortal.js`, `views/orders.ejs`, `SellerOrders.js`, `ProfilePage.js` | `b4_transitions.test.js`, `shippingController.test.js` (cập nhật) |
| B5 | ĐÃ SỬA | `services/orderService.js` (`releaseEscrow`), `server.js` (`release-funds`, `refund-order`), `views/orders.ejs` | `b5_releaseRefund.test.js` |
| B6 | ĐÃ SỬA (cần bạn đặt `GHN_WEBHOOK_TOKEN`) | `controllers/webhookController.js`, `routes/webhook.js` | `webhook.test.js` (viết lại) |
| B8 | ĐÃ SỬA | `utils/productModeration.js` (mới), `models/Product.js`, `routes/seller.js`, `server.js` (`PUT /api/posts/:id`), `routes/adminPortal.js`, `admin/app.js`, model admin, `SellerProducts.js` | `b8_sellerProductStatus.test.js` |
| B10 | ĐÃ SỬA | `routes/haipay.js`, `HaiPayReturn.jsx`, `HaiPayResult.js` | `b10_haipayStatus.test.js` |

Commit theo thứ tự (mỗi ID 1 commit): B2 → B9 → B7 → B1 → B3 → B4 → B5 → B6 → B8 → B10. Thứ tự này khác danh
sách gốc vì B9 (snapshot phí) và B7 (giữ kho) là nền cho B1/B3/B5.

Test mới nằm trong `backend/test/phase2/` (đã thêm `test/phase2` vào `npm test`), chạy trên `server.js` thật
với model giả lập (`test/phase2/harness.js` dùng lại harness Phase 1, thêm `Settings`, `PaymentSession`,
`Revenue`, `UserNotification`; `new Model().save()` chạy validate thật của schema). Đã kiểm tra từng test mới
**FAIL trên code trước khi sửa** và **PASS sau khi sửa**.

### Kết quả cuối Phase 2

- `cd backend && npm test`: Jest **158/158 pass** (cuối Phase 1: 102), `node --test` **23/23 pass**.
- Test cũ phải sửa vì contract đổi có chủ đích: `shippingController.test.js` (B4: kiểm chủ đơn, Pending/đã thanh toán,
  địa chỉ lấy hàng thật, đổi trạng thái qua `transitionOrder`), `webhook.test.js` (B6: cần token, chỉ trả `{ ok: true }`),
  `test/phase1/a5_products.test.js` (B2: `'deleted'`; B8: sửa nội dung khi tắt tự duyệt → `pending`).
- `test/analyticsCheckoutPhase3.test.js` (không nằm trong `npm test`) **đã timeout từ trước Phase 2**, không do thay đổi này.
- `cd frontend && npx react-scripts build`: **build thành công** ("Compiled with warnings": chỉ các cảnh báo eslint có sẵn từ trước, Phase 2 không thêm cảnh báo mới).
- Khởi động thử backend (Mongo không có thật nên chỉ kiểm tra route): lên port, `GET /api/haipay/status` không token → 401,
  `POST /api/webhook/ghn` không token → 401, `POST /api/admin/release-funds/:id` không đăng nhập → 401. App admin lên, `GET /login` 200.

### Route / field / biến môi trường mới hoặc đã đổi (Phase 2)

- Route mới: `GET /api/haipay/status` → `{ isWalletActive, walletBalance }` (token HaiHand, không nhận token ví);
  `PATCH /api/seller/products/:id/visibility` `{ visible }`.
- `POST /api/checkout`: trả **409** khi hết hàng lúc giữ kho; 400 khi phương thức thanh toán lạ/đang tắt, mua hàng của chính mình,
  sản phẩm không có chủ hoặc không còn hiển thị, tổng tiền ≤ 0.
- `PUT /api/orders/:id/cancel`: hủy lặp / không hủy được → **409** (trước là 400). Body có thể gửi `reason`.
- `PUT /api/seller/orders/:id/status`: chỉ nhận `Processing`, `Shipped`, `Cancelled`. `Delivered`/`Completed` → 400.
- `PUT /api/orders/:id/receive`: người mua bấm một lần là `Completed` (đi qua `Delivered`).
- `POST /api/seller/orders/:orderId/ship`: cần là người bán của đơn, đơn `Pending` đã thanh toán (hoặc COD), Shop có địa chỉ lấy hàng.
- `POST /api/admin/release-funds/:id`: chỉ đơn `Completed` + `escrow`; lặp lại → 409; COD → 400.
- `POST /api/admin/refund-order/:id`: `unpaid` → 400; đã hoàn / đã giải ngân → 409.
- `POST /api/webhook/ghn`: cần header `x-ghn-token`; phản hồi chỉ `{ ok: true }`; đơn không tồn tại cũng `{ ok: true }`.
- `DELETE /api/seller/products/:id` (= ẩn): chỉ cho sản phẩm đã duyệt, chưa bị Admin ẩn; sản phẩm chờ duyệt → 400.
- `PUT /api/admin/settings`: phí sàn ghi vào `platformFeePercentage` (nhận key `platformFeePercentage` hoặc `commissionRate`, 0–50);
  `GET /api/settings` trả cả `commissionRate` và `platformFeePercentage` (cùng giá trị).
- Model `Order` thêm: `commissionRate`, `platformFee`, `sellerReceive`, `stockDeducted`, `stockShortage`, `releasedAt`, `refundedAt`, `cancelledBy`.
- Model `Product` thêm: `adminHidden`, `sellerHidden`; enum thêm `pending`, `sold`, `deleted` (giữ giá trị cũ).
- Biến môi trường mới (thêm vào `.env.example` của bạn):

```
# B6 – token bí mật cho webhook GHN (gửi qua header x-ghn-token). Chưa đặt -> webhook trả 503.
GHN_WEBHOOK_TOKEN=
# B4 – số ngày tự hoàn tất sau khi giao (chỉ ghi tài liệu, CHƯA có job chạy). Mặc định 7.
AUTO_COMPLETE_DAYS=7
```

### Việc bạn phải tự làm (Phase 2)

1. Đặt `GHN_WEBHOOK_TOKEN` và cấu hình URL webhook ở GHN gửi kèm header `x-ghn-token`. Nếu trang cấu hình GHN không cho thêm header,
   cần một proxy nhỏ thêm header (hoặc báo tôi đổi sang token trong URL ở Phase 3).
2. Chạy thử `node scripts/migrate-product-status.js` (chỉ đếm), sao lưu collection `posts`, rồi mới chạy `--apply`.
   Không chạy cũng không sao: code đọc được giá trị cũ.
3. Người bán cần thiết lập **địa chỉ lấy hàng** trong Cài đặt Shop thì mới tạo vận đơn GHN được (đã bỏ địa chỉ/SĐT gán cứng).

### Quyết định cần bạn xác nhận (Phase 2)

- **Phí sàn chỉ tính trên tiền hàng**, không tính trên phí ship (`platformFee = round(itemsSubtotal × %)`, `sellerReceive = itemsSubtotal − platformFee`).
  Phí ship người mua trả đang được sàn giữ (sàn trả GHN). Đơn cũ không có snapshot vẫn dùng công thức cũ `95% × totalPrice` để khớp số đã cộng vào `pendingBalance`.
- **Một nguồn phí sàn:** `Settings.platformFeePercentage`. Nếu DB đang có `commissionRate` khác `platformFeePercentage` (do route cũ chỉ ghi `commissionRate`),
  giá trị dùng từ nay là `platformFeePercentage` – hãy lưu lại phí sàn một lần trong trang cấu hình.
- **COD:** không giải ngân từ ví sàn (người bán đã thu tiền mặt). Phí sàn của đơn COD chỉ được **ghi nhận** trong snapshot đơn, **chưa thu**.
  Cần chọn: trừ vào `walletBalance` người bán khi đơn COD hoàn tất, hay xuất hóa đơn công nợ định kỳ.
- **Thời điểm trừ kho:** COD và HaiPay giữ kho ngay khi đặt; VNPAY chỉ trừ khi thanh toán thành công (không giữ kho cho phiên bỏ dở).
  Nếu lúc VNPAY báo thành công mà hết hàng: đơn vẫn `escrow`, gắn `stockShortage: true`, không trừ âm → Admin xử lý (hủy + hoàn tiền).
- **Tiền về khi đơn đã hủy** (khách hủy đơn VNPAY rồi vẫn thanh toán): tự hoàn vào ví HaiPay người mua đúng 1 lần.
- **Hủy đơn:** người mua/người bán hủy được khi `Pending`/`Processing`; Admin và webhook GHN (cancel/return) hủy được cả `Shipped`.
- **Sửa sản phẩm đã duyệt** khi tắt tự duyệt: chỉ đổi tồn kho/SKU thì giữ nguyên; đổi tên, giá, mô tả, ảnh, danh mục… → `pending` chờ duyệt lại.
- **Người bán ẩn sản phẩm chờ duyệt:** không cho (400), vì ẩn rồi mở lại sẽ lách được bước duyệt.
- **AUTO_COMPLETE_DAYS:** chỉ ghi tài liệu, chưa có job tự chuyển `Delivered → Completed`.

### Khác biệt giữa prompt và code thực tế (Phase 2)

- B4: web người mua **chưa có nút "Đã nhận hàng"** (chỉ mobile có) → không ai đưa được đơn tới `Completed` trên web. Đã thêm nút vào `ProfilePage.js`.
- B4: `/ship` dùng địa chỉ kho gán cứng "Shop HaiHand, 0901234567, 123 Nguyễn Huệ" và tự gửi lại với quận/phường + ShopId gán cứng khi GHN báo lỗi. Đã bỏ cả hai.
- B5: nút "Giải ngân" trong trang đơn của portal chỉ hiện khi status là `'Hoàn thành'` (giá trị cũ), nút "Hoàn tiền" chỉ khi `'Đã hủy (Chờ hoàn tiền)'`. Đã đổi theo `paymentStatus`.
- B1: nhánh "VNPAY thất bại" ở `/api/vnpay/verify` hủy **mọi** đơn con, kể cả đơn đã thanh toán. Đã giới hạn: chỉ phiên còn `pending`, chỉ đơn `unpaid`.
- B10: `HaiPayResult.js` không còn được route trong `App.js` (đã sửa theo yêu cầu, nhưng trang thật là `HaiPayReturn.jsx`).
- B2: tạo sản phẩm tồn kho 0 khi tắt tự duyệt trước đây thành `out_of_stock` (bỏ qua kiểm duyệt). Nay luôn `pending`.

### Phát hiện thêm (chưa sửa)

- App admin (cổng 4001) có view `orders.ejs` gửi form tới `/orders/update-status/:id` nhưng app admin **không có route này** (chỉ portal backend có).
- Mongo chưa dùng transaction: nếu mất kết nối giữa cổng trạng thái và bước cộng/trừ tiền (vd. sau `escrow → refunded` mà chưa cộng ví) thì cần xử lý tay.
  Các cổng đảm bảo **không bao giờ cộng 2 lần**, nhưng có thể thiếu 1 lần trong sự cố DB.
- `processCheckout` vẫn tính phí ship dự phòng 25.000đ khi Shop chưa có địa chỉ; đơn tạo được nhưng `/ship` sẽ báo thiếu địa chỉ lấy hàng.
- Người mua trên web vẫn chưa có nút hủy đơn (mobile có).
- Route VNPAY "legacy single order" trong `/api/vnpay/verify` và IPN vẫn đổi `escrow` bằng `save()` không có cổng (đơn tạo theo luồng cũ, trước PaymentSession).

---

## PHASE 3 – Quyền, admin, thông báo, chat, chatbot, token, analytics, dọn repo

| ID | Trạng thái | File chính | Test |
|---|---|---|---|
| C1 | ĐÃ SỬA | `server.js` (`/api/reviews`, `/api/reports`, follow, follow-status, follow-list, cart, favorites), `ProfilePage.js` (nút Hủy đơn / Đánh giá / Báo cáo + modal đánh giá), `Header.js`, `AppHeader.js`, `CartPage.js`, `FavoritesPage.js`, `FollowPage.js`, `HomePage.js`, `ProductDetailPage.js`, `PublicProfile.js` | `test/phase3/c1_buyerRoutes.test.js` |
| C2 | ĐÃ SỬA | `middleware/csrf.js` (mới, backend + admin), `server.js`, `routes/adminPortal.js`, `models/Order.js`, `admin/app.js`, `views/orders.ejs`, `dashboard.ejs`, `categories.ejs`, `layouts/AdminLayout.ejs` (cả `backend/views` và `admin/views`) | `c2_admin.test.js`, `phase1/a2_adminAppWithdraw.test.js` (cập nhật CSRF) |
| C3 | ĐÃ SỬA | `server.js`, `routes/adminPortal.js`, `Header.js`, `AppHeader.js` | `c3_notifications.test.js` |
| C4 | ĐÃ SỬA | `routes/messages.js` (+ `POST /api/messages/:id/forward`), `socket/index.js`, `hooks/useChat.js`, `ChatPage.js` | `c4_chat.test.js` |
| C5 | ĐÃ SỬA | `server.js` (`/api/chatbot/ask`), `services/chatbotService.js`, `FloatingAIChat.js` | `c5_chatbot.test.js` |
| C6 | ĐÃ SỬA | `middleware/auth.js` (`verifyAdminBearer`), `server.js`, `socket/index.js`, `routes/adminPortal.js`, `routes/haipay.js`, `admin/app.js`, `admin/models/User.js`, `mobile/src/auth/SessionContext.tsx`, `mobile/src/app/change-password.tsx` | `c6_tokenVersion.test.js` |
| C7 | ĐÃ SỬA | `frontend/src/utils/tracker.js`, `routes/track.js`, `models/PaymentSession.js`, `controllers/checkoutController.js`, `analytics/analytics/{run,sessions,config,seed_demo}.py`, `analytics/Dockerfile`, `docker-compose.yml`, `analytics/README.md` | `c7_track.test.js`, `analytics/tests/test_phase3_c7.py` |
| C8 | ĐÃ SỬA một phần (phần `git rm --cached` + `.gitignore` cần bạn làm, xem dưới) | `backend/package.json`, `server.js` (bỏ route trùng), `test/analyticsCheckoutPhase3.test.js` (viết lại), `frontend/package-lock.json` | `c8_testScript.test.js` |

Test mới nằm trong `backend/test/phase3/` (đã thêm `test/phase3` vào `npm test`) và `analytics/tests/test_phase3_c7.py`.
Đã kiểm tra mỗi test mới **FAIL trên code trước khi sửa** và **PASS sau khi sửa** (C1 14/14 fail → pass, C2 11/12, C3 3/3, C4 5/6, C5 4/4,
C6 7/7, C7 4/4 + pytest lỗi import, C8 1/1). Các test còn pass trước khi sửa là test hành vi đã đúng sẵn (vd. CORS cho origin hợp lệ).

### Kết quả cuối Phase 3

- `cd backend && npm test`: Jest **42 suite, 242/242 pass** (cuối Phase 2: 158), `node --test` **26/26 pass** (thêm `imageEnn.test.js`).
- `cd analytics && pytest`: **6/6 pass**.
- `cd frontend && npx react-scripts build`: **build thành công** ("Compiled with warnings": các cảnh báo eslint có từ trước).
- `frontend/package-lock.json`: thiếu `yaml@2.9.1` nên `npm ci` báo lệch; đã cập nhật lock (17 dòng), `npm ci --dry-run` chạy được.
- Khởi động thử: backend lên port, `GET /login` 200, `POST /api/admin/orders/x/status` không token → 401. App admin lên, `GET /login` 200,
  cấp cookie `XSRF_TOKEN` (`SameSite=Strict`).

### Route / field / biến môi trường mới hoặc đã đổi (Phase 3)

- Route mới: `POST /api/messages/:id/forward` `{ receiverId }` (JWT; người chuyển phải thuộc hội thoại gốc; trả tin mới, 201).
- Route mới: `POST /api/admin/orders/:orderId/status` `{ status }` (admin JWT hoặc session; đi qua `transitionOrder`/`cancelOrder`).
- App admin (4001) có thêm `POST /orders/update-status/:id`, `POST /api/admin/release-funds/:orderId`, `POST /api/admin/refund-order/:orderId`
  – **chuyển tiếp sang API backend** bằng JWT admin 2 phút (không chép logic tiền). Cần `BACKEND_API_URL` + `JWT_SECRET` giống backend; thiếu → 503.
- Đổi GET → **POST** (kèm CSRF): `/post/approve/:id`, `/posts/approve/:id`, `/post/delete/:id`, `/posts/delete/:id`, `/users/delete/:id`,
  `/categories/delete/:id` (portal backend và app admin). View đã đổi link thành form.
- Mọi POST/PUT/PATCH/DELETE dùng **session admin** (không có Bearer) phải gửi `X-XSRF-TOKEN` (hoặc `_csrf`) khớp cookie `XSRF_TOKEN`; sai → 403.
  Layout admin tự gắn token cho mọi form POST và `fetch`. Request Bearer JWT (web/mobile) không bị ảnh hưởng.
- Xóa đơn ở admin: chỉ đơn `Completed`/`Cancelled` và không còn `escrow`; là **xóa mềm** (`isDeleted`, `deletedAt` trên `Order`); escrow / đơn đang mở → 409.
- `POST /api/reviews`: cần JWT; rating số nguyên 1–5; orderId sai → 404; không phải người mua → 403; đơn chưa `Completed` → 400; đánh giá lại → 409.
- `POST /api/reports`: cần JWT; trùng (cùng người, cùng bài) → 409 (index unique `{reporter, post}`).
- `POST /api/users/follow`, `POST /api/users/cart`, `POST /api/users/favorites`: cần JWT, **bỏ qua** `userId`/`followerId` trong body.
  Cart: `quantity` số nguyên ≠ 0, |q| ≤ 1000 (âm = giảm).
- `GET /api/users/cart/:userId`, `/favorites/:userId`, `/:userId/follow-list`, `DELETE /api/users/cart/...`: cần JWT của chính người đó hoặc Admin (403).
  `follow-list` không còn trả email. `GET /api/users/follow-status`: người theo dõi lấy từ token.
- Gửi tin nhắn kèm `postId` của bên thứ ba → 400. Người bán chủ động nhắn người lạ → 403 (kể cả gắn sản phẩm shop khác).
- Socket: `presence:sync` = `{ onlineUserIds }` chỉ gồm người đã từng nhắn; `presence:update` chỉ gửi tới danh bạ; `getUsers` chỉ gửi cho chính socket.
  `typing:update` không gửi tới người đã chặn mình. Client không còn `socket.emit('sendMessage')`.
- `POST /api/chatbot/ask`: `optionalJwtAuth`, không nhận `userId` trong body.
- `PUT /api/users/change-password/:id` trả thêm `token` mới (mobile đã lưu lại). Route này và `PUT /api/users/profile/:id` đi qua `protectStrict`.
- JWT admin (`/api/admin/login`) và token ví HaiPay có thêm claim `tv`.
- `/api/track`: client gửi `purchase` bị bỏ qua; `query` bị che email/SĐT; meta có key chứa `email/phone/password/token/address/fullname/cardnumber/secret` bị lọc.
- `PaymentSession` thêm `analyticsSessionId`, `analyticsAnonymousId`.
- Biến môi trường mới (thêm vào `.env.example`):

```
# C2 – app admin (cổng 4001)
ADMIN_CORS_ORIGINS=http://localhost:4001,http://127.0.0.1:4001   # danh sách origin, phân tách bằng dấu phẩy
BACKEND_API_URL=http://localhost:4000                            # app admin gọi API backend để đổi trạng thái/giải ngân/hoàn tiền
JWT_SECRET=                                                      # app admin cần CÙNG giá trị với backend
# C7 – analytics trong docker-compose
ANALYTICS_DOCKER_MONGO_HOST=host.docker.internal                 # thay localhost trong MONGO_URI khi chạy trong container
```

### Việc bạn phải tự làm (Phase 3)

1. **C8 dọn repo** (patch không làm được vì bản tải lên không có `.git`/`.gitignore`). Chạy ở gốc repo:

```
git rm -r --cached repomix-output.xml backend/dummy.jpg backend/real_valid.jpg backend/valid_test.jpg backend/test_upload.js backend/test_chatbot.js backend/extract_routes.js
git rm -r --cached --ignore-unmatch backend/.playwright-cli "**/__pycache__"
```

   rồi thêm vào `.gitignore`:

```
repomix-output.xml
backend/.playwright-cli/
**/__pycache__/
*.pyc
backend/dummy.jpg
backend/real_valid.jpg
backend/valid_test.jpg
backend/test_upload.js
backend/test_chatbot.js
backend/extract_routes.js
```

   Đã kiểm tra: không file nào `require`/đọc các file trên (chỉ `test_upload.js` đọc `valid_test.jpg`, cả hai đều là file nháp).
2. Nếu dùng app admin cổng 4001 để đổi trạng thái / giải ngân / hoàn tiền: đặt `BACKEND_API_URL` và `JWT_SECRET` (giống backend) cho app admin.
   Đặt `ADMIN_CORS_ORIGINS` nếu app admin chạy ở domain khác localhost.
3. Trước khi deploy C1: index unique `{reporter, post}` của `reports` sẽ **không tạo được** nếu DB đang có báo cáo trùng. Kiểm tra bằng
   `db.reports.aggregate([{ $group: { _id: { r: "$reporter", p: "$post" }, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }])` và xóa bớt bản trùng.
   (Route vẫn chặn trùng bằng `exists` kể cả khi chưa có index.)
4. Sau khi deploy C6, mọi người dùng/admin bị khóa hoặc đổi quyền sẽ phải đăng nhập lại (đúng ý đồ). Token đăng nhập cũ không có `tv` vẫn dùng được nếu `tokenVersion` = 0.

### Quyết định cần bạn xác nhận (Phase 3)

- **C2 app admin 4001:** chọn **gọi API backend bằng JWT admin ngắn hạn** (không mount chung code) vì app admin có bộ model riêng và
  `node_modules` riêng; mount chung sẽ phải nhân bản `orderService`/`fees`/`checkoutController`. Đổi lại: app admin cần `BACKEND_API_URL` + `JWT_SECRET`.
- **C2 cookie session:** `sameSite: 'strict'`, hết hạn 8 giờ (backend trước là 24 giờ). Mở link admin từ email/Zalo sẽ phải đăng nhập lại 1 lần.
- **C2 nút Hoàn tiền** chỉ hiện khi đơn **đã hủy** và còn `escrow` (đúng prompt). Muốn hoàn tiền đơn đang mở: chọn "Hủy đơn" trong ô trạng thái (cũng hoàn tiền).
- **C4 chuyển tiếp tin nhắn:** chọn **viết route** (không ẩn nút). Tin chuyển tiếp đi qua đúng luồng gửi thường; sản phẩm gắn kèm chỉ giữ khi
  người chuyển hoặc người nhận là chủ sản phẩm, nếu không thì chỉ gửi tên sản phẩm dạng chữ. Chưa có trường "forwardedFrom" trong model.
- **C4 presence:** "danh bạ" = người đã từng gửi/nhận tin với nhau, nạp 1 lần khi kết nối socket. Người vừa nhắn lần đầu sẽ thấy online sau khi kết nối lại.
- **C7 tracker cũ:** chọn **giữ tracker cũ** (`utils/tracker.js`, phục vụ gợi ý sản phẩm) nhưng chỉ gửi khi `isTrackingAllowed()` của tracker mới true,
  che PII trong `query`, gửi Bearer token qua `fetch keepalive` khi đã đăng nhập. Chưa ngừng sự kiện `UserEvent` vì engine gợi ý còn dùng.
- **C7 heatmap** gắn nhãn `30d` nên chỉ lấy 30 ngày gần nhất (trước đây lấy theo `--since`).
- **C6:** `requireAdmin` (dùng cho release-funds/refund-order) giữ contract cũ: mọi Bearer không hợp lệ (kể cả không phải admin) → 401; `requireAdminJWT` → 403 khi không phải admin.

### Khác biệt giữa prompt và code thực tế (Phase 3)

- C2: `server.js:232-242` của prompt nay ở khoảng dòng 268; cookie `XSRF_TOKEN` đúng là được cấp nhưng không kiểm ở đâu cả.
- C2: các route GET thay đổi dữ liệu ở `adminPortal.js` có thêm `/posts/approve/:id`, `/posts/delete/:id` ngoài danh sách prompt; app admin có 4 route (không có `/posts/...`).
- C3: chỉ còn 5 chỗ `UserNotification.create` (4 trong `server.js`, 1 trong `adminPortal.js`); app admin không dùng `UserNotification`.
- C4: route `POST /api/messages/:id/forward` mà `ChatPage.js` gọi **không tồn tại** (luôn 404) trước khi sửa.
- C6: `tokenVersion` và so khớp `tv` ở `protectStrict` đã có từ A9; phần còn thiếu là socket, `requireAdminJWT`, `requireAdmin`, `isAdmin`, các route tự `jwt.verify`, và việc tăng version khi khóa/đổi quyền/đổi mật khẩu.
- C7: không có service Mongo trong `docker-compose.yml`; container analytics trước đây mặc định `mongodb://localhost:27017` (chính container). Đã dùng `MONGO_URI` của backend + đổi `localhost` sang host compose.
- C8: route trùng bị che thực tế: `POST /api/seller/orders/:orderId/ship` (seller.js mount trước), `GET /api/admin/unread-chats`, `GET /api/admin/test-notif`,
  `GET/POST /users/edit/:id` (adminPortal mount trước). Ba route sau trong `server.js` **không có xác thực** – nay đã xóa.
- C8: `test/analyticsCheckoutPhase3.test.js` mock theo luồng checkout cũ (trước Phase 2) nên timeout; đã viết lại trên harness. `phase0_infra.test.js` nằm ở `backend/` gốc (không phải `test/`).

### Phát hiện thêm (chưa sửa)

- App admin (4001): view `reports.ejs` gửi form tới `POST /admin/posts/delete/:id` nhưng app admin **không có route này** (chỉ portal backend có).
- `POST /api/haipay/deposit` không cần đăng nhập và nhận `userId` từ body để tạo link nạp tiền (tiền chỉ cộng khi VNPay ký hợp lệ, nên rủi ro thấp, nhưng nên dùng `protectUserOrWallet`).
- `GET /logout` (portal và app admin) là GET nên một trang khác có thể đăng xuất admin (CSRF đăng xuất, mức thấp).
- `POST /users/edit/:id` của admin cho đặt `role` bất kỳ chuỗi nào (không kiểm theo danh sách quyền hợp lệ).
- Trang đơn của app admin vẫn hiển thị đơn cũ chỉ theo `status` chuỗi tiếng Việt; đơn mới (canonical `Pending`…) hiển thị đúng sau khi đồng bộ view.
- Socket `presence` không cập nhật danh bạ trong phiên; cần nạp lại khi có tin nhắn đầu tiên nếu muốn thấy online ngay.

---

## BÁO CÁO CUỐI (A1 … C8)

### Commit theo ID (repo tạm, hash sẽ khác khi áp patch)

| Phase | Commit |
|---|---|
| 1 | `f66a162` A8 · `c936fc6` A1 · `8fd8c8f` A3 · `dc9ac3e` A2 · `916d856` A5 · `5ccdae9` A6 · `3a188a8` A4 · `c100c56` A9 · `d18766f` A7 · `1415deb` docs |
| 2 | `50140c1` B2 · `cc9163a` B9 · `e507639` B7 · `1866edc` B1 · `e1c4a22` B3 · `9556eeb` B4 · `a415301` B5 · `0be189e` B6 · `daf5366` B8 · `c63b576` B10 · `4912d76` docs |
| 3 | `60d843a` C1 · `8277a9a` C2 · `f4926d5` C3 · `b732aa0` C4 · `ec76435` C5 · `55f8588` C6 · `a5ee37d` C7 · `fcf9a21` C8 · `32150d1` C6 (bổ sung: profile/change-password qua protectStrict) · docs |

### Bảng trạng thái toàn bộ

| ID | Trạng thái | Test |
|---|---|---|
| A1 | ĐÃ SỬA | `phase1/a1_protect.test.js` |
| A2 | ĐÃ SỬA | `phase1/a2_withdraw.test.js`, `a2_adminAppWithdraw.test.js` |
| A3 | ĐÃ SỬA | `phase1/a3_adminLogin.test.js` |
| A4 | ĐÃ SỬA (cần cấu hình Firebase) | `phase1/a4_firebase.test.js` |
| A5 | ĐÃ SỬA | `phase1/a5_products.test.js` |
| A6 | ĐÃ SỬA | `phase1/a6_privacy.test.js` |
| A7 | ĐÃ SỬA | `phase1/a7_rateLimit.test.js` |
| A8 | ĐÃ SỬA (cần `git rm --cached repomix-output.xml`) | `phase1/a8_secrets.test.js` |
| A9 | ĐÃ SỬA | `phase1/a9_resetOtp.test.js` |
| B1 | ĐÃ SỬA | `phase2/b1_haipaySettle.test.js` |
| B2 | ĐÃ SỬA (script migrate chưa chạy) | `phase2/b2_productStatus.test.js` |
| B3 | ĐÃ SỬA | `phase2/b3_cancelOrder.test.js` |
| B4 | ĐÃ SỬA | `phase2/b4_transitions.test.js`, `shippingController.test.js` |
| B5 | ĐÃ SỬA | `phase2/b5_releaseRefund.test.js` |
| B6 | ĐÃ SỬA (cần `GHN_WEBHOOK_TOKEN`) | `webhook.test.js` |
| B7 | ĐÃ SỬA | `phase2/b7_checkoutStock.test.js` |
| B8 | ĐÃ SỬA | `phase2/b8_sellerProductStatus.test.js` |
| B9 | ĐÃ SỬA | `phase2/b9_platformFee.test.js` |
| B10 | ĐÃ SỬA | `phase2/b10_haipayStatus.test.js` |
| C1 | ĐÃ SỬA | `phase3/c1_buyerRoutes.test.js` |
| C2 | ĐÃ SỬA | `phase3/c2_admin.test.js` |
| C3 | ĐÃ SỬA | `phase3/c3_notifications.test.js` |
| C4 | ĐÃ SỬA | `phase3/c4_chat.test.js` |
| C5 | ĐÃ SỬA | `phase3/c5_chatbot.test.js` |
| C6 | ĐÃ SỬA | `phase3/c6_tokenVersion.test.js` |
| C7 | ĐÃ SỬA | `phase3/c7_track.test.js`, `analytics/tests/test_phase3_c7.py` |
| C8 | ĐÃ SỬA một phần (cần `git rm --cached` + `.gitignore`) | `phase3/c8_testScript.test.js` |

### Biến môi trường mới (cả 3 phase)

`JWT_SECRET`, `SESSION_SECRET`, `VNP_HASHSECRET`, `VNP_TMNCODE` (bắt buộc ở production, A8) · `FIREBASE_SERVICE_ACCOUNT_JSON` hoặc
`FIREBASE_PROJECT_ID`/`FIREBASE_CLIENT_EMAIL`/`FIREBASE_PRIVATE_KEY` (A4) · `GHN_WEBHOOK_TOKEN`, `AUTO_COMPLETE_DAYS` (B6/B4) ·
`ADMIN_CORS_ORIGINS`, `BACKEND_API_URL`, `JWT_SECRET` cho app admin (C2) · `ANALYTICS_DOCKER_MONGO_HOST` (C7).

### Việc bạn phải tự làm (tổng hợp)

1. Đổi khóa **Cloudinary** và **VNPay** (từng lộ trong mã nguồn / `repomix-output.xml`). Không viết lại lịch sử git.
2. Đặt `JWT_SECRET` và `SESSION_SECRET` **mạnh** (≥ 32 ký tự ngẫu nhiên, ví dụ `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`); app admin dùng cùng `JWT_SECRET`.
3. Cấu hình Firebase service account cho `verify-firebase` (A4).
4. Đặt `GHN_WEBHOOK_TOKEN` và cấu hình GHN gửi header `x-ghn-token` (B6).
5. Migrate trạng thái sản phẩm: `cd backend && node scripts/migrate-product-status.js` (chỉ đếm), sao lưu `posts`, rồi `node scripts/migrate-product-status.js --apply` (B2).
6. Kiểm tra báo cáo trùng trước khi tạo index unique `reports` (C1).
7. `git rm --cached` + `.gitignore` (A8, C8) như mục Phase 3.
8. Đặt `BACKEND_API_URL`, `ADMIN_CORS_ORIGINS` cho app admin (C2).

### Quyết định còn mở

- Thu phí sàn đơn **COD** (trừ ví người bán khi hoàn tất hay công nợ định kỳ) – B9.
- Phí sàn không tính trên phí ship – B9.
- `AUTO_COMPLETE_DAYS` chưa có job tự hoàn tất – B4.
- **Giữ tracker cũ** (đã chặn theo đồng ý) hay chuyển hẳn sang tracker mới – C7.
- Tách token ví / marketplace, PIN ví lần đầu, `sanitizeUser` giữ `cccd/taxId/bankInfo` cho chính chủ – Phase 1.

### Bảng route → middleware (toàn bộ)

Middleware toàn cục (áp cho mọi route, theo thứ tự): helmet, CORS, `express.json`/`urlencoded`, `mongoSanitize`, rate limit cho login/OTP/chatbot/image-search,
session, `issueCsrfCookie`, `requireCsrf` (chỉ request đổi dữ liệu dùng session admin). Route trong `adminPortal.js` và `admin/app.js` dùng
`checkLogin` (session Admin, nạp lại quyền từ DB mỗi 5 phút). Cột "Middleware" liệt kê middleware riêng của route; "—" nghĩa là công khai
hoặc route tự kiểm tra trong handler (vd. chữ ký VNPay, token GHN, OTP).

| Method | Path | Middleware | Vị trí |
|---|---|---|---|
| POST | `/api/checkout` | `protect` | `backend/server.js:310` |
| POST | `/api/admin/login` | — | `backend/server.js:342` |
| GET | `/api/admin/dashboard-stats` | `requireAdminJWT` | `backend/server.js:394` |
| GET | `/api/admin/users` | `requireAdminJWT` | `backend/server.js:449` |
| PUT | `/api/admin/users/:id/ban` | `requireAdminJWT` | `backend/server.js:481` |
| DELETE | `/api/admin/users/:id` | `requireAdminJWT` | `backend/server.js:494` |
| PUT | `/api/admin/users/:id/restore` | `requireAdminJWT` | `backend/server.js:509` |
| GET | `/api/admin/settings` | `requireAdminJWT` | `backend/server.js:523` |
| PUT | `/api/admin/settings` | `requireAdminJWT` | `backend/server.js:530` |
| GET | `/api/settings` | — | `backend/server.js:557` |
| GET | `/api/admin/posts` | `requireAdminJWT` | `backend/server.js:575` |
| DELETE | `/api/admin/posts/:id` | `requireAdminJWT` | `backend/server.js:593` |
| GET | `/api/admin/orders` | `requireAdminJWT` | `backend/server.js:613` |
| POST | `/api/admin/orders/:orderId/status` | `requireAdmin` | `backend/server.js:639` |
| POST | `/api/admin/release-funds/:orderId` | `requireAdmin` | `backend/server.js:656` |
| POST | `/api/admin/refund-order/:orderId` | `requireAdmin` | `backend/server.js:687` |
| DELETE | `/api/posts/:id` | `protectStrict` | `backend/server.js:761` |
| GET | `/api/admin/contact` | — | `backend/server.js:789` |
| PUT | `/api/admin/withdraw/:id/approve` | `requireAdminJWT` | `backend/server.js:835` |
| PUT | `/api/admin/withdraw/:id/reject` | `requireAdminJWT` | `backend/server.js:848` |
| GET | `/api/users/search` | `protectStrict` | `backend/server.js:868` |
| PUT | `/api/users/change-password/:id` | `protectStrict` | `backend/server.js:885` |
| POST | `/api/users/forgot-password` | — | `backend/server.js:903` |
| POST | `/api/users/login` | — | `backend/server.js:907` |
| POST | `/api/users/register` | — | `backend/server.js:935` |
| GET | `/api/users/profile` | `protectStrict` | `backend/server.js:984` |
| PUT | `/api/users/profile/:id` | `protectStrict`, `upload.single('avatar')` | `backend/server.js:999` |
| GET | `/api/banners` | — | `backend/server.js:1048` |
| GET | `/api/posts` | — | `backend/server.js:1052` |
| GET | `/api/posts/:id` | — | `backend/server.js:1165` |
| PUT | `/api/posts/:id` | `protectStrict`, `loadManageableProduct` | `backend/server.js:1178` |
| POST | `/api/users/:userId/checkout` | `protect` | `backend/server.js:1274` |
| GET | `/api/users/public-profile/:userId` | — | `backend/server.js:1282` |
| POST | `/api/reviews` | `protectStrict` | `backend/server.js:1322` |
| GET | `/api/users/follow-status` | `optionalJwtAuth` | `backend/server.js:1360` |
| GET | `/api/notifications` | `requireAdminForAdminScope`, `optionalJwtAuth` | `backend/server.js:1398` |
| PUT | `/api/notifications/:id/read` | `protectStrict` | `backend/server.js:1522` |
| PUT | `/api/notifications/read-all` | `protectStrict` | `backend/server.js:1540` |
| PUT | `/api/notifications/read-by-type` | `protectStrict` | `backend/server.js:1585` |
| GET | `/api/users/:userId/transactions` | `protectUserOrWallet` | `backend/server.js:1614` |
| POST | `/api/users/:userId/withdraw` | `protectUserOrWallet` | `backend/server.js:1624` |
| PUT | `/api/users/:userId/wallet-pin` | `protectUserOrWallet` | `backend/server.js:1657` |
| POST | `/api/reports` | `protectStrict` | `backend/server.js:1673` |
| POST | `/api/users/follow` | `protectStrict` | `backend/server.js:1703` |
| GET | `/api/users/:userId/follow-list` | `protectStrict`, `requireSelfParam('userId')` | `backend/server.js:1726` |
| GET | `/api/users/:id` | `optionalUserOrWallet` | `backend/server.js:1754` |
| GET | `/api/orders/seller/:sellerId` | `protect` | `backend/server.js:1770` |
| PUT | `/api/orders/:orderId/confirm` | `protect` | `backend/server.js:1791` |
| PUT | `/api/orders/:orderId/cancel` | `protect` | `backend/server.js:1812` |
| PUT | `/api/orders/:orderId/receive` | `protect` | `backend/server.js:1845` |
| GET | `/api/users/:userId/orders` | `protect` | `backend/server.js:1871` |
| POST | `/api/users/favorites` | `protectStrict` | `backend/server.js:1890` |
| GET | `/api/users/favorites/:userId` | `protectStrict`, `requireSelfParam('userId')` | `backend/server.js:1927` |
| POST | `/api/posts` | `protect`, `isSeller` | `backend/server.js:1934` |
| GET | `/api/posts/user/:userId` | — | `backend/server.js:2018` |
| GET | `/api/users/cart/:userId` | `protectStrict`, `requireSelfParam('userId')` | `backend/server.js:2027` |
| DELETE | `/api/users/cart/clear/:userId` | `protectStrict`, `requireSelfParam('userId')` | `backend/server.js:2044` |
| DELETE | `/api/users/cart/:userId/:postId` | `protectStrict`, `requireSelfParam('userId')` | `backend/server.js:2052` |
| POST | `/api/users/cart` | `protectStrict` | `backend/server.js:2063` |
| GET | `/api/categories` | — | `backend/server.js:2169` |
| POST | `/api/haipay/deposit` | — | `backend/server.js:2200` |
| POST | `/api/haipay/verify` | — | `backend/server.js:2229` |
| POST | `/api/vnpay/create_payment_url` | — | `backend/server.js:2276` |
| POST | `/api/vnpay/verify` | — | `backend/server.js:2295` |
| GET | `/api/vnpay/vnpay_ipn` | — | `backend/server.js:2383` |
| POST | `/api/users/send-otp` | — | `backend/server.js:2457` |
| POST | `/api/users/reset-password-otp` | — | `backend/server.js:2479` |
| GET | `/api/support/conversation` | `supportCustomer` | `backend/server.js:2526` |
| POST | `/api/support/start` | `supportCustomer` | `backend/server.js:2533` |
| POST | `/api/support/messages` | `supportCustomer` | `backend/server.js:2544` |
| POST | `/api/chatbot/ask` | `optionalJwtAuth` | `backend/server.js:2559` |
| POST | `/api/image-search/search` | — | `backend/server.js:2597` |
| POST | `/api/users/apply-seller` | `protect` | `backend/routes/seller.js:36` |
| GET | `/api/admin/seller-applications` | `isAdmin` | `backend/routes/seller.js:105` |
| PUT | `/api/admin/approve-seller/:id` | `isAdmin` | `backend/routes/seller.js:120` |
| PUT | `/api/admin/reject-seller/:id` | `isAdmin` | `backend/routes/seller.js:153` |
| GET | `/api/seller/dashboard` | `protect`, `isSeller` | `backend/routes/seller.js:178` |
| GET | `/api/seller/shop` | `protect`, `isSeller` | `backend/routes/seller.js:233` |
| PUT | `/api/seller/shop` | `protect`, `isSeller` | `backend/routes/seller.js:237` |
| GET | `/api/seller/products` | `protect`, `isSeller` | `backend/routes/seller.js:277` |
| POST | `/api/seller/products` | `protect`, `isSeller` | `backend/routes/seller.js:288` |
| PUT | `/api/seller/products/:id` | `protect`, `isSeller` | `backend/routes/seller.js:390` |
| DELETE | `/api/seller/products/:id` | `protect`, `isSeller` | `backend/routes/seller.js:445` |
| PATCH | `/api/seller/products/:id/visibility` | `protect`, `isSeller` | `backend/routes/seller.js:468` |
| GET | `/api/seller/orders` | `protect`, `isSeller` | `backend/routes/seller.js:487` |
| PUT | `/api/seller/orders/:id/status` | `protect`, `isSeller` | `backend/routes/seller.js:508` |
| POST | `/api/seller/orders/:id/prepare` | `protect`, `isSeller` | `backend/routes/seller.js:595` |
| POST | `/api/seller/orders/:orderId/ship` | `protect`, `isSeller` | `backend/routes/seller.js:678` |
| GET | `/api/seller/buyers/:buyerId/summary` | `protect`, `isSeller` | `backend/routes/seller.js:684` |
| GET | `/api/seller/quick-replies` | `protect`, `isSeller` | `backend/routes/seller.js:779` |
| POST | `/api/seller/quick-replies` | `protect`, `isSeller` | `backend/routes/seller.js:791` |
| PUT | `/api/seller/quick-replies/:replyId` | `protect`, `isSeller` | `backend/routes/seller.js:825` |
| DELETE | `/api/seller/quick-replies/:replyId` | `protect`, `isSeller` | `backend/routes/seller.js:859` |
| GET | `/api/seller/analytics` | `protect`, `isSeller` | `backend/routes/seller.js:875` |
| GET | `/login` | — | `backend/routes/adminPortal.js:147` |
| POST | `/login` | — | `backend/routes/adminPortal.js:149` |
| POST | `/register` | — | `backend/routes/adminPortal.js:188` |
| GET | `/logout` | — | `backend/routes/adminPortal.js:239` |
| GET | `/dashboard` | `checkLogin` | `backend/routes/adminPortal.js:245` |
| GET | `/` | `checkLogin` | `backend/routes/adminPortal.js:249` |
| GET | `/admin/revenue` | `checkLogin` | `backend/routes/adminPortal.js:382` |
| GET | `/admin/withdrawals` | `checkLogin` | `backend/routes/adminPortal.js:394` |
| POST | `/admin/withdrawals/approve/:id` | `checkLogin` | `backend/routes/adminPortal.js:422` |
| POST | `/admin/withdrawals/reject/:id` | `checkLogin` | `backend/routes/adminPortal.js:423` |
| GET | `/orders` | `checkLogin` | `backend/routes/adminPortal.js:426` |
| GET | `/admin/orders` | `checkLogin` | `backend/routes/adminPortal.js:438` |
| GET | `/order/:id` | `checkLogin` | `backend/routes/adminPortal.js:442` |
| POST | `/orders/update-status/:id` | `checkLogin` | `backend/routes/adminPortal.js:454` |
| POST | `/admin/orders/delete/:id` | `checkLogin` | `backend/routes/adminPortal.js:473` |
| GET | `/admin/reports` | `checkLogin` | `backend/routes/adminPortal.js:492` |
| POST | `/admin/posts/delete/:id` | `checkLogin` | `backend/routes/adminPortal.js:504` |
| POST | `/admin/reports/ignore/:id` | `checkLogin` | `backend/routes/adminPortal.js:524` |
| GET | `/admin/chat` | `checkLogin` | `backend/routes/adminPortal.js:534` |
| GET | `/api/admin/support/conversations` | `checkLogin` | `backend/routes/adminPortal.js:542` |
| GET | `/api/admin/support/messages/:customerId` | `checkLogin` | `backend/routes/adminPortal.js:587` |
| POST | `/api/admin/support/messages/:customerId` | `checkLogin` | `backend/routes/adminPortal.js:618` |
| GET | `/api/admin/notifications` | `checkLogin` | `backend/routes/adminPortal.js:643` |
| POST | `/api/admin/notifications/read` | `checkLogin` | `backend/routes/adminPortal.js:655` |
| GET | `/api/admin/unread-chats` | `checkLogin` | `backend/routes/adminPortal.js:665` |
| GET | `/api/admin/test-notif` | `checkLogin` | `backend/routes/adminPortal.js:677` |
| GET | `/posts` | `checkLogin` | `backend/routes/adminPortal.js:697` |
| POST | `/api/admin/posts/approve/:id` | `checkLogin` | `backend/routes/adminPortal.js:715` |
| POST | `/api/admin/posts/hide/:id` | `checkLogin` | `backend/routes/adminPortal.js:725` |
| POST | `/post/approve/:id` | `checkLogin` | `backend/routes/adminPortal.js:735` |
| POST | `/posts/approve/:id` | `checkLogin` | `backend/routes/adminPortal.js:742` |
| POST | `/post/delete/:id` | `checkLogin` | `backend/routes/adminPortal.js:749` |
| POST | `/posts/delete/:id` | `checkLogin` | `backend/routes/adminPortal.js:756` |
| GET | `/users` | `checkLogin` | `backend/routes/adminPortal.js:764` |
| GET | `/admin/seller-applications` | `checkLogin` | `backend/routes/adminPortal.js:773` |
| POST | `/admin/approve-seller/:id` | `checkLogin` | `backend/routes/adminPortal.js:784` |
| POST | `/admin/reject-seller/:id` | `checkLogin` | `backend/routes/adminPortal.js:801` |
| POST | `/api/admin/users/toggle-lock/:id` | `checkLogin` | `backend/routes/adminPortal.js:814` |
| POST | `/users/delete/:id` | `checkLogin` | `backend/routes/adminPortal.js:829` |
| GET | `/api/admin/settings/auto-approve` | `checkLogin` | `backend/routes/adminPortal.js:843` |
| POST | `/api/admin/settings/toggle-auto-approve` | `checkLogin` | `backend/routes/adminPortal.js:852` |
| GET | `/users/edit/:id` | `checkLogin` | `backend/routes/adminPortal.js:863` |
| POST | `/users/edit/:id` | `checkLogin` | `backend/routes/adminPortal.js:873` |
| GET | `/categories` | `checkLogin` | `backend/routes/adminPortal.js:891` |
| POST | `/categories/add` | `checkLogin`, `upload.single('image')` | `backend/routes/adminPortal.js:900` |
| GET | `/categories/create` | `checkLogin` | `backend/routes/adminPortal.js:912` |
| GET | `/categories/edit/:id` | `checkLogin` | `backend/routes/adminPortal.js:916` |
| POST | `/categories/edit/:id` | `checkLogin`, `upload.single('image')` | `backend/routes/adminPortal.js:926` |
| POST | `/categories/delete/:id` | `checkLogin` | `backend/routes/adminPortal.js:940` |
| GET | `/admin/behavior-analytics` | `checkLogin` | `backend/routes/adminPortal.js:948` |
| GET | `/admin/analytics` | `checkLogin` | `backend/routes/adminAnalytics.js:93` |
| GET | `/admin/analytics/api/:section` | `checkLogin` | `backend/routes/adminAnalytics.js:104` |
| GET | `/api/messages/conversations` | `protectStrict` | `backend/routes/messages.js:495` |
| GET | `/api/messages/unread-count` | `protectStrict` | `backend/routes/messages.js:496` |
| GET | `/api/messages/thread/:otherId` | `protectStrict` | `backend/routes/messages.js:497` |
| PUT | `/api/messages/read/:otherId` | `protectStrict` | `backend/routes/messages.js:498` |
| POST | `/api/messages` | `protectStrict`, `messageRateLimiter` | `backend/routes/messages.js:500` |
| POST | `/api/messages/:id/forward` | `protectStrict`, `messageRateLimiter` | `backend/routes/messages.js:525` |
| POST | `/api/messages/block/:userId` | `protectStrict` | `backend/routes/messages.js:734` |
| DELETE | `/api/messages/block/:userId` | `protectStrict` | `backend/routes/messages.js:750` |
| GET | `/api/messages/conversations/:userId` | `protectStrict` | `backend/routes/messages.js:766` |
| GET | `/api/messages/unread-count/:userId` | `protectStrict` | `backend/routes/messages.js:769` |
| PUT | `/api/messages/mark-read` | `protectStrict` | `backend/routes/messages.js:772` |
| GET | `/api/messages/:user1/:user2` | `protectStrict` | `backend/routes/messages.js:777` |
| POST | `/api/webhook/ghn` | — | `backend/routes/webhook.js:10` |
| POST | `/api/haipay/send-otp` | — | `backend/routes/haipay.js:48` |
| POST | `/api/haipay/register` | — | `backend/routes/haipay.js:89` |
| POST | `/api/haipay/login` | — | `backend/routes/haipay.js:182` |
| POST | `/api/haipay/verify-firebase` | — | `backend/routes/haipay.js:269` |
| GET | `/api/haipay/status` | `protectStrict` | `backend/routes/haipay.js:391` |
| GET | `/api/haipay/me` | `requireWalletAuth` | `backend/routes/haipay.js:408` |
| GET | `/api/shipping/provider` | — | `backend/routes/shipping.js:19` |
| GET | `/api/shipping/provinces` | — | `backend/routes/shipping.js:24` |
| GET | `/api/shipping/districts` | — | `backend/routes/shipping.js:28` |
| GET | `/api/shipping/wards` | — | `backend/routes/shipping.js:33` |
| POST | `/api/shipping/calculate` | `protect` | `backend/routes/shipping.js:43` |
| GET | `(/api/users/me/addresses | /api/addresses)/` | `protect` | `backend/routes/address.js:57` |
| POST | `(/api/users/me/addresses | /api/addresses)/` | `protect` | `backend/routes/address.js:66` |
| PUT | `(/api/users/me/addresses | /api/addresses)/:id` | `protect` | `backend/routes/address.js:75` |
| PATCH | `(/api/users/me/addresses | /api/addresses)/:id/default` | `protect` | `backend/routes/address.js:93` |
| DELETE | `(/api/users/me/addresses | /api/addresses)/:id` | `protect` | `backend/routes/address.js:103` |
| POST | `/api/track` | `express.json({ limit: '64kb' })` | `backend/routes/track.js:222` |
| POST | `/api/track/merge` | `requireVerifiedUser` | `backend/routes/track.js:373` |
| GET | `/api/track/status` | — | `backend/routes/track.js:398` |
| GET | `/api/recommendations/recently-viewed` | `resolveUserIdentity` | `backend/routes/recommendations.js:16` |
| GET | `/api/recommendations/for-you` | `resolveUserIdentity` | `backend/routes/recommendations.js:35` |
| GET | `/api/recommendations/similar/:productId` | `resolveUserIdentity` | `backend/routes/recommendations.js:54` |
| GET | `/api/recommendations/also-viewed/:productId` | `resolveUserIdentity` | `backend/routes/recommendations.js:74` |
| GET | `/api/recommendations/related-to-recent` | `resolveUserIdentity` | `backend/routes/recommendations.js:94` |
| GET | `/api/posts` | — | `admin/app.js:306` |
| GET | `/api/user-posts/:userId` | — | `admin/app.js:317` |
| POST | `/api/posts` | `upload.single("image")` | `admin/app.js:328` |
| GET | `/api/posts/:id` | — | `admin/app.js:348` |
| POST | `/api/users/register` | — | `admin/app.js:360` |
| POST | `/api/users/login` | — | `admin/app.js:384` |
| GET | `/api/categories` | — | `admin/app.js:401` |
| GET | `/login` | — | `admin/app.js:413` |
| POST | `/login` | — | `admin/app.js:415` |
| POST | `/register` | — | `admin/app.js:447` |
| GET | `/logout` | — | `admin/app.js:494` |
| GET | `/dashboard` | `checkLogin` | `admin/app.js:499` |
| GET | `/` | `checkLogin` | `admin/app.js:535` |
| GET | `/admin/revenue` | `checkLogin` | `admin/app.js:679` |
| GET | `/admin/withdrawals` | `checkLogin` | `admin/app.js:699` |
| POST | `/admin/withdrawals/approve/:id` | `checkLogin` | `admin/app.js:725` |
| POST | `/admin/withdrawals/reject/:id` | `checkLogin` | `admin/app.js:735` |
| GET | `/orders` | `checkLogin` | `admin/app.js:755` |
| GET | `/order/:id` | `checkLogin` | `admin/app.js:771` |
| POST | `/admin/orders/delete/:id` | `checkLogin` | `admin/app.js:786` |
| POST | `/orders/update-status/:id` | `checkLogin` | `admin/app.js:803` |
| POST | `/api/admin/${action}/:orderId` | `checkLogin` | `admin/app.js:815` |
| GET | `/admin/reports` | `checkLogin` | `admin/app.js:826` |
| GET | `/admin/chat` | `checkLogin` | `admin/app.js:843` |
| GET | `/api/admin/support/conversations` | `checkLogin` | `admin/app.js:852` |
| GET | `/api/admin/support/messages/:customerId` | `checkLogin` | `admin/app.js:887` |
| POST | `/api/admin/support/messages/:customerId` | `checkLogin` | `admin/app.js:906` |
| GET | `/api/admin/notifications` | `checkLogin` | `admin/app.js:936` |
| GET | `/api/notifications` | `checkLogin` | `admin/app.js:950` |
| POST | `/api/admin/notifications/read` | `checkLogin` | `admin/app.js:965` |
| GET | `/api/admin/unread-chats` | `checkLogin` | `admin/app.js:975` |
| GET | `/api/admin/test-notif` | `checkLogin` | `admin/app.js:985` |
| GET | `/posts` | `checkLogin` | `admin/app.js:1004` |
| POST | `/api/admin/posts/approve/:id` | `checkLogin` | `admin/app.js:1024` |
| POST | `/api/admin/posts/hide/:id` | `checkLogin` | `admin/app.js:1034` |
| POST | `/post/approve/:id` | `checkLogin` | `admin/app.js:1044` |
| POST | `/post/delete/:id` | `checkLogin` | `admin/app.js:1053` |
| GET | `/users` | `checkLogin` | `admin/app.js:1063` |
| GET | `/admin/seller-applications` | `checkLogin` | `admin/app.js:1072` |
| POST | `/admin/approve-seller/:id` | `checkLogin` | `admin/app.js:1083` |
| POST | `/admin/reject-seller/:id` | `checkLogin` | `admin/app.js:1096` |
| POST | `/api/admin/users/toggle-lock/:id` | `checkLogin` | `admin/app.js:1108` |
| POST | `/users/delete/:id` | `checkLogin` | `admin/app.js:1123` |
| GET | `/api/admin/settings/auto-approve` | `checkLogin` | `admin/app.js:1141` |
| POST | `/api/admin/settings/toggle-auto-approve` | `checkLogin` | `admin/app.js:1150` |
| GET | `/users/edit/:id` | `checkLogin` | `admin/app.js:1161` |
| POST | `/users/edit/:id` | `checkLogin` | `admin/app.js:1171` |
| GET | `/categories` | `checkLogin` | `admin/app.js:1189` |
| POST | `/categories/add` | `checkLogin`, `upload.single("image")` | `admin/app.js:1198` |
| GET | `/categories/create` | `checkLogin` | `admin/app.js:1212` |
| GET | `/categories/edit/:id` | `checkLogin` | `admin/app.js:1216` |
| POST | `/categories/edit/:id` | `checkLogin`, `upload.single("image")` | `admin/app.js:1226` |
| POST | `/categories/delete/:id` | `checkLogin` | `admin/app.js:1242` |
| GET | `/admin/behavior-analytics` | `checkLogin` | `admin/app.js:1252` |
| GET | `/admin/analytics` | `checkLogin` | `admin/routes/analytics.js:93` |
| GET | `/admin/analytics/api/:section` | `checkLogin` | `admin/routes/analytics.js:104` |
