/**
 * B2 – Chuẩn hóa trạng thái sản phẩm cũ về chữ thường.
 *
 *   PENDING / Pending / Chờ duyệt -> pending
 *   APPROVED                      -> active (out_of_stock nếu tồn kho 0)
 *   SOLD                          -> sold
 *   DELETED                       -> deleted
 *
 * KHÔNG tự chạy. Mặc định chỉ đếm (dry-run). Ghi thật:  node scripts/migrations/migrate-product-status.js --apply
 * Nên sao lưu collection 'posts' trước khi chạy với --apply.
 */
require('dotenv').config();
const mongoose = require('mongoose');

const MAP = {
  PENDING: 'pending',
  Pending: 'pending',
  'Chờ duyệt': 'pending',
  SOLD: 'sold',
  DELETED: 'deleted'
};

async function main() {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGO_URI');
  await mongoose.connect(uri);
  const posts = mongoose.connection.collection('posts');

  const plan = [];
  for (const [from, to] of Object.entries(MAP)) {
    plan.push({ filter: { status: from }, set: { status: to }, label: `${from} -> ${to}` });
  }
  plan.push({ filter: { status: 'APPROVED', stockQuantity: { $gt: 0 } }, set: { status: 'active' }, label: 'APPROVED (còn hàng) -> active' });
  plan.push({ filter: { status: 'APPROVED', $or: [{ stockQuantity: { $lte: 0 } }, { stockQuantity: { $exists: false } }] }, set: { status: 'out_of_stock' }, label: 'APPROVED (hết hàng) -> out_of_stock' });

  for (const step of plan) {
    const count = await posts.countDocuments(step.filter);
    if (apply && count > 0) {
      const res = await posts.updateMany(step.filter, { $set: step.set });
      console.log(`${step.label}: ${res.modifiedCount}/${count} đã cập nhật`);
    } else {
      console.log(`${step.label}: ${count} bản ghi${apply ? '' : ' (dry-run)'}`);
    }
  }
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err.message);
  try { await mongoose.disconnect(); } catch (e) { /* bỏ qua */ }
  process.exit(1);
});
