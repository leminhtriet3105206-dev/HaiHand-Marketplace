// ============================================================================
// Cụm chức năng: Ví HaiPay & thanh toán (VNPay)
// Nghiệp vụ rút tiền ví HaiPay (nguyên tử, idempotent).
// ============================================================================
/**
 * A2 – Nghiệp vụ rút tiền ví HaiPay, nguyên tử và idempotent.
 *
 * Quy tắc:
 * - Trừ số dư bằng $inc với điều kiện walletBalance >= amount (không đọc-rồi-ghi).
 * - Đổi trạng thái lệnh rút bằng cổng nguyên tử 'Đang xử lý' -> 'Thành công' | 'Thất bại'.
 * - Từ chối lệnh rút luôn hoàn tiền đúng một lần.
 */
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Transaction = require('../models/Transaction');

const MIN_WITHDRAW = 50000;
const MAX_WITHDRAW = 500000000;
const WITHDRAW = 'Rút tiền';
const PENDING = 'Đang xử lý';
const SUCCESS = 'Thành công';
const FAILED = 'Thất bại';

class WalletError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function parseAmount(raw) {
  const n = typeof raw === 'string' ? Number(raw.trim()) : raw;
  if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n)) {
    throw new WalletError(400, 'Số tiền rút phải là số nguyên (VND)', 'INVALID_AMOUNT');
  }
  if (n < MIN_WITHDRAW) throw new WalletError(400, 'Số tiền rút tối thiểu là 50.000đ!', 'AMOUNT_TOO_SMALL');
  if (n > MAX_WITHDRAW) throw new WalletError(400, 'Số tiền rút vượt quá hạn mức cho phép', 'AMOUNT_TOO_LARGE');
  return n;
}

async function verifyWalletPin(userId, pin) {
  const holder = await User.findById(userId).select('+walletPin');
  if (!holder) throw new WalletError(404, 'Không tìm thấy người dùng', 'USER_NOT_FOUND');
  if (!holder.walletPin) {
    throw new WalletError(428, 'Bạn chưa thiết lập mã PIN ví. Vui lòng tạo mã PIN trước khi rút tiền.', 'WALLET_PIN_NOT_SET');
  }
  const ok = typeof pin === 'string' && pin.trim() !== '' && await bcrypt.compare(pin.trim(), holder.walletPin);
  if (!ok) throw new WalletError(401, 'Mã PIN ví không chính xác', 'WALLET_PIN_INVALID');
}

/** Tạo lệnh rút: kiểm PIN, trừ ví nguyên tử, tạo Transaction 'Đang xử lý'. */
async function requestWithdrawal({ userId, amount: rawAmount, pin, bankName, bankAccount }) {
  const amount = parseAmount(rawAmount);
  const cleanBankName = String(bankName || '').trim().slice(0, 100);
  const cleanAccount = String(bankAccount || '').trim().slice(0, 40);
  if (!cleanBankName || !/^[0-9A-Za-z-]{4,40}$/.test(cleanAccount)) {
    throw new WalletError(400, 'Vui lòng nhập đúng tên ngân hàng và số tài khoản', 'INVALID_BANK');
  }

  await verifyWalletPin(userId, pin);

  const updated = await User.findOneAndUpdate(
    { _id: userId, walletBalance: { $gte: amount } },
    { $inc: { walletBalance: -amount } },
    { new: true }
  );
  if (!updated) throw new WalletError(400, 'Số dư ví không đủ để rút!', 'INSUFFICIENT_BALANCE');

  try {
    const transaction = await Transaction.create({
      user: userId,
      type: WITHDRAW,
      amount,
      status: PENDING,
      description: `Rút tiền về NH: ${cleanBankName} - STK: ${cleanAccount}`
    });
    return { user: updated, transaction, amount, bankName: cleanBankName };
  } catch (err) {
    // Không ghi được lệnh rút -> trả lại tiền để không mất tiền của khách
    await User.updateOne({ _id: userId }, { $inc: { walletBalance: amount } });
    throw err;
  }
}

/** Admin duyệt lệnh rút (đã chuyển khoản thủ công). */
async function approveWithdrawal(transactionId) {
  const tx = await Transaction.findOneAndUpdate(
    { _id: transactionId, type: WITHDRAW, status: PENDING },
    { $set: { status: SUCCESS } },
    { new: true }
  );
  if (!tx) throw new WalletError(409, 'Lệnh rút không tồn tại hoặc đã được xử lý', 'ALREADY_PROCESSED');
  return tx;
}

/** Admin từ chối lệnh rút: cổng 'Đang xử lý' -> 'Thất bại', rồi hoàn tiền đúng 1 lần. */
async function rejectWithdrawal(transactionId, { reason } = {}) {
  const tx = await Transaction.findOneAndUpdate(
    { _id: transactionId, type: WITHDRAW, status: PENDING },
    { $set: { status: FAILED } },
    { new: true }
  );
  if (!tx) throw new WalletError(409, 'Lệnh rút không tồn tại hoặc đã được xử lý', 'ALREADY_PROCESSED');

  const amount = Math.round(Number(tx.amount) || 0);
  await User.updateOne({ _id: tx.user }, { $inc: { walletBalance: amount } });
  const refund = await Transaction.create({
    user: tx.user,
    type: 'Hoàn tiền',
    amount,
    status: SUCCESS,
    description: `Hoàn tiền lệnh rút #${String(tx._id).slice(-6).toUpperCase()} bị từ chối${reason ? `: ${String(reason).slice(0, 200)}` : ''}`
  });
  return { transaction: tx, refund, amount };
}

/** Đặt mã PIN ví lần đầu, hoặc đổi PIN khi nhập đúng PIN cũ. */
async function setWalletPin(userId, { pin, currentPin }) {
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin.trim())) {
    throw new WalletError(400, 'Mã PIN phải gồm đúng 6 chữ số', 'INVALID_PIN');
  }
  const holder = await User.findById(userId).select('+walletPin');
  if (!holder) throw new WalletError(404, 'Không tìm thấy người dùng', 'USER_NOT_FOUND');
  if (holder.walletPin) {
    const ok = typeof currentPin === 'string' && await bcrypt.compare(currentPin.trim(), holder.walletPin);
    if (!ok) throw new WalletError(401, 'Mã PIN hiện tại không chính xác', 'WALLET_PIN_INVALID');
  }
  const hashed = await bcrypt.hash(pin.trim(), 10);
  await User.updateOne({ _id: userId }, { $set: { walletPin: hashed } });
  return true;
}

module.exports = {
  WalletError,
  MIN_WITHDRAW,
  requestWithdrawal,
  approveWithdrawal,
  rejectWithdrawal,
  setWalletPin,
  parseAmount
};
