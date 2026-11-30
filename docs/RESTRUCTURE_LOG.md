# RESTRUCTURE_LOG

Nhật ký sắp xếp lại cấu trúc theo `RESTRUCTURE.md`. Nhánh: `refactor/restructure` (tạo từ trạng thái sau FIX_MAIN_2911 phase 1–3).
Bản tải lên không có `.git`, nên mỗi bước được giao dưới dạng patch (`git am`) cùng lệnh git cần chạy tay nếu patch không làm được.

## R0 – Chuẩn bị (2026-11-29)

### Việc đã làm

| Việc | File | Ghi chú |
|---|---|---|
| Tách app khỏi server | `backend/server.js` → `backend/app.js` (git ghi là copy/rename), `backend/server.js` viết lại | `app.js` giữ nguyên nội dung cũ của `server.js`, chỉ bỏ khối `DB_URL` + `connectDB()` (dời sang `server.js`) và `listen`. `app.js` export `{ app, server, io }`; `io` vẫn gắn vào cùng `http.Server` tạo trong `app.js`. |
| `server.js` mới | `backend/server.js` (42 dòng) | Chỉ `require('./app')`, `connectDB()`, `listen` khi chạy trực tiếp (`require.main === module`, như cũ), export lại `{ app, server, io }` để code/test cũ `require('../server')` vẫn chạy. |
| Test A8 | `backend/test/phase1/a8_secrets.test.js` | Quét thêm `app.js` (nơi giờ chứa code cũ của `server.js`) để test không bị yếu đi. |
| Script route | `backend/scripts/dev/dump-routes.js` (mới) | Nạp `app.js`, không kết nối DB, không listen. In `METHOD PATH [middleware]`, kể cả router con; `USE`/`ROUTER` cho middleware và router mount. Mặc định in đã sắp xếp; `--ordered` in theo thứ tự mount (dùng cho R5). `--app ./server.js` để nạp file khác. |
| Mốc route | `docs/routes.before.txt`, `docs/routes.before.ordered.txt` | 218 dòng mỗi file. |

Không dời hay xóa file nào khác. Không đổi URL, cổng, biến môi trường, collection.

### Kiểm tra bất biến của bước tách

- Chạy `dump-routes.js --app ./server.js` trên mã **trước khi tách** và `dump-routes.js` (nạp `app.js`) **sau khi tách**: cả bản sắp xếp lẫn bản theo thứ tự mount **giống hệt** (`diff` rỗng).
- Không còn route trùng METHOD + PATH nào bị che (đã kiểm tra trên bản `--ordered`). Các route trùng ở `server.js` mà RESTRUCTURE.md nhắc (khoảng dòng 273, 746, 756, 780, 791) đã được bỏ trong FIX_MAIN_2911 C8, nên R5 không còn gì phải xóa ở mục này.
- Khác biệt hành vi duy nhất: `connectDB()` giờ được gọi sau khi app mount xong route (trước đây gọi giữa file). Kết nối vốn bất đồng bộ và `listen` vẫn chạy sau cùng, nên không ảnh hưởng request.

### Mốc ban đầu (sau R0)

Môi trường: Node 22.23, Python 3.13, không có MongoDB và không có `.env` (bản tải lên không kèm `.env`).

| Kiểm tra | Kết quả |
|---|---|
| `cd backend && npm test` – phần Jest | 42/42 suite, **242/242 test pass**. Nhưng Jest **thoát mã 1** vì "Jest did not exit one second after the test run" và log "Cannot log after tests are done" (từ `routes/track.js` → `behaviorAnalysisService` chờ Mongo buffer 10s). Mã trước khi tách cũng thoát mã 1 y hệt, nên đây là lỗi có sẵn, không sửa ở R0. Hệ quả: `npm test` dừng ở `&&`, phần `node --test` không chạy. |
| `node --test test/chatbotRelevance.test.js test/password.test.js test/imageEnn.test.js` (chạy riêng) | **26/26 pass** |
| Test cần app `admin/` (`analyticsAdminPhase5`, `phase1/a2_adminAppWithdraw`, `phase1/a3_adminLogin`, `phase3/c2_admin`) | Chỉ pass khi đã `npm ci` trong `admin/`. Thiếu `admin/node_modules` thì 4 suite, 12 test đỏ ("Cannot find module 'express'"). Ghi lại cho R2/R4. |
| `cd frontend && npx react-scripts build` | Build được (exit 0), "Compiled with warnings": 22 cảnh báo ESLint ở 16 file. Đây là mốc để so ở R7. `npm ci` trong `frontend/` chạy được. |
| `cd analytics && python -m pytest -q` | **6/6 pass** |
| Khởi động thử backend `node server.js` (cổng 4000) | Khởi động được. Không có Mongo nên log "Thiếu MONGO_URI". `GET /api/posts` → 200 (có cảnh báo readyState 0). Socket.IO handshake `GET /socket.io/?EIO=4&transport=polling` → OK trên cùng cổng 4000, nghĩa là `io` vẫn gắn đúng `server`. `GET /login` (adminPortal) → 200. |
| Khởi động thử admin `node admin/app.js` (cổng 4001) | Khởi động được, `GET /login` → 200. |

Chưa kiểm tra được với MongoDB thật và `.env` thật. Bạn nên chạy lại `npm start` với `.env` của bạn một lần.

### Lỗi có sẵn phát hiện (chưa sửa)

1. `npm test` của backend thoát mã 1 dù mọi test Jest pass (xem trên), nên phần `node --test` không bao giờ chạy qua `npm test`. Xử lý ở R2 khi viết lại script test (ví dụ tách `test:jest`/`test:node`, hoặc sửa test track để chờ hết tác vụ nền) – sẽ hỏi trước nếu phải đụng logic.
2. `setInterval(runNightlyMaintenance)` nằm trong `app.js` (giữ nguyên vị trí cũ, có `.unref()`). Về vai trò thì nên thuộc `server.js`; để R5 quyết định, không đổi ở R0.
3. `DB_URL` trong `server.js` khai báo nhưng không dùng (có từ trước, giữ nguyên).

### Ghi chú về bản tải lên

- Không có `.gitignore`, `.env*`, `backend/.playwright-cli/`, `**/__pycache__/` trong bản tải lên (có thể do dotfile/thư mục bị bỏ khi tải). Repo thật của bạn có thể khác; R1 sẽ dùng lệnh có `--ignore-unmatch`.
- `frontend/build/` (14 file) và `backend/uploads/` (3 ảnh gif) đang nằm trong bản tải lên, tức nhiều khả năng đang được commit.

## R1 – Dọn rác khỏi git (2026-11-30)

Bạn đã duyệt kế hoạch R1 theo khuyến nghị: gỡ `backend/uploads/`, `frontend/build/`, `repomix-output.xml` và `output/` khỏi git nhưng giữ file trên máy.

### Xóa hẳn (patch `refactor(R1): remove junk files`)

| File | Lý do |
|---|---|
| `backend/{` | Output trợ giúp của playwright-cli bị ghi nhầm thành file |
| `backend/test_upload.js`, `backend/test_chatbot.js`, `backend/extract_routes.js` | Script nháp, không nằm trong `npm test`; `extract_routes.js` được thay bằng `scripts/dev/dump-routes.js` |
| `frontend/src/pages/fix_url.py`, `frontend/src/pages/gen_edit.py` | Script sửa/sinh code dùng một lần |
| `backend/dummy.jpg`, `backend/real_valid.jpg`, `backend/valid_test.jpg` | Ảnh test không test nào dùng (chỉ `test_upload.js` đọc `valid_test.jpg`), nên xóa thay vì dời vào `test/fixtures/` |

Trước khi xóa đã `git grep` toàn repo (frontend, mobile, admin, backend, analytics, docker-compose, Dockerfile, package.json, README, docs): không code nào tham chiếu, chỉ tài liệu FIX_MAIN_2911 nhắc tới.

### Gỡ khỏi git, giữ trên máy (script `r1-untrack.ps1`, commit `chore(R1): untrack generated files and add .gitignore`)

Patch không làm được "gỡ khỏi git mà giữ file", nên phần này là script PowerShell chạy sau khi áp patch.

| Đường dẫn | Lệnh | File trên máy |
|---|---|---|
| `repomix-output.xml` | `git rm --cached` | Giữ |
| `output/` | `git rm -r --cached` | Giữ (các script trong `backend/scripts/` ghi vào đây) |
| `frontend/build/` | `git rm -r --cached` | Giữ |
| `backend/uploads/` | `git rm -r --cached` | Giữ. Máy mới clone repo sẽ không có 3 ảnh gif này. |
| `backend/.playwright-cli/` | `git rm -r --ignore-unmatch` + xóa thư mục | Xóa (không có trong bản tải lên) |
| `**/__pycache__/`, `*.pyc` | `git rm --ignore-unmatch` + xóa thư mục trong `analytics/` | Xóa (không có trong bản tải lên) |

`.gitignore` ở gốc: script chỉ thêm dòng còn thiếu, không sửa dòng cũ: `**/__pycache__/`, `*.pyc`, `.playwright-cli/`, `repomix-output*.xml`, `output/`, `backend/uploads/`, `*.log`, `.DS_Store`, `frontend/build/`, `node_modules/`, `.env`. Hai dòng cuối không có trong RESTRUCTURE.md, thêm vì bản tải lên không có `.gitignore` nào để biết repo thật đã chặn chưa. Cuối script có bước liệt kê file vẫn được theo dõi dù khớp `.gitignore` (ví dụ `.env` nếu từng bị commit).

`backend/public/uploads/` và `admin/public/uploads/` không đụng tới; để R4 xử lý khi gộp admin.

`frontend/package-lock.json`: `npm ci` chạy được, không cần sửa.

**Việc bạn phải tự làm:** `repomix-output.xml` có khóa Cloudinary thật. Gỡ khỏi git không xóa nó khỏi lịch sử, nên phải đổi khóa Cloudinary.

### Kiểm tra sau R1

Đã chạy trên bản sao có áp patch R1 cùng các lệnh git tương đương script (script PowerShell chưa chạy được ở đây vì môi trường không có PowerShell).

| Kiểm tra | Mốc R0 | Sau R1 |
|---|---|---|
| `dump-routes` so với `docs/routes.before.txt` và bản `--ordered` | 218 dòng | Giống hệt |
| Jest backend | 242/242 (thoát mã 1, lỗi có sẵn) | 242/242 (thoát mã 1, như cũ) |
| `node --test` backend | 26/26 | 26/26 |
| `npm ci` + `npx react-scripts build` | Build được, 22 cảnh báo | Build được, 22 cảnh báo |
| `pytest` analytics | 6/6 | 6/6 |
| Backend 4000: `GET /api/posts`, Socket.IO handshake, `/login`; admin 4001 `/login` | 200 / OK / 200 / 200 | 200 / OK / 200 / 200 |

Sau khi build, `frontend/build/` không còn hiện trong `git status` (đã bị ignore).

## R2 – Gom test (2026-11-30)

### Việc đã làm

| Commit | Thay đổi |
|---|---|
| `refactor(R2): move root test files into backend/test/` | `git mv` `phase0_infra.test.js`, `shippingController.test.js`, `webhook.test.js` từ `backend/` vào `backend/test/`. Chỉ sửa đường dẫn `require`/`jest.mock`/`jest.requireActual` (`./x` → `../x`, `./test/phase2/…` → `./phase2/…`) và đường dẫn trong script test. |
| `refactor(R2): npm test runs every test/**/*.test.js` | `backend/package.json`: `test` = `npm run test:jest && npm run test:node`; `test:jest` = `jest --runInBand` với cấu hình `jest` (`testMatch: <rootDir>/test/**/*.test.js`, bỏ qua 3 file `node:test`); `test:node` = `chatbotRelevance`, `password`, `imageEnn`; `test:integration` = `node test/messageForward.integration.js`. `test:image` giữ nguyên. `test/phase3/c8_testScript.test.js` viết lại để kiểm tra cấu trúc mới: không còn `*.test.js` ở gốc, mỗi file `test/**/*.test.js` chạy đúng một lần (Jest hoặc `test:node`). |
| `test(R2): c7_track disables mongoose buffering so Jest exits 0` | Sửa lỗi có sẵn ghi ở R0: `routes/track.js` cập nhật hồ sơ hành vi ở nền, không có DB thì chờ buffer 10s rồi log sau khi Jest kết thúc, làm `jest` thoát mã 1 và `npm test` không chạy tới `node --test`. Chỉ sửa test (`mongoose.set('bufferCommands', false)` trong `c7_track.test.js`), không đụng code app. |

File test mới thêm vào `test/` sau này sẽ tự được Jest chạy, không cần sửa script. File dùng `node:test` thì phải thêm vào `test:node` và vào `testPathIgnorePatterns` (test C8 sẽ báo nếu quên).

### Số test

| | Trước R2 | Sau R2 |
|---|---|---|
| Jest | 42 suite, 242 test, thoát mã 1 | 42 suite, 244 test, thoát mã 0 (C8 từ 1 thành 3 test) |
| `node --test` | 26 (chỉ chạy được khi gọi riêng) | 26, chạy trong `npm test` |
| `npm test` | Thoát mã 1 | Thoát mã 0 |

### Ghi chú

- `test/messageForward.integration.js` cần MongoDB thật (`MONGO_URI` trong `backend/.env`) và backend đang chạy ở cổng 4000, nên tách thành `npm run test:integration`, không nằm trong `npm test`. Chưa chạy được ở đây (không có DB).
- 4 suite cần app `admin/` (`analyticsAdminPhase5`, `phase1/a2_adminAppWithdraw`, `phase1/a3_adminLogin`, `phase3/c2_admin`) vẫn chạy trong `npm test`, với điều kiện đã `npm ci` trong `admin/`. Không đánh dấu skip; R4 sẽ quyết định khi gộp admin.
- Jest vẫn in "did not exit one second after the test run" (còn timer/kết nối mở) nhưng thoát mã 0. Không sửa ở R2.
- `dump-routes` giống hệt `docs/routes.before.txt`. Không đụng frontend và analytics nên không chạy lại build và pytest.

## R3 – Một nguồn model duy nhất (2026-11-30, phần 1)

### Đã làm: model inline của backend

`refactor(R3): move inline models from app.js to backend/models/`: dời nguyên văn 6 model đang định nghĩa trong `backend/app.js` (trước là `server.js`) sang file riêng, `app.js` require lại đúng chỗ cũ.

| Model | File mới | Collection |
|---|---|---|
| Category | `backend/models/Category.js` | `categories` |
| Revenue | `backend/models/Revenue.js` | `revenues` |
| Review | `backend/models/Review.js` | `reviews` |
| UserNotification | `backend/models/UserNotification.js` | `usernotifications` |
| Report | `backend/models/Report.js` (giữ index unique `{reporter, post}` của C1) | `reports` |
| Follow | `backend/models/Follow.js` | `follows` |

Mỗi file vẫn dùng `mongoose.models.X || mongoose.model('X', …)`. Không còn định nghĩa model nào trong backend ngoài `backend/models/` (route và service không có model inline).

Kiểm tra: danh sách model đã đăng ký, collection, path và index của toàn bộ 22 model trước và sau giống hệt. `dump-routes` (bản sắp xếp và bản theo thứ tự mount) giống hệt. `npm test`: Jest 244/244, node 26/26, thoát mã 0.

### Chờ bạn quyết định: model của `admin/`

Bảng khác biệt 14 model admin so với backend và đề xuất hợp nhất nằm trong doc "R3: khác biệt model admin và backend". 4 model có khác biệt ảnh hưởng hành vi: Category (`image` bắt buộc ở backend), Post/Product và User (admin sắp xếp theo `date`), Message (admin dùng `timestamp`). Khuyến nghị: gộp khi bỏ app admin ở R4 thay vì sửa schema backend bây giờ.

### Lỗi có sẵn phát hiện (chưa sửa)

- `backend/routes/adminPortal.js` (dòng 699, 766, 893) và `admin/app.js` sắp xếp bài, người dùng, danh mục theo `date`, nhưng schema backend không có `date`, nên bản ghi do backend tạo bị xếp cuối danh sách. Nên sửa riêng bằng cách sắp xếp theo `createdAt`.
- `admin/app.js` tạo danh mục không ảnh với `image: ''`; nếu dùng schema backend (`image` bắt buộc) thì lưu lỗi và bị `catch` nuốt im lặng.

## R3 – kết thúc (2026-11-30)

Bạn chọn gộp model admin khi bỏ app admin ở R4. Schema trong `backend/models/` không đổi ở R3.

## R4 – Một trang admin duy nhất (2026-11-30)

Quyết định của bạn: bỏ app `admin/`, trang admin do backend phục vụ ở cổng 4000 (bỏ cổng 4001, phương án (a)).

### Đối chiếu route

Chạy `dump-routes` trên `admin/app.js` (68 dòng) và so với `docs/routes.before.txt`:

- 56 cặp METHOD + PATH của admin đều đã có trong backend (`routes/adminPortal.js`, `routes/adminAnalytics.js`, `app.js`). Bản backend là bản đã sửa ở FIX_MAIN_2911 (mật khẩu băm, CSRF, không có GET thay đổi dữ liệu, giải ngân/hoàn tiền qua `orderService`).
- `POST [/login, /api/users/login]` của admin chỉ là rate limiter; backend đã có `loginLimiter` cho các đường dẫn này.
- Chỉ có ở admin: `GET /api/user-posts/:userId`. **Không chuyển sang backend**: route không cần đăng nhập, trả mọi bài của một người (cả bài chờ duyệt, đã xóa), và không có chỗ nào gọi (frontend, mobile, view admin). Nếu bạn cần, sẽ thêm lại sau với kiểm tra quyền.
- Vì vậy **không có route nào được thêm vào backend**. `dump-routes` sau R4 giống hệt `docs/routes.before.txt`.

### View, tài nguyên tĩnh, model

- `admin/views/` giống hệt `backend/views/`, `admin/routes/analytics.js` giống hệt `backend/routes/adminAnalytics.js`, `admin/public/` giống hệt `backend/public/` (kiểm tra bằng `diff -r`). Không có file nào chỉ có ở admin, nên không phải chuyển gì.
- Không dời `backend/public/js` sang `backend/public/admin/` như RESTRUCTURE.md gợi ý, vì sẽ đổi URL `/js/admin-support-chat.js` mà view đang dùng. Ghi lại để làm cùng R7/R8 nếu bạn muốn.
- `admin/models/` (7 file) và 7 model inline trong `admin/app.js` bị xóa cùng app. Model chỉ còn ở `backend/models/`.

### File thay đổi

| Commit | Thay đổi |
|---|---|
| `test(R4): retarget admin-app tests to the backend admin portal` | `phase1/a3_adminLogin`: 4 test của app admin chuyển sang chạy trên backend (form `/login`, `/api/users/login`, `/api/users/register`). `phase3/c2_admin`: test cookie phiên chuyển sang backend; bỏ test CORS riêng và proxy 503 của app admin (CSRF, GET xóa, xóa đơn escrow đã có test cho backend trong cùng file). Xóa `phase1/a2_adminAppWithdraw` (backend đã có `phase1/a2_withdraw` phần admin duyệt/từ chối). `analyticsAdminPhase5` require `routes/adminAnalytics.js`. |
| `refactor(R4): remove the separate admin app` | Xóa `admin/` (41 file). `docker-compose.yml` bỏ service `admin`. `package.json` gốc bỏ `start-admin` khỏi `start`. README, `docs/ANALYTICS.md`, `backend/scripts/seed-behavior-demo.js`: địa chỉ admin là `http://localhost:4000`. Test `a8_secrets` không quét `admin/app.js` nữa. |

### Kiểm tra

| Kiểm tra | Trước R4 | Sau R4 |
|---|---|---|
| `dump-routes` (sắp xếp và theo thứ tự mount) | 218 dòng | Giống hệt |
| `npm test` backend | 42 suite, Jest 244, node 26, thoát 0 | 41 suite, Jest 237, node 26, thoát 0 (bớt 7 test chỉ dành cho app admin, xem trên) |
| `npm test` còn cần `npm ci` trong `admin/` | Có | Không |
| `docker compose config --services` | backend, frontend, admin | backend, frontend |
| Khởi động backend cổng 4000 | – | `GET /api/posts` 200, `/login` 200, `/`, `/admin/analytics`, `/admin/withdrawals`, `/orders` chuyển hướng về `/login` khi chưa đăng nhập, `/js/admin-support-chat.js` 200 |

Chưa kiểm thử thủ công được với dữ liệu thật (không có MongoDB): đăng nhập admin, dashboard, duyệt người bán, duyệt tin, đơn hàng (giải ngân/hoàn tiền), rút tiền, analytics, chat hỗ trợ. **Bạn cần tự bấm thử các trang này ở `http://localhost:4000` với DB thật.**

### Ghi chú

- Biến môi trường chỉ app admin dùng (`ADMIN_CORS_ORIGINS`, `BACKEND_API_URL`, và `PORT=4001`) không còn tác dụng; có thể xóa khỏi `.env` của bạn.
- `backend/middleware/security.js` vẫn cho phép origin `http://localhost:4001` trong CORS. Giữ nguyên để không đổi hành vi; có thể bỏ ở bước dọn sau.
- Lỗi có sẵn (đã ghi ở R3): trang admin sắp xếp bài, người dùng, danh mục theo `date` mà schema backend không có trường này.

## R5 – Tách route khỏi app.js (2026-11-30)

Mục tiêu: `server.js` < 150 dòng, `app.js` < 300 dòng, route nằm trong `backend/routes/*`, mount đúng thứ tự cũ. Kết quả: `server.js` 42 dòng (không đổi từ R0), `app.js` từ 2.547 dòng còn **245 dòng**.

### Cách làm

- Mỗi nhóm route được cắt nguyên khối (Babel AST) từ `app.js` sang một file `routes/<tên>.js` dạng factory `createXRouter({ deps }) → express.Router()`. Thân route không đổi; chỉ đường dẫn `require('./…')` đổi thành `require('../…')` cho đúng vị trí file mới. Phụ thuộc cần đúng một instance chung (`upload`, `sendNotification`, `sendAdminNotification`) được truyền vào factory.
- Router được `app.use()` tại vị trí của route đầu tiên trong nhóm, nên thứ tự so với middleware và route khác giữ nguyên.
- Mỗi router một commit. Sau mỗi commit: `dump-routes --ordered` + công cụ kiểm thứ tự (cùng tập route, cùng danh sách middleware `USE`, mỗi route có cùng tập middleware chạy trước, không route nào bị đảo thứ tự với route khác có thể khớp cùng request), rồi `npm test`.

### File mới

| File | Route | Ghi chú |
|---|---|---|
| `middleware/adminGuards.js` | – | `requireAdmin`, `requireAdminJWT`, `requireSelfParam` (dời nguyên văn) |
| `routes/support.js` | 3 | Chat hỗ trợ |
| `routes/chatbot.js` | 2 | Chatbot, tìm bằng ảnh |
| `routes/payments.js` | 5 | VNPay, HaiPay (`sortObject`, `buildVnpayPaymentUrl`, hằng `vnp_*`) |
| `routes/notifications.js` | 4 | |
| `routes/reviews.js` | 1 | |
| `routes/reports.js` | 1 | |
| `routes/favorites.js` | 2 | |
| `routes/cart.js` | 4 | |
| `routes/users.js` | 12 | Hồ sơ, theo dõi, rút tiền, ... |
| `routes/auth.js` | 5 | Đăng ký, đăng nhập, OTP |
| `routes/orders.js` | 6 | Đơn hàng người mua/người bán |
| `routes/posts.js` | 8 | Bài đăng, banner, danh mục |
| `routes/adminApi.js` | 18 | `/api/admin/*` và `GET /api/settings` |

Thứ tự mount trong `app.js` (sau các router có từ trước): adminPortal, adminApi, posts, users, auth, payments, orders, reviews, notifications, reports, favorites, cart, `/api/messages`, support, chatbot.

### Giữ lại trong app.js

- `app.post('/api/checkout', protect, processCheckout)`: đưa vào `routes/orders.js` sẽ làm route này đứng trước middleware của router adminPortal (khác thứ tự so với trước), nên để nguyên chỗ cũ.
- Middleware chung, Socket.IO, cấu hình Cloudinary/multer, session, CSRF, lịch chạy bảo trì hằng đêm.
- Commit cuối bỏ các import không còn dùng (quét phạm vi biến bằng Babel). Mọi module bị bỏ khỏi `app.js` vẫn được router hoặc service khác nạp. `initSocket(io)` vẫn được gọi (chỉ bỏ biến `socketHub` không dùng).

### Kiểm tra

| Kiểm tra | Trước R5 | Sau R5 |
|---|---|---|
| `dump-routes --ordered` + kiểm thứ tự | – | OK sau từng commit |
| `dump-routes` sắp xếp | 218 dòng | 231 dòng: 218 dòng cũ giống hệt + 13 dòng `ROUTER / [router]` (router mới mount không tiền tố) |
| `npm test` backend | 41 suite, Jest 237, node 26, thoát 0 | Giống hệt, thoát 0 |
| Khởi động backend (không DB) | – | `/login` 200, `GET /api/posts` 200, Socket.IO handshake OK |

`docs/routes.after.txt` sẽ tạo ở bước cuối dự án như RESTRUCTURE.md yêu cầu.

### Lỗi có sẵn phát hiện (chưa sửa)

Không có lỗi mới. Các lỗi đã ghi ở bước trước vẫn còn (sắp xếp theo `date` trong adminPortal, CORS còn cho `localhost:4001`, `DB_URL` trong `server.js` không dùng).

## R6 – Đổi tên cho rõ: tracking và analytics (2026-11-30)

Quyết định của bạn: **giữ** tracker cũ của frontend, dời thành `src/analytics/legacyTracker.js`.

Lý do khuyến nghị giữ (khác khuyến nghị ban đầu trong RESTRUCTURE.md): tracker cũ là nguồn duy nhất gửi sự kiện hành vi dạng legacy (`product_view`, `product_dwell`, `recommendation_impression/click`, `chat_product_click`) vào collection `UserEvent`, đầu vào của `behaviorAnalysisService` và `recommendationService`. Tracker mới ghi vào `analytics_events`, một collection khác. Bỏ tracker cũ sẽ làm gợi ý sản phẩm mất dữ liệu, tức là đổi hành vi. Lo ngại "gửi khi chưa đồng ý" đã được xử lý ở C7 (FIX_MAIN_2911): tracker cũ chỉ gửi khi `isTrackingAllowed()` của tracker mới trả về true.

### Thay đổi

| Commit | Thay đổi |
|---|---|
| `refactor(R6): rename backend/analytics to backend/tracking` | `git mv backend/analytics backend/tracking` (`eventSpec.js`, `track.js`). Sửa `require` ở `app.js`, `controllers/checkoutController.js`, `routes/{adminApi,auth,orders,payments,seller,track}.js` và 4 file test (gồm `jest.mock`/`jest.doMock`). `docs/ANALYTICS.md` sửa 2 đường dẫn. `require('../../analytics/event_spec.json')` trong `eventSpec.js` không đổi vì độ sâu thư mục giữ nguyên. |
| `refactor(R6): move the old frontend tracker to src/analytics/legacyTracker.js` | `git mv frontend/src/utils/tracker.js frontend/src/analytics/legacyTracker.js`; import `../analytics/tracker` thành `./tracker`; thêm 6 dòng ghi chú vai trò ở đầu file. Sửa import ở `HomePage`, `ProductDetailPage`, `PrivacyPage`, `RecommendationSection`, `FloatingAIChat`. Tên sự kiện và logic không đổi. |
| `docs(R6): ...` | README: bảng vai trò của `backend/tracking/`, `analytics/` (pipeline Python, giữ tên), hai tracker frontend; sửa tên file trong sơ đồ. |

`docs/FIX_LOG_*.md` vẫn nhắc đường dẫn cũ vì là nhật ký lịch sử, không sửa.

### Kiểm tra

| Kiểm tra | Kết quả |
|---|---|
| `dump-routes --ordered` + kiểm thứ tự | OK, không đổi so với R5 |
| `npm test` backend | 41 suite, Jest 237, node 26, thoát 0 (như R5) |
| `npx react-scripts build` | Thành công, 22 cảnh báo, giống hệt danh sách cảnh báo ở mốc ban đầu |
| `react-scripts test --watchAll=false` | 7 pass, 4 fail; trước R6 cũng đúng 4 test này fail (xem dưới) |
| pytest `analytics/` | 6/6 |
| Khởi động backend | `/login`, `GET /api/track/status`, `GET /api/posts` đều 200 |

### Lỗi có sẵn phát hiện (chưa sửa)

- Test frontend fail sẵn từ trước R6: `src/App.test.js` (test mặc định của create-react-app tìm chữ "learn react") và 3 test trong `src/pages/seller/SellerOrders.test.js` (GHN). Sẽ xem lại khi xử lý test frontend ở R7, nhưng không sửa logic.
- Ghi chú (không phải lỗi): `backend/tracking/eventSpec.js` đọc `../../analytics/event_spec.json`; trong Docker file này được mount vào `/analytics/event_spec.json` (docker-compose), nên đường dẫn tương đối vẫn đúng sau khi đổi tên (`/app/tracking` → `/analytics`).

## R7 – Frontend (2026-11-30)

Quyết định của bạn: giữ `AppHeader`/`AppFooter`. Đếm bằng `grep`: `AppHeader` được 26 trang import, `AppFooter` 27 trang; `Header.js`, `Footer.js` (và `Header.css`) không được import ở đâu cả (kể cả `App.js`). Vì vậy chỉ xóa 3 file này, không trang nào phải chuyển bộ header/footer.

### Cách làm

- Chỉ `git mv` và sửa đường dẫn import tương đối (`import`, `import()`, `jest.mock`) bằng script: mỗi import được phân giải theo vị trí cũ rồi tính lại theo vị trí mới. Không sửa dòng code nào khác (diff chỉ gồm dòng import: 179 thêm, 179 bớt trên 63 file).
- Một commit cho mỗi nhóm: `pages/info`, `pages/auth`, `pages/buyer`, `pages/haipay` + `SellerRegistration`, `components/layout`, `components/auth`, `components/order`, `components/product`, `components/common`, test.
- `FloatingAIChat`, `FloatingAdminChat` (cửa sổ chat nổi hiển thị trên mọi trang) xếp vào `components/layout/` cùng `PostAdFAB`; `components/chat/` giữ nguyên.
- Test: chọn kiểu **đặt cạnh file được test**. Chỉ dời `src/analytics/__tests__/tracker.test.js` thành `src/analytics/tracker.test.js`.
- Không đổi hàng loạt `.js` sang `.jsx`; README ghi quy ước file mới có JSX dùng `.jsx`.

### Đường dẫn cũ → mới (trong `frontend/src/`)

| Cũ | Mới |
|---|---|
| `analytics/__tests__/tracker.test.js` | `analytics/tracker.test.js` |
| `components/RequireAuth.js` | `components/auth/RequireAuth.js` |
| `components/SellerProtectedRoute.js` | `components/auth/SellerProtectedRoute.js` |
| `components/Button.js` | `components/common/Button.js` |
| `components/ConfirmModal.js` | `components/common/ConfirmModal.js` |
| `components/Toast.js` | `components/common/Toast.js` |
| `components/AppFooter.js` | `components/layout/AppFooter.js` |
| `components/AppHeader.js` | `components/layout/AppHeader.js` |
| `components/FloatingAIChat.js` | `components/layout/FloatingAIChat.js` |
| `components/FloatingAdminChat.js` | `components/layout/FloatingAdminChat.js` |
| `components/PostAdFAB.js` | `components/layout/PostAdFAB.js` |
| `components/OrderDetailModal.js` | `components/order/OrderDetailModal.js` |
| `components/OrderTrackingTimeline.jsx` | `components/order/OrderTrackingTimeline.jsx` |
| `components/OrderTrackingTimeline.test.jsx` | `components/order/OrderTrackingTimeline.test.jsx` |
| `components/ShippingDashboard.jsx` | `components/order/ShippingDashboard.jsx` |
| `components/ConditionBadge.js` | `components/product/ConditionBadge.js` |
| `components/ProductCard.js` | `components/product/ProductCard.js` |
| `components/RecommendationSection.js` | `components/product/RecommendationSection.js` |
| `pages/LoginPage.js` | `pages/auth/LoginPage.js` |
| `pages/RegisterPage.js` | `pages/auth/RegisterPage.js` |
| `pages/CartPage.js` | `pages/buyer/CartPage.js` |
| `pages/ChatPage.js` | `pages/buyer/ChatPage.js` |
| `pages/CreatePostPage.js` | `pages/buyer/CreatePostPage.js` |
| `pages/EditPostPage.js` | `pages/buyer/EditPostPage.js` |
| `pages/FavoritesPage.js` | `pages/buyer/FavoritesPage.js` |
| `pages/FollowPage.js` | `pages/buyer/FollowPage.js` |
| `pages/HomePage.js` | `pages/buyer/HomePage.js` |
| `pages/ImageSearchPage.css` | `pages/buyer/ImageSearchPage.css` |
| `pages/ImageSearchPage.js` | `pages/buyer/ImageSearchPage.js` |
| `pages/InboxPage.js` | `pages/buyer/InboxPage.js` |
| `pages/PaymentResultPage.js` | `pages/buyer/PaymentResultPage.js` |
| `pages/ProductDetailPage.js` | `pages/buyer/ProductDetailPage.js` |
| `pages/ProductListPage.js` | `pages/buyer/ProductListPage.js` |
| `pages/ProfilePage.js` | `pages/buyer/ProfilePage.js` |
| `pages/PublicProfile.js` | `pages/buyer/PublicProfile.js` |
| `pages/HaiPayPage.js` | `pages/haipay/HaiPayPage.js` |
| `pages/HaiPayResult.js` | `pages/haipay/HaiPayResult.js` |
| `pages/HaiPayReturn.jsx` | `pages/haipay/HaiPayReturn.jsx` |
| `pages/AboutPage.js` | `pages/info/AboutPage.js` |
| `pages/CareersPage.js` | `pages/info/CareersPage.js` |
| `pages/CommunityStandardsPage.js` | `pages/info/CommunityStandardsPage.js` |
| `pages/DisputeResolutionPage.js` | `pages/info/DisputeResolutionPage.js` |
| `pages/EnvironmentalImpactPage.js` | `pages/info/EnvironmentalImpactPage.js` |
| `pages/FAQPage.js` | `pages/info/FAQPage.js` |
| `pages/FeeStructurePage.js` | `pages/info/FeeStructurePage.js` |
| `pages/HelpCenterPage.js` | `pages/info/HelpCenterPage.js` |
| `pages/PrivacyPage.js` | `pages/info/PrivacyPage.js` |
| `pages/SafeBuyingGuidePage.js` | `pages/info/SafeBuyingGuidePage.js` |
| `pages/TermsPage.js` | `pages/info/TermsPage.js` |
| `pages/SellerRegistration.jsx` | `pages/seller/SellerRegistration.jsx` |

Đã xóa: `components/Header.js`, `components/Footer.js`, `components/Header.css` (không dùng).

### Kiểm tra

| Kiểm tra | Kết quả |
|---|---|
| Mọi import tương đối phân giải được file | OK sau từng commit |
| `npx react-scripts build` | Thành công, 22 cảnh báo, nội dung giống hệt trước (chỉ khác đường dẫn file) |
| `npm test -- --watchAll=false` | Chạy được: 7 pass, 4 fail; đúng 4 test đã fail trước R7 |
| Ảnh chụp Playwright trước/sau (22 đường dẫn, bản build tĩnh, chặn API) | Cả 22 ảnh giống hệt từng byte: `/`, `/login`, `/register`, `/products`, `/image-search`, `/terms`, `/privacy`, `/help-center`, `/faq`, `/about`, `/fee-structure`, `/seller-register`, `/haipay`, `/cart`, `/favorites`, `/profile`, `/create-post`, `/checkout`, `/payment-result`, `/haipay-result`, `/seller-channel/login`, `/post/abc` |

Không có backend khi chụp nên các trang cần đăng nhập (giỏ hàng, yêu thích, hồ sơ, đăng tin, thanh toán) đều chuyển về `/login`; phần nội dung sau đăng nhập bạn cần bấm thử với backend thật.

### Lỗi có sẵn phát hiện (chưa sửa)

- `src/App.test.js` là test mẫu của create-react-app, tìm chữ "learn react" không còn trên trang.
- `src/pages/seller/SellerOrders.test.js` (3 test GHN): render `SellerOrders` không bọc `<Router>` nên `useNavigate()` báo lỗi.
- Cả hai là lỗi của test, không phải của code; sửa chúng là thay đổi test, nên để bạn quyết định (có thể làm riêng sau R8).

## R8 – Scripts, tài liệu, README (2026-11-30)

Quyết định của bạn: giữ `designs/` và `stitch_haihand/` trong repo, dời vào `docs/design/` (hai thư mục chỉ khoảng 4,3 MB, 92 file; xóa cũng không làm repo nhẹ đi vì lịch sử git vẫn giữ).

### Thay đổi

| Commit | Thay đổi |
|---|---|
| `refactor(R8): group backend/scripts ...` | 50 file vào `migrations/` (12), `seed/` (11), `image-search/` (14, gồm `IMAGE-ENN.md`), `audit/` (12), `dev/` (thêm `test-related-query.js`). Script không khớp mẫu tên trong RESTRUCTURE.md được xếp theo việc chúng làm (ví dụ `apply-official-product-images` vào `seed/` cùng `prepare-official-product-images`). Đường dẫn trỏ ra ngoài `scripts/` thêm một `../`: `require('../models/...')`, `path.join(__dirname, '../.env')`, `'../../output'`, `'../data/...'`. Script kiểm tra đã so mọi đường dẫn `__dirname` và `require` trước/sau: cùng file đích. Đường dẫn tương đối theo thư mục đang đứng (`'../output/...'` khi chạy trong `backend/`) không đổi. `package.json`: 6 lệnh npm trỏ tới `scripts/image-search/`. |
| `refactor(R8): move the cosine report generators to docs/tools` | `create-cosine-docx.py` (dùng `Path(__file__).parents[2]`, vẫn là gốc repo), `render-cosine-docx.ps1` (đường dẫn theo thư mục đang đứng). Không sửa nội dung. |
| `refactor(R8): move designs/ and stitch_haihand/ to docs/design` | `designs/*` → `docs/design/*`, `stitch_haihand/` → `docs/design/mobile-stitch/`. Nội dung không đổi (không có liên kết tương đối ra ngoài thư mục). Sửa 2 liên kết trong `mobile/README.md`. |
| `refactor(R8): move Start-HaiHand-Mobile.ps1 to mobile/scripts` | `Push-Location (Join-Path $PSScriptRoot 'mobile')` → `(Join-Path $PSScriptRoot '..')`, vẫn vào `mobile/`. Sửa lệnh chạy trong `mobile/README.md`. |
| `docs(R8): add backend/scripts/README.md` | Mục đích, lệnh chạy, có ghi DB không; cột "Đã chạy" để bạn điền vì code không cho biết. |
| `docs(R8): rewrite README ...` | README mới: giới thiệu, sơ đồ thư mục, yêu cầu, biến môi trường, chạy local và docker-compose, chạy test, nơi để tài liệu. Phần kiến trúc gợi ý, API, quyền riêng tư, dữ liệu demo của README cũ chuyển nguyên sang `docs/RECOMMENDATIONS.md`. |

Không có `.env.example` trong bản upload (bản upload không chứa file bắt đầu bằng dấu chấm); README trỏ tới `backend/.env.example` và `analytics/.env.example` như tài liệu cũ.

### Kiểm tra cuối

| Kiểm tra | Kết quả |
|---|---|
| `docs/routes.after.txt` / `routes.after.ordered.txt` | 231 dòng: 218 dòng của `routes.before.txt` giống hệt + 13 dòng `ROUTER / [router]` (R5). Kiểm tra thứ tự: OK |
| `npm test` backend | 41 suite, Jest 237, node 26, thoát 0 |
| Frontend build | Thành công, 22 cảnh báo như mốc ban đầu |
| Test frontend | 7 pass, 4 fail (lỗi sẵn của test, xem R7) |
| pytest | 6/6 |
| `npm ci` backend, frontend (bản sạch) | Thành công |
| `docker compose config --services` | backend, frontend |
| `git ls-files -ci --exclude-standard` | Rỗng |

### Lỗi / việc còn lại (chưa sửa)

- `scripts/seed/seed-complete-catalog.js`, `seed-rich-catalog.js` khai báo model `Category` dự phòng với schema riêng (không bắt buộc `image`). Đổi sang `models/Category.js` có thể làm seed lỗi, nên giữ nguyên.

Báo cáo cuối: `docs/RESTRUCTURE_REPORT.md`.
