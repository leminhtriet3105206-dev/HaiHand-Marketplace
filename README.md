# HaiHand Marketplace

Sàn thương mại điện tử nhiều người bán cho đồ cũ và đồ tái sử dụng tại Việt Nam: web cho người mua và người bán, trang quản trị, ứng dụng di động cho người mua, ví HaiPay, thanh toán VNPay, giao hàng GHN, trợ lý AI (chatbot, tìm kiếm bằng ảnh) và gợi ý sản phẩm theo hành vi.
.\Start-HaiHand-Mobile.ps1 
npx expo start --go --android
## Cấu trúc thư mục

```
HaiHand-Marketplace/
├─ backend/                 # API Express + Socket.IO, cổng 4000; phục vụ luôn trang admin (EJS)
│  ├─ server.js             # kết nối MongoDB + listen
│  ├─ app.js                # tạo app, middleware, mount routes, socket
│  ├─ routes/  controllers/  services/  models/  middleware/  socket/  utils/
│  ├─ tracking/             # ghi sự kiện product analytics (eventSpec, trackServerEvent)
│  ├─ views/  public/       # trang admin
│  ├─ scripts/{migrations,seed,image-search,audit,dev}/   # xem backend/scripts/README.md
│  └─ test/                 # Jest + node:test
├─ frontend/                # React (create-react-app), cổng 3000
│  └─ src/
│     ├─ pages/{info,auth,buyer,seller,checkout,haipay}/
│     ├─ components/{layout,auth,order,product,chat,common}/
│     └─ analytics/  api/  context/  hooks/  config/  utils/
├─ analytics/               # pipeline Python tổng hợp số liệu (+ event_spec.json)
├─ mobile/                  # ứng dụng Expo / React Native cho người mua
├─ docs/                    # tài liệu; docs/design/ (thiết kế), docs/tools/ (công cụ tạo báo cáo)
├─ docker-compose.yml
└─ package.json             # npm start: chạy frontend + backend cùng lúc
```

`backend/tracking/` (Node, ghi sự kiện) và `analytics/` (Python, tổng hợp) là hai phần khác nhau. Frontend có hai tracker: `src/analytics/tracker.js` (product analytics, cần người dùng đồng ý) và `src/analytics/legacyTracker.js` (sự kiện hành vi cho gợi ý sản phẩm, chỉ gửi khi tracker mới cho phép; giữ danh sách "vừa xem" và lựa chọn tắt theo dõi).

## Yêu cầu

- Node.js 22 (backend; image Docker `node:22-slim`), Node.js 20 trở lên cho frontend
- Python 3.12 cho `analytics/` (không bắt buộc)
- MongoDB; tìm kiếm vector (chatbot, tìm bằng ảnh) cần MongoDB Atlas có Vector Search
- Tùy chọn: LM Studio (mô hình AI), Cloudinary (ảnh), tài khoản VNPay sandbox, GHN, Firebase, SMTP
- Mobile: Android Studio + emulator, xem `mobile/README.md`

## Biến môi trường

| File | Dùng cho |
|---|---|
| `backend/.env` (mẫu: `backend/.env.example`) | Backend, đồng thời được analytics trong Docker đọc |
| `frontend/.env` | `REACT_APP_API_URL`, `REACT_APP_FIREBASE_*` |
| `analytics/.env` (mẫu: `analytics/.env.example`) | Pipeline Python, ghi đè `backend/.env` |

Backend tối thiểu cần `MONGO_URI`. Khi `NODE_ENV=production` bắt buộc có `JWT_SECRET`, `SESSION_SECRET`, `VNP_HASHSECRET`, `VNP_TMNCODE`; ở môi trường khác, thiếu các biến này thì backend dùng giá trị ngẫu nhiên tạm thời và in cảnh báo. Các nhóm biến khác: `CLOUDINARY_*`, `VNP_*`, `GHN_*` (và `SHIPPING_PROVIDER=mock` để thử không cần GHN), `FIREBASE_*`, `SMTP_*`/`EMAIL_*`, `LM_STUDIO_URL`, `AI_MODEL`, `EMBEDDING_MODEL`, `IMAGE_*`, `CORS_ORIGINS`, `FRONTEND_URL`, `COOKIE_SECURE`.

Không đưa file `.env` vào git.

## Cài đặt và chạy (máy local)

```powershell
# Backend: http://localhost:4000 (trang admin: http://localhost:4000/login)
cd backend
npm ci
npm start

# Frontend: http://localhost:3000
cd frontend
npm ci
npm start

# Hoặc chạy cả hai từ thư mục gốc
npm install
npm start
```

Analytics (Python):

```powershell
cd analytics
pip install -r requirements.txt
python -m analytics.run --job all --since 60d
```

Mobile: chạy `.\mobile\scripts\Start-HaiHand-Mobile.ps1` từ thư mục gốc, hoặc `cd mobile && npm install && npx expo start`. Chi tiết trong `mobile/README.md`.

## Chạy bằng Docker

```powershell
Copy-Item backend/.env.example backend/.env   # rồi điền MONGO_URI, JWT_SECRET, ...
docker compose up --build                       # backend :4000, frontend :3000
docker compose --profile analytics up -d analytics   # thêm pipeline analytics (tùy chọn)
```

Trang admin do backend phục vụ ở `http://localhost:4000`, không còn app admin riêng.

## Chạy test

```powershell
cd backend
npm test                      # Jest + node:test
npm run test:integration      # cần MongoDB

cd frontend
npm test -- --watchAll=false

cd analytics
pytest
```

Quy ước frontend: file mới có JSX dùng đuôi `.jsx` (file `.js` cũ giữ nguyên); test đặt cạnh file được test, tên `<Tên>.test.js(x)`.

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| `docs/FEATURE_MAP.md` | Bản đồ cụm chức năng: file và API theo từng cụm |
| `docs/RECOMMENDATIONS.md` | Kiến trúc gợi ý và phân tích hành vi, API gợi ý, quyền riêng tư, dữ liệu demo |
| `docs/ANALYTICS.md`, `analytics/README.md` | Product analytics: từ điển sự kiện, pipeline Python |
| `backend/scripts/README.md` | Danh sách script và cách chạy |
| `backend/scripts/image-search/IMAGE-ENN.md` | Chỉ mục vector cho tìm kiếm bằng ảnh |
| `mobile/README.md` | Ứng dụng di động |
| `docs/RESTRUCTURE_LOG.md` | Nhật ký tái cấu trúc thư mục (R0–R8), bảng đường dẫn cũ → mới |
| `docs/FIX_LOG_*.md`, `FIX_MAIN_2911.md` | Nhật ký các đợt sửa lỗi |
| `docs/design/` | Thiết kế giao diện (web, mobile, slide báo cáo) |
| `docs/tools/` | Công cụ tạo báo cáo Word |
