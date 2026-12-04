// Duyệt seller cho tài khoản đang sở hữu sản phẩm nhưng bị kẹt ở sellerStatus 'none'
// (do migration C2C -> B2C lúc khởi động server trước đây đặt mọi user cũ về 'none').
// Không đụng tới tài khoản 'pending' / 'rejected' / đã 'approved'.
//
//   node scripts/migrations/approve-product-owners.js                  # chỉ liệt kê (dry-run)
//   node scripts/migrations/approve-product-owners.js --apply          # duyệt tất cả
//   node scripts/migrations/approve-product-owners.js --apply --user <id> [--user <id2>]
require('dotenv').config();
const mongoose = require('mongoose');
const { approveProductOwners } = require('../../utils/sellerBackfill');

function parseArgs(argv) {
  const userIds = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--user' && argv[i + 1]) userIds.push(argv[(i += 1)]);
  }
  return { apply: argv.includes('--apply'), userIds: userIds.length ? userIds : null };
}

async function main() {
  const { apply, userIds } = parseArgs(process.argv.slice(2));
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGO_URI');
    process.exit(1);
  }
  await mongoose.connect(uri);
  try {
    const users = await approveProductOwners({
      filter: { $or: [{ sellerStatus: 'none' }, { sellerStatus: { $exists: false } }, { sellerStatus: null }] },
      userIds,
      dryRun: !apply
    });
    const label = apply ? 'Đã duyệt seller' : '[dry-run] Sẽ duyệt seller';
    console.log(`${label}: ${users.length} tài khoản`);
    for (const u of users) console.log(`  - ${u._id}  ${u.name}`);
    if (!apply && users.length) console.log('Chạy lại với --apply để ghi vào DB.');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
