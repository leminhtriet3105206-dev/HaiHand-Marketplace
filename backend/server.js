// ============================================================================
// Cụm chức năng: Hạ tầng dùng chung
// Điểm chạy backend: kết nối MongoDB rồi listen cổng PORT (mặc định 4000).
// ============================================================================
// R0 (RESTRUCTURE): điểm khởi động backend, chỉ kết nối MongoDB và listen.
// App Express, middleware, route và Socket.IO được tạo trong app.js.
const mongoose = require('mongoose');
const { app, server, io } = require('./app');
const User = require('./models/User');

const DB_URL = process.env.MONGO_URI || process.env.MONGODB_URI;

const connectDB = async () => {
  const primaryUri = process.env.MONGO_URI || process.env.MONGODB_URI;

  if (!primaryUri) {
    console.error('❌ Thiếu biến môi trường MONGO_URI!');
    return false;
  }

  console.log('📡 Đang kết nối tới MongoDB Atlas...');
  try {
    await mongoose.connect(primaryUri);
    console.log('✅ Đã kết nối MongoDB Atlas thành công!');
    try {
      await User.updateMany(
        { $or: [{ sellerStatus: { $exists: false } }, { sellerStatus: null }] },
        { $set: { isSeller: false, sellerStatus: 'none' } }
      );
    } catch (migrateErr) {
      console.warn('B2C field default (non-blocking):', migrateErr.message);
    }
    return true;
  } catch (err) {
    console.error(`❌ Kết nối MongoDB Atlas thất bại: ${err.message}`);
    return false;
  }
};
// Không tự kết nối DB khi chạy test (jest dùng model giả lập), tránh chạm vào DB thật
if (process.env.NODE_ENV !== 'test') connectDB();

const PORT = process.env.PORT || 4000;
if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => console.log(`🚀 Hệ thống HaiHand đã sẵn sàng tại port ${PORT}`));
}

module.exports = { app, server, io };
