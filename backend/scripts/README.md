# backend/scripts

Script chạy tay, không chạy khi khởi động server. Chạy trong `backend/` (cần `backend/.env` có `MONGO_URI`):

```
cd backend
node scripts/<thư mục>/<tên>.js [tham số]
```

Nhiều script đọc/ghi thư mục `output/` ở gốc repo (không đưa vào git). Một số script dùng đường dẫn tương đối theo thư mục đang đứng (ví dụ `../output/...`), nên phải chạy từ `backend/`.

Cột "Ghi DB" lấy từ code: **có** = ghi MongoDB; **--apply** = script có cờ `--apply` để ghi thật (đọc code trước khi chạy). Cột "Đã chạy" để bạn điền: trong code không có dấu vết nào cho biết script đã chạy trên DB thật hay chưa. Không script nào bị xóa.

## migrations/ – sửa dữ liệu có sẵn (chạy một lần)

| Script | Mục đích | Ghi DB | Đã chạy |
|---|---|---|---|
| `migrate-messages.js` | A0: thêm `createdAt`/`updatedAt` cho tin nhắn cũ chỉ có `timestamp` | có | ? |
| `backfill-message-seller.js` | B1: điền `sellerId` cho tin nhắn cũ | có | ? |
| `migrate-product-status.js` | B2: chuẩn hóa trạng thái sản phẩm về chữ thường | --apply | ? (FIX_MAIN_2911 yêu cầu chạy) |
| `migrate-c2c-to-b2c.js` | Chuyển dữ liệu từ mô hình C2C sang B2C (user, đơn, bài đăng) | có | ? |
| `normalize-categories.js` | Gộp tên danh mục bài đăng về bộ chuẩn | có | ? |
| `map-all-categories.js` | Gán các danh mục còn lại vào bộ chuẩn | có | ? |
| `unify-catalog-categories.js` | Thống nhất danh mục catalog, ghi báo cáo vào `output/category-audit` | --apply | ? |
| `repair-household-categories.js` | Sửa danh mục một số bài đồ gia dụng đã kiểm tra | --apply | ? |
| `normalize-demo-catalog.js` | Chuẩn hóa catalog demo (ảnh, embedding) | --apply | ? |
| `repair-demo-product-images.js` | Sửa ảnh sản phẩm demo, tính lại embedding | --apply | ? |
| `repair-vehicle-demo-images.js` | Sửa ảnh một danh sách sản phẩm xe cộ demo cố định | có | ? |
| `repair-incomplete-image-embeddings.js` | Tính lại embedding ảnh cho 2 bài cố định, sao lưu trước vào `output/` | có | ? |

## seed/ – dữ liệu mẫu và nhập catalog

| Script | Mục đích | Ghi DB | Đã chạy |
|---|---|---|---|
| `seed-behavior-demo.js` | Dữ liệu hành vi mẫu cho gợi ý và analytics | có | ? |
| `seed-rich-catalog.js` | Catalog mẫu và sản phẩm liên quan | có | ? |
| `seed-complete-catalog.js` | Catalog mẫu đầy đủ, sửa danh mục | có | ? |
| `amazon-import-preflight.js` | Kiểm tra trước khi nhập dữ liệu Amazon (chỉ đọc) | không | ? |
| `prepare-amazon-vietnamese.js` | Chuẩn bị bản dịch tiếng Việt cho dữ liệu Amazon trong `output/` | không | ? |
| `review-amazon-vietnamese.js` | Xem lại bản dịch trong `output/` | không | ? |
| `import-amazon-demo.js` | Nhập sản phẩm Amazon demo | --apply | ? |
| `localize-amazon-import.js` | Việt hóa sản phẩm Amazon đã nhập | --apply | ? |
| `collect-official-product-images.js` | Thu thập ảnh sản phẩm chính hãng bằng Playwright vào `output/` | không | ? |
| `prepare-official-product-images.js` | Chuẩn bị ảnh chính hãng trong `output/official-images` | không | ? |
| `apply-official-product-images.js` | Gắn ảnh chính hãng vào sản phẩm, tính embedding | --apply | ? |

## image-search/ – tìm kiếm bằng ảnh và RAG

| Script | Mục đích | Ghi DB |
|---|---|---|
| `IMAGE-ENN.md` | Tài liệu chỉ mục vector ảnh | – |
| `setup-image-enn.js` | Tạo/kiểm tra chỉ mục vector ảnh (`npm run image:setup-enn` / `image:verify-enn`) | --apply |
| `index-rag-products.js` | Tạo embedding văn bản và ảnh cho sản phẩm (`npm run rag:index`) | có |
| `embed-amazon-images.js` | Tạo embedding ảnh cho sản phẩm Amazon đã nhập | có |
| `export-image-training-data.js` | Xuất dữ liệu huấn luyện (`npm run image:export-training`) | không |
| `train-image-reranker.js` | Huấn luyện reranker, ghi `backend/data/image-reranker.json` (`npm run image:train-reranker`) | không |
| `calibrate-image-pair-scores.js` | Tính điểm cặp ảnh đã duyệt | không |
| `snapshot-image-catalog.js` | Chụp catalog ảnh ra file JSON | không |
| `evaluate-image-search.js` | Đánh giá tìm bằng ảnh (`npm run image:eval`) | không |
| `evaluate-image-candidates.js`, `evaluate-image-text-ranks.js`, `evaluate-reviewed-image-catalog.js` | Các bài đánh giá xếp hạng | không |
| `verify-amazon-image-search.js`, `verify-official-image-search.js` | Kiểm tra tìm bằng ảnh trên dữ liệu Amazon / ảnh chính hãng | không |

## audit/ – kiểm tra, báo cáo (chỉ đọc DB)

| Script | Mục đích |
|---|---|
| `audit-cloudinary-images.js`, `audit-duplicate-product-images.js`, `audit-product-image-health.js` | Kiểm tra ảnh sản phẩm, ghi báo cáo vào `output/` |
| `check-categories.js` | In danh sách danh mục đang có |
| `check-cloudinary-access.js` | Kiểm tra cấu hình Cloudinary |
| `check-vector-coverage.js` | Tỉ lệ sản phẩm có embedding |
| `inspect-atlas-post-columns.js`, `inspect-atlas-post-fields.js` | Xem cấu trúc collection `posts` |
| `inspect-image-rank.js` | Xem thứ hạng tìm bằng ảnh của một truy vấn |
| `report-duplicate-listings.js` | Báo cáo tin đăng trùng |
| `report-image-improvement.js` | Báo cáo HTML về cải thiện tìm bằng ảnh |
| `evaluate-chatbot.js` | Đánh giá câu trả lời chatbot |

## dev/ – công cụ cho lập trình viên

| Script | Mục đích |
|---|---|
| `dump-routes.js` | In danh sách route để so sánh khi refactor (RESTRUCTURE) |
| `test-related-query.js` | Thử `getRelatedToRecent` với một truy vấn mẫu |

Công cụ tạo báo cáo Word (`create-cosine-docx.py`, `render-cosine-docx.ps1`) đã chuyển sang `docs/tools/`.
