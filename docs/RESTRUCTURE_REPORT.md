# RESTRUCTURE – báo cáo cuối

Nhánh `refactor/restructure`, từ mốc ban đầu đến hết R8. Không push. Chi tiết từng bước trong `docs/RESTRUCTURE_LOG.md`.

## 1. Commit theo bước

### R0 (3 commit)

- refactor(R0): split Express app into backend/app.js, server.js only connects DB and listens
- chore(R0): add scripts/dev/dump-routes.js and docs/routes.before.txt
- docs(R0): RESTRUCTURE_LOG with baseline checks

### R1 (3 commit)

- refactor(R1): remove junk files
- chore(R1): untrack generated files and add .gitignore (same effect as r1-untrack.ps1)
- docs(R1): RESTRUCTURE_LOG for R1

### R2 (4 commit)

- refactor(R2): move root test files into backend/test/
- refactor(R2): npm test runs every test/**/*.test.js (Jest config + test:node)
- test(R2): c7_track disables mongoose buffering so Jest exits 0
- docs(R2): RESTRUCTURE_LOG for R2

### R3 (2 commit)

- refactor(R3): move inline models from app.js to backend/models/
- docs(R3): RESTRUCTURE_LOG for R3 part 1

### R4 (3 commit)

- test(R4): retarget admin-app tests to the backend admin portal
- refactor(R4): remove the separate admin app, admin is served by backend on port 4000
- docs(R4): RESTRUCTURE_LOG for R3 close and R4

### R5 (16 commit)

- refactor(R5): move requireAdmin, requireAdminJWT, requireSelfParam to middleware/adminGuards.js
- refactor(R5): move support chat routes to routes/support.js
- refactor(R5): move chatbot and image search routes to routes/chatbot.js
- refactor(R5): move VNPay and HaiPay payment routes to routes/payments.js
- refactor(R5): move notification routes to routes/notifications.js
- refactor(R5): move reviews routes to routes/reviews.js
- refactor(R5): move reports routes to routes/reports.js
- refactor(R5): move favorites routes to routes/favorites.js
- refactor(R5): move cart routes to routes/cart.js
- refactor(R5): move users routes to routes/users.js
- refactor(R5): move auth routes to routes/auth.js
- refactor(R5): move orders routes to routes/orders.js
- refactor(R5): move posts routes to routes/posts.js
- refactor(R5): move adminApi routes to routes/adminApi.js
- refactor(R5): remove imports app.js no longer uses
- docs(R5): log the route split

### R6 (4 commit)

- refactor(R6): rename backend/analytics to backend/tracking
- refactor(R6): move the old frontend tracker to src/analytics/legacyTracker.js
- docs(R6): describe backend/tracking vs analytics/ and the two frontend trackers
- docs(R6): log the tracking rename

### R7 (13 commit)

- refactor(R7): remove unused Header/Footer components
- refactor(R7): move info pages to pages/info
- refactor(R7): move login and register pages to pages/auth
- refactor(R7): move buyer pages to pages/buyer
- refactor(R7): move HaiPay pages to pages/haipay and SellerRegistration to pages/seller
- refactor(R7): move header, footer and floating widgets to components/layout
- refactor(R7): move route guards to components/auth
- refactor(R7): move order components to components/order
- refactor(R7): move product components to components/product
- refactor(R7): move Button, Toast, ConfirmModal to components/common
- refactor(R7): keep frontend tests next to the code they test
- docs(R7): describe the frontend folders, .jsx and test conventions
- docs(R7): log the frontend reorganization

### R8 (7 commit)

- refactor(R8): group backend/scripts into migrations, seed, image-search, audit, dev
- refactor(R8): move the cosine report generators to docs/tools
- refactor(R8): move designs/ and stitch_haihand/ to docs/design
- refactor(R8): move Start-HaiHand-Mobile.ps1 to mobile/scripts
- docs(R8): add backend/scripts/README.md
- docs(R8): rewrite README; move recommendation-engine details to docs/RECOMMENDATIONS.md
- docs(R8): log R8, routes.after and final report

Mã commit trên máy bạn sẽ khác vì `git am` tạo commit mới; tên commit giống hệt.

Ghi chú: commit `chore(R1): untrack generated files ...` trong nhánh này tương ứng với script `r1-untrack.ps1` mà bạn chạy trên máy (không có trong bộ patch R1).

## 2. Đường dẫn cũ → mới

### Code dời trong file (không phải đổi tên file)

| Cũ | Mới | Bước |
|---|---|---|
| `backend/server.js` (tạo app, middleware, route) | `backend/app.js`; `server.js` chỉ còn kết nối DB + listen | R0 |
| Model inline `Category`, `Revenue`, `Review`, `UserNotification`, `Report`, `Follow` trong `backend/server.js` | `backend/models/<Tên>.js` | R3 |
| `requireAdmin`, `requireAdminJWT`, `requireSelfParam` trong `server.js` | `backend/middleware/adminGuards.js` | R5 |
| Route chat hỗ trợ `/api/support/*` | `backend/routes/support.js` | R5 |
| Chatbot, tìm bằng ảnh | `backend/routes/chatbot.js` | R5 |
| VNPay, nạp ví / verify HaiPay | `backend/routes/payments.js` | R5 |
| `/api/notifications/*` | `backend/routes/notifications.js` | R5 |
| `POST /api/reviews` | `backend/routes/reviews.js` | R5 |
| `POST /api/reports` | `backend/routes/reports.js` | R5 |
| `/api/users/favorites` | `backend/routes/favorites.js` | R5 |
| `/api/users/cart` | `backend/routes/cart.js` | R5 |
| Hồ sơ, theo dõi, ví, rút tiền, PIN | `backend/routes/users.js` | R5 |
| Đăng ký, đăng nhập, OTP | `backend/routes/auth.js` | R5 |
| Đơn hàng người mua/người bán | `backend/routes/orders.js` | R5 |
| Bài đăng, banner, danh mục | `backend/routes/posts.js` | R5 |
| `/api/admin/*`, `GET /api/settings` | `backend/routes/adminApi.js` | R5 |
| Phần chi tiết hệ thống gợi ý trong `README.md` | `docs/RECOMMENDATIONS.md` | R8 |

`POST /api/checkout` vẫn ở `backend/app.js`.

### File đổi tên / dời

Mọi file đã dời (git nhận là đổi tên), theo bước. Thư mục con của `docs/design/` liệt kê theo thư mục vì nội dung bên trong không đổi.

### R2

| Cũ | Mới |
|---|---|
| `backend/phase0_infra.test.js` | `backend/test/phase0_infra.test.js` |
| `backend/shippingController.test.js` | `backend/test/shippingController.test.js` |
| `backend/webhook.test.js` | `backend/test/webhook.test.js` |

### R6

| Cũ | Mới |
|---|---|
| `backend/analytics/eventSpec.js` | `backend/tracking/eventSpec.js` |
| `backend/analytics/track.js` | `backend/tracking/track.js` |
| `frontend/src/utils/tracker.js` | `frontend/src/analytics/legacyTracker.js` |

### R7

| Cũ | Mới |
|---|---|
| `frontend/src/pages/AboutPage.js` | `frontend/src/pages/info/AboutPage.js` |
| `frontend/src/pages/CareersPage.js` | `frontend/src/pages/info/CareersPage.js` |
| `frontend/src/pages/CommunityStandardsPage.js` | `frontend/src/pages/info/CommunityStandardsPage.js` |
| `frontend/src/pages/DisputeResolutionPage.js` | `frontend/src/pages/info/DisputeResolutionPage.js` |
| `frontend/src/pages/EnvironmentalImpactPage.js` | `frontend/src/pages/info/EnvironmentalImpactPage.js` |
| `frontend/src/pages/FAQPage.js` | `frontend/src/pages/info/FAQPage.js` |
| `frontend/src/pages/FeeStructurePage.js` | `frontend/src/pages/info/FeeStructurePage.js` |
| `frontend/src/pages/HelpCenterPage.js` | `frontend/src/pages/info/HelpCenterPage.js` |
| `frontend/src/pages/PrivacyPage.js` | `frontend/src/pages/info/PrivacyPage.js` |
| `frontend/src/pages/SafeBuyingGuidePage.js` | `frontend/src/pages/info/SafeBuyingGuidePage.js` |
| `frontend/src/pages/TermsPage.js` | `frontend/src/pages/info/TermsPage.js` |
| `frontend/src/pages/LoginPage.js` | `frontend/src/pages/auth/LoginPage.js` |
| `frontend/src/pages/RegisterPage.js` | `frontend/src/pages/auth/RegisterPage.js` |
| `frontend/src/pages/CartPage.js` | `frontend/src/pages/buyer/CartPage.js` |
| `frontend/src/pages/ChatPage.js` | `frontend/src/pages/buyer/ChatPage.js` |
| `frontend/src/pages/CreatePostPage.js` | `frontend/src/pages/buyer/CreatePostPage.js` |
| `frontend/src/pages/EditPostPage.js` | `frontend/src/pages/buyer/EditPostPage.js` |
| `frontend/src/pages/FavoritesPage.js` | `frontend/src/pages/buyer/FavoritesPage.js` |
| `frontend/src/pages/FollowPage.js` | `frontend/src/pages/buyer/FollowPage.js` |
| `frontend/src/pages/HomePage.js` | `frontend/src/pages/buyer/HomePage.js` |
| `frontend/src/pages/ImageSearchPage.css` | `frontend/src/pages/buyer/ImageSearchPage.css` |
| `frontend/src/pages/ImageSearchPage.js` | `frontend/src/pages/buyer/ImageSearchPage.js` |
| `frontend/src/pages/InboxPage.js` | `frontend/src/pages/buyer/InboxPage.js` |
| `frontend/src/pages/PaymentResultPage.js` | `frontend/src/pages/buyer/PaymentResultPage.js` |
| `frontend/src/pages/ProductDetailPage.js` | `frontend/src/pages/buyer/ProductDetailPage.js` |
| `frontend/src/pages/ProductListPage.js` | `frontend/src/pages/buyer/ProductListPage.js` |
| `frontend/src/pages/ProfilePage.js` | `frontend/src/pages/buyer/ProfilePage.js` |
| `frontend/src/pages/PublicProfile.js` | `frontend/src/pages/buyer/PublicProfile.js` |
| `frontend/src/pages/HaiPayPage.js` | `frontend/src/pages/haipay/HaiPayPage.js` |
| `frontend/src/pages/HaiPayResult.js` | `frontend/src/pages/haipay/HaiPayResult.js` |
| `frontend/src/pages/HaiPayReturn.jsx` | `frontend/src/pages/haipay/HaiPayReturn.jsx` |
| `frontend/src/pages/SellerRegistration.jsx` | `frontend/src/pages/seller/SellerRegistration.jsx` |
| `frontend/src/components/AppFooter.js` | `frontend/src/components/layout/AppFooter.js` |
| `frontend/src/components/AppHeader.js` | `frontend/src/components/layout/AppHeader.js` |
| `frontend/src/components/FloatingAIChat.js` | `frontend/src/components/layout/FloatingAIChat.js` |
| `frontend/src/components/FloatingAdminChat.js` | `frontend/src/components/layout/FloatingAdminChat.js` |
| `frontend/src/components/PostAdFAB.js` | `frontend/src/components/layout/PostAdFAB.js` |
| `frontend/src/components/RequireAuth.js` | `frontend/src/components/auth/RequireAuth.js` |
| `frontend/src/components/SellerProtectedRoute.js` | `frontend/src/components/auth/SellerProtectedRoute.js` |
| `frontend/src/components/OrderDetailModal.js` | `frontend/src/components/order/OrderDetailModal.js` |
| `frontend/src/components/OrderTrackingTimeline.jsx` | `frontend/src/components/order/OrderTrackingTimeline.jsx` |
| `frontend/src/components/OrderTrackingTimeline.test.jsx` | `frontend/src/components/order/OrderTrackingTimeline.test.jsx` |
| `frontend/src/components/ShippingDashboard.jsx` | `frontend/src/components/order/ShippingDashboard.jsx` |
| `frontend/src/components/ConditionBadge.js` | `frontend/src/components/product/ConditionBadge.js` |
| `frontend/src/components/ProductCard.js` | `frontend/src/components/product/ProductCard.js` |
| `frontend/src/components/RecommendationSection.js` | `frontend/src/components/product/RecommendationSection.js` |
| `frontend/src/components/Button.js` | `frontend/src/components/common/Button.js` |
| `frontend/src/components/ConfirmModal.js` | `frontend/src/components/common/ConfirmModal.js` |
| `frontend/src/components/Toast.js` | `frontend/src/components/common/Toast.js` |
| `frontend/src/analytics/__tests__/tracker.test.js` | `frontend/src/analytics/tracker.test.js` |

### R8

| Cũ | Mới |
|---|---|
| `backend/scripts/audit-cloudinary-images.js` | `backend/scripts/audit/audit-cloudinary-images.js` |
| `backend/scripts/audit-duplicate-product-images.js` | `backend/scripts/audit/audit-duplicate-product-images.js` |
| `backend/scripts/audit-product-image-health.js` | `backend/scripts/audit/audit-product-image-health.js` |
| `backend/scripts/check-categories.js` | `backend/scripts/audit/check-categories.js` |
| `backend/scripts/check-cloudinary-access.js` | `backend/scripts/audit/check-cloudinary-access.js` |
| `backend/scripts/check-vector-coverage.js` | `backend/scripts/audit/check-vector-coverage.js` |
| `backend/scripts/evaluate-chatbot.js` | `backend/scripts/audit/evaluate-chatbot.js` |
| `backend/scripts/inspect-atlas-post-columns.js` | `backend/scripts/audit/inspect-atlas-post-columns.js` |
| `backend/scripts/inspect-atlas-post-fields.js` | `backend/scripts/audit/inspect-atlas-post-fields.js` |
| `backend/scripts/inspect-image-rank.js` | `backend/scripts/audit/inspect-image-rank.js` |
| `backend/scripts/report-duplicate-listings.js` | `backend/scripts/audit/report-duplicate-listings.js` |
| `backend/scripts/report-image-improvement.js` | `backend/scripts/audit/report-image-improvement.js` |
| `backend/scripts/test-related-query.js` | `backend/scripts/dev/test-related-query.js` |
| `backend/scripts/IMAGE-ENN.md` | `backend/scripts/image-search/IMAGE-ENN.md` |
| `backend/scripts/calibrate-image-pair-scores.js` | `backend/scripts/image-search/calibrate-image-pair-scores.js` |
| `backend/scripts/embed-amazon-images.js` | `backend/scripts/image-search/embed-amazon-images.js` |
| `backend/scripts/evaluate-image-candidates.js` | `backend/scripts/image-search/evaluate-image-candidates.js` |
| `backend/scripts/evaluate-image-search.js` | `backend/scripts/image-search/evaluate-image-search.js` |
| `backend/scripts/evaluate-image-text-ranks.js` | `backend/scripts/image-search/evaluate-image-text-ranks.js` |
| `backend/scripts/evaluate-reviewed-image-catalog.js` | `backend/scripts/image-search/evaluate-reviewed-image-catalog.js` |
| `backend/scripts/export-image-training-data.js` | `backend/scripts/image-search/export-image-training-data.js` |
| `backend/scripts/index-rag-products.js` | `backend/scripts/image-search/index-rag-products.js` |
| `backend/scripts/setup-image-enn.js` | `backend/scripts/image-search/setup-image-enn.js` |
| `backend/scripts/snapshot-image-catalog.js` | `backend/scripts/image-search/snapshot-image-catalog.js` |
| `backend/scripts/train-image-reranker.js` | `backend/scripts/image-search/train-image-reranker.js` |
| `backend/scripts/verify-amazon-image-search.js` | `backend/scripts/image-search/verify-amazon-image-search.js` |
| `backend/scripts/verify-official-image-search.js` | `backend/scripts/image-search/verify-official-image-search.js` |
| `backend/scripts/backfill-message-seller.js` | `backend/scripts/migrations/backfill-message-seller.js` |
| `backend/scripts/map-all-categories.js` | `backend/scripts/migrations/map-all-categories.js` |
| `backend/scripts/migrate-c2c-to-b2c.js` | `backend/scripts/migrations/migrate-c2c-to-b2c.js` |
| `backend/scripts/migrate-messages.js` | `backend/scripts/migrations/migrate-messages.js` |
| `backend/scripts/migrate-product-status.js` | `backend/scripts/migrations/migrate-product-status.js` |
| `backend/scripts/normalize-categories.js` | `backend/scripts/migrations/normalize-categories.js` |
| `backend/scripts/normalize-demo-catalog.js` | `backend/scripts/migrations/normalize-demo-catalog.js` |
| `backend/scripts/repair-demo-product-images.js` | `backend/scripts/migrations/repair-demo-product-images.js` |
| `backend/scripts/repair-household-categories.js` | `backend/scripts/migrations/repair-household-categories.js` |
| `backend/scripts/repair-incomplete-image-embeddings.js` | `backend/scripts/migrations/repair-incomplete-image-embeddings.js` |
| `backend/scripts/repair-vehicle-demo-images.js` | `backend/scripts/migrations/repair-vehicle-demo-images.js` |
| `backend/scripts/unify-catalog-categories.js` | `backend/scripts/migrations/unify-catalog-categories.js` |
| `backend/scripts/amazon-import-preflight.js` | `backend/scripts/seed/amazon-import-preflight.js` |
| `backend/scripts/apply-official-product-images.js` | `backend/scripts/seed/apply-official-product-images.js` |
| `backend/scripts/collect-official-product-images.js` | `backend/scripts/seed/collect-official-product-images.js` |
| `backend/scripts/import-amazon-demo.js` | `backend/scripts/seed/import-amazon-demo.js` |
| `backend/scripts/localize-amazon-import.js` | `backend/scripts/seed/localize-amazon-import.js` |
| `backend/scripts/prepare-amazon-vietnamese.js` | `backend/scripts/seed/prepare-amazon-vietnamese.js` |
| `backend/scripts/prepare-official-product-images.js` | `backend/scripts/seed/prepare-official-product-images.js` |
| `backend/scripts/review-amazon-vietnamese.js` | `backend/scripts/seed/review-amazon-vietnamese.js` |
| `backend/scripts/seed-behavior-demo.js` | `backend/scripts/seed/seed-behavior-demo.js` |
| `backend/scripts/seed-complete-catalog.js` | `backend/scripts/seed/seed-complete-catalog.js` |
| `backend/scripts/seed-rich-catalog.js` | `backend/scripts/seed/seed-rich-catalog.js` |
| `backend/scripts/create-cosine-docx.py` | `docs/tools/create-cosine-docx.py` |
| `backend/scripts/render-cosine-docx.ps1` | `docs/tools/render-cosine-docx.ps1` |
| `designs/ai-analysis-canvas/ (3 file)` | `docs/design/ai-analysis-canvas/` |
| `designs/ai-analysis-slides/ (14 file)` | `docs/design/ai-analysis-slides/` |
| `designs/haihand-ai-database/ (20 file)` | `docs/design/haihand-ai-database/` |
| `designs/haihand-buyer-mobile/ (6 file)` | `docs/design/haihand-buyer-mobile/` |
| `designs/haihand-project-report/ (23 file)` | `docs/design/haihand-project-report/` |
| `stitch_haihand/ (26 file)` | `docs/design/mobile-stitch/` |
| `Start-HaiHand-Mobile.ps1` | `mobile/scripts/Start-HaiHand-Mobile.ps1` |


## 3. Đã xóa

| Đã xóa | Lý do | Bước |
|---|---|---|
| `backend/{`, `backend/test_upload.js`, `backend/test_chatbot.js`, `backend/extract_routes.js`, `frontend/src/pages/fix_url.py`, `frontend/src/pages/gen_edit.py`, `backend/dummy.jpg`, `backend/real_valid.jpg`, `backend/valid_test.jpg` | File rác / script thử một lần, không được tham chiếu | R1 |
| `backend/.playwright-cli/`, mọi `__pycache__/`, `*.pyc` | File sinh ra khi chạy | R1 |
| Khỏi git nhưng **giữ trên máy**: `repomix-output.xml`, `output/`, `frontend/build/`, `backend/uploads/` | File sinh ra / dữ liệu riêng; thêm vào `.gitignore` | R1 |
| `backend/test/phase1/a2_adminAppWithdraw.test.js` | Chỉ test app admin riêng; backend đã có test tương đương (`a2_withdraw`) | R4 |
| `admin/` (41 file) và service `admin` trong `docker-compose.yml` | Trang admin trùng với backend (views, analytics, public giống hệt); bạn chọn một trang admin duy nhất ở cổng 4000 | R4 |
| Route `GET /api/user-posts/:userId` (chỉ có ở app admin) | Không cần đăng nhập, không chỗ nào gọi; không chuyển sang backend | R4 |
| `frontend/src/components/Header.js`, `Footer.js`, `Header.css` | Không được import ở đâu; bạn chọn giữ AppHeader/AppFooter | R7 |

Không xóa file dữ liệu người dùng (thiết kế, báo cáo): `designs/`, `stitch_haihand/`, công cụ tạo báo cáo chỉ được dời.

**Nhắc lại:** `repomix-output.xml` có khóa Cloudinary thật và vẫn nằm trong lịch sử git. Hãy đổi khóa Cloudinary.

## 4. Các quyết định [HỎI TÔI]

| Bước | Câu hỏi | Lựa chọn của bạn |
|---|---|---|
| R1 | Xử lý `backend/uploads`, `frontend/build`, `repomix-output.xml`, `output/` | Gỡ khỏi git, giữ trên máy (theo khuyến nghị) |
| R3 | Model của `admin/` khác backend | Gộp khi bỏ app admin ở R4 |
| R4 | Cổng trang admin | Backend phục vụ ở cổng 4000, bỏ 4001 |
| R6 | Tracker cũ `src/utils/tracker.js` | Giữ, dời thành `src/analytics/legacyTracker.js` (nó là nguồn dữ liệu của gợi ý sản phẩm) |
| R7 | Bộ header/footer | Giữ AppHeader/AppFooter, xóa Header/Footer không dùng |
| R8 | Đưa `designs/`, `stitch_haihand/` ra khỏi repo | Giữ trong repo, dời vào `docs/design/` |

## 5. Tiêu chí hoàn thành

| Tiêu chí | Kết quả |
|---|---|
| `docs/routes.after.txt` giống `docs/routes.before.txt` trừ thay đổi đã ghi | Đạt. 218 dòng cũ giống hệt; thêm 13 dòng `ROUTER / [router]` do R5 tách router (không đổi route nào). Bản theo thứ tự mount qua kiểm tra thứ tự. R4 không thêm route nào. |
| Test backend chạy toàn bộ, không ít hơn mốc ban đầu | `npm test`: 41 suite, Jest 237 + node 26, thoát 0. Mốc ban đầu Jest 242 (thoát 1, không chạy tới node test); bớt 7 test chỉ dành cho app admin đã bỏ ở R4, thêm 2 test ở R2. |
| Frontend build không lỗi mới | Đạt: 22 cảnh báo, giống mốc ban đầu |
| pytest analytics | 6/6 |
| Không còn model ngoài `backend/models/`; không còn view/route admin trùng | Đạt cho code chạy (app, routes, services). Còn lại: `scripts/seed/seed-complete-catalog.js` và `seed-rich-catalog.js` khai báo `Category` dự phòng (`mongoose.models.Category \|\| mongoose.model(...)`) với schema riêng không bắt buộc `image`; đổi sang `models/Category.js` có thể làm seed lỗi, nên để nguyên và ghi lại. |
| `backend/server.js` < 150 dòng | 42 dòng (`app.js` 245 dòng) |
| Không còn file rác trong git | Đạt (`git ls-files -ci --exclude-standard` rỗng) |
| `npm ci` chạy được ở `backend/` và `frontend/` | Đạt (thử trên bản sạch) |
| `docker-compose up` với cấu hình mới | `docker compose config` hợp lệ (backend, frontend; analytics theo profile). Chưa chạy `up` thật ở đây. |
| `docs/RESTRUCTURE_LOG.md` đủ R0–R8 | Đạt |

## 6. Việc bạn cần làm

- Áp patch từng bước (R0 → R8), chạy `r1-untrack.ps1` sau patch R1.
- Đổi khóa Cloudinary (lộ trong `repomix-output.xml` cũ).
- Bấm thử với DB thật: trang admin, đăng nhập, đăng tin, giỏ hàng, đặt hàng, thanh toán, chat, chatbot, gợi ý, HaiPay.
- Điền cột "Đã chạy" trong `backend/scripts/README.md`.
- Tùy bạn: sửa 4 test frontend lỗi sẵn; sửa sắp xếp theo `date` trong trang admin; bỏ origin `localhost:4001` khỏi CORS; bỏ biến `DB_URL` không dùng trong `server.js`.
