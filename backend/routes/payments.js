// ============================================================================
// Cụm chức năng: Ví HaiPay & thanh toán (VNPay)
// API thanh toán: nạp ví HaiPay qua VNPay, tạo URL VNPay, xác minh kết quả và IPN.
// ============================================================================
// R5 (RESTRUCTURE): thanh toán: VNPay (tạo URL, verify, IPN), nạp ví và verify HaiPay.
// Dời nguyên khối từ backend/app.js (trước là server.js), không sửa logic.
const express = require('express');
const { getVnpayHashSecret } = require('../utils/config');
const mongoose = require('mongoose');
const crypto = require('crypto');
const querystring = require('qs');
const Notification = require('../models/Notification');
const User = require('../models/User');
const Order = require('../models/Order');
const Transaction = require('../models/Transaction');
const PaymentSession = require('../models/PaymentSession');
const { settlePaymentSession } = require('../controllers/checkoutController');
const { buildVnpayPaymentUrl: buildSignedVnpayPaymentUrl, formatVnpayDate, verifyVnpayChecksumStrict } = require('../utils/vnpay');
const { trackServerEvent } = require('../tracking/track');
const { protectUserOrWallet } = require('../middleware/auth');

const MIN_DEPOSIT = 10000;
const MAX_DEPOSIT = 1000000000;

module.exports = function createPaymentsRouter() {
  const router = express.Router();

  // ==========================================
  // VNPAY CONFIGURATION & HELPERS
  // ==========================================
  const vnp_TmnCode = process.env.VNP_TMNCODE || "IYQYHLU4";

  const vnp_HashSecret = getVnpayHashSecret();

  const vnp_Url = process.env.VNP_URL || "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";

  const vnp_ReturnUrl = process.env.VNP_RETURNURL || "http://localhost:3000/haipay/return";

  function sortObject(obj) {
    let sorted = {};
    let str = [];
    let key;
    for (key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        str.push(encodeURIComponent(key));
      }
    }
    str.sort();
    for (key = 0; key < str.length; key++) {
      sorted[str[key]] = encodeURIComponent(obj[str[key]]).replace(/%20/g, "+");
    }
    return sorted;
  }

  function buildVnpayPaymentUrl({ orderId, amount, ipAddr = '127.0.0.1', orderInfo, returnUrl }) {
    return buildSignedVnpayPaymentUrl({ orderId, amount, ipAddr, orderInfo, returnUrl });
  }

  // ---------- Nạp ví HaiPay ----------
  // Bắt buộc đăng nhập (token HaiHand hoặc token Ví); người nạp lấy từ token, không tin userId trong body
  router.post('/api/haipay/deposit', protectUserOrWallet, async (req, res) => {
    try {
      const userId = String(req.user._id);
      const amount = Number(req.body && req.body.amount);
      if (!Number.isInteger(amount) || amount < MIN_DEPOSIT || amount > MAX_DEPOSIT) {
        return res.status(400).json({ message: `Số tiền nạp phải là số nguyên từ ${MIN_DEPOSIT.toLocaleString('vi-VN')} đ đến ${MAX_DEPOSIT.toLocaleString('vi-VN')} đ` });
      }
      let date = new Date();
      let createDate = formatVnpayDate(date);
      let txnRef = `NAP_${userId}_${createDate}`;

      let vnp_Params = {
        'vnp_Version': '2.1.0', 'vnp_Command': 'pay', 'vnp_TmnCode': vnp_TmnCode,
        'vnp_Locale': 'vn', 'vnp_CurrCode': 'VND', 'vnp_TxnRef': txnRef,
        'vnp_OrderInfo': 'Nap tien vao vi HaiPay cho User ' + userId,
        'vnp_OrderType': 'topup', 'vnp_Amount': amount * 100,
        'vnp_ReturnUrl': vnp_ReturnUrl,
        'vnp_IpAddr': req.ip || req.socket?.remoteAddress || '127.0.0.1',
        'vnp_CreateDate': createDate,
        'vnp_ExpireDate': formatVnpayDate(new Date(date.getTime() + 15 * 60 * 1000))
      };

      vnp_Params = sortObject(vnp_Params);
      let signData = querystring.stringify(vnp_Params, { encode: false });
      let hmac = crypto.createHmac("sha512", vnp_HashSecret);
      let signed = hmac.update(Buffer.from(signData, 'utf-8')).digest("hex");
      vnp_Params['vnp_SecureHash'] = signed;

      let paymentUrl = vnp_Url + '?' + querystring.stringify(vnp_Params, { encode: false });
      res.status(200).json({ paymentUrl });
    } catch (error) { res.status(500).json({ error: 'Lỗi nạp tiền!' }); }
  });

  router.post('/api/haipay/verify', async (req, res) => {
    try {
      const { txnRef, responseCode, amount, vnp_Params, secureHash } = req.body;

      if (!verifyVnpayChecksumStrict(vnp_Params, secureHash) ||
          vnp_Params.vnp_TmnCode !== vnp_TmnCode || vnp_Params.vnp_TxnRef !== txnRef ||
          vnp_Params.vnp_ResponseCode !== responseCode || vnp_Params.vnp_Amount !== String(amount) ||
          vnp_Params.vnp_TransactionStatus !== '00') {
        return res.status(400).json({ message: 'Kết quả VNPAY không hợp lệ.' });
      }

      if (responseCode === '00') {
        const parts = txnRef.split('_');
        const userId = parts[1];
        const actualAmount = parseInt(amount || req.body.amount) / 100;

        // Idempotency Check: Prevent duplicate credit via replay attack
        const existingTx = await Transaction.findOne({ txnRef });
        if (existingTx) {
          const currentUser = await User.findById(userId);
          return res.status(200).json({ message: 'Giao dịch đã được ghi nhận trước đó!', user: currentUser });
        }

        try {
          await Transaction.create({
            user: userId,
            type: 'Nạp tiền',
            amount: actualAmount,
            status: 'Thành công',
            txnRef,
            description: `Nạp tiền ví HaiPay qua VNPay (Mã GD: ${txnRef})`
          });
          const updatedUser = await User.findByIdAndUpdate(userId, { $inc: { walletBalance: actualAmount } }, { new: true });
          return res.status(200).json({ message: 'Nạp tiền thành công!', user: updatedUser });
        } catch (dupErr) {
          if (dupErr.code === 11000) {
            const currentUser = await User.findById(userId);
            return res.status(200).json({ message: 'Giao dịch đã được ghi nhận!', user: currentUser });
          }
          throw dupErr;
        }
      } else {
        res.status(400).json({ message: 'Giao dịch thất bại!' });
      }
    } catch (error) { res.status(500).json({ error: 'Lỗi xử lý ví!' }); }
  });

  // ---------- Thanh toán VNPay ----------
  router.post('/api/vnpay/create_payment_url', async (req, res) => {
    try {
      const { amount, orderId } = req.body;
      if (!orderId) {
        return res.status(400).json({ error: 'Thiếu mã đơn hàng (orderId)' });
      }
      const ipAddr = req.ip || req.socket?.remoteAddress || '127.0.0.1';
      const paymentUrl = buildVnpayPaymentUrl({
        orderId,
        amount: Number(amount) || 0,
        ipAddr
      });
      res.status(200).json({ paymentUrl: paymentUrl });
    } catch (error) {
      console.error('VNPAY create_payment_url Error:', error);
      res.status(500).json({ error: 'Lỗi tạo link VNPay' });
    }
  });

  router.post('/api/vnpay/verify', async (req, res) => {
    try {
      const { orderId, responseCode, vnp_Params, secureHash } = req.body;
      if (!orderId) return res.status(400).json({ message: 'Thiếu mã đơn hàng!' });

      if (!verifyVnpayChecksumStrict(vnp_Params, secureHash) ||
          vnp_Params.vnp_TmnCode !== vnp_TmnCode || vnp_Params.vnp_TxnRef !== orderId ||
          vnp_Params.vnp_ResponseCode !== responseCode) {
        return res.status(400).json({ message: 'Kết quả VNPAY không hợp lệ.' });
      }

      // 1. Check if orderId matches PaymentSession (Multi-Vendor Checkout parentOrderId)
      const session = await PaymentSession.findOne({ parentOrderId: orderId });
      if (session) {
        if (session.method !== 'VNPAY' || String(session.amount * 100) !== vnp_Params.vnp_Amount) {
          return res.status(400).json({ message: 'Số tiền hoặc phương thức thanh toán không khớp đơn hàng.' });
        }
        if (responseCode === '00' && vnp_Params.vnp_TransactionStatus === '00') {
          const result = await settlePaymentSession(orderId, {
            gatewayPayload: { vnp_Params, responseCode },
            paymentMethod: 'VNPAY'
          });
          return res.status(200).json({
            message: 'Giao dịch VNPay thành công!',
            parentOrderId: orderId,
            ordersCount: result.orders?.length || 0
          });
        } else {
          // B1: chỉ phiên còn 'pending' mới chuyển 'failed'; không đụng đơn đã thanh toán
          const failed = await PaymentSession.findOneAndUpdate(
            { parentOrderId: orderId, status: 'pending' },
            { $set: { status: 'failed', gatewayPayload: { vnp_Params, responseCode } } },
            { new: true }
          );
          if (!failed) return res.status(400).json({ message: 'Giao dịch thất bại hoặc đã bị khách hủy!' });

          await Order.updateMany(
            { _id: { $in: session.orderIds }, paymentStatus: 'unpaid' },
            { $set: { status: 'Cancelled', cancelledAt: new Date(), cancelReason: 'Thanh toán VNPay không thành công hoặc khách hủy' } }
          );
          for (const oid of session.orderIds || []) {
            trackServerEvent('payment_failed', { userId: session.buyer, props: { orderId: oid, method: 'VNPAY' } });
            trackServerEvent('order_cancelled', { userId: session.buyer, props: { orderId: oid, by: 'system' } });
          }
          return res.status(400).json({ message: 'Giao dịch thất bại hoặc đã bị khách hủy!' });
        }
      }

      // 2. Legacy fallback for single order
      const order = await Order.findById(orderId);
      if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });

      if (String(order.totalPrice * 100) !== vnp_Params.vnp_Amount || order.paymentMethod !== 'VNPAY') {
        return res.status(400).json({ message: 'Số tiền hoặc phương thức thanh toán không khớp đơn hàng.' });
      }
      if (responseCode === '00' && vnp_Params.vnp_TransactionStatus === '00') {
        order.paymentStatus = 'escrow';
        order.status = 'Pending';
        order.paidAt = new Date();
        await order.save();

        const user = await User.findById(order.buyer);
        if (user && user.cart && user.cart.length > 0) {
          const purchasedIds = (order.items || []).map((id) => id.toString());
          user.cart = user.cart.filter((c) => c.product && !purchasedIds.includes(c.product.toString()));
          await user.save();
        }

        await Notification.create({
          user: order.seller,
          title: '🎉 Bạn có đơn hàng mới!',
          message: `Khách hàng vừa thanh toán đơn hàng #${order._id.toString().slice(-6).toUpperCase()}. Hãy chuẩn bị hàng nhé!`,
          link: '/seller-channel/orders'
        });

        return res.status(200).json({ message: 'Giao dịch VNPay thành công!' });
      } else {
        order.status = 'Cancelled';
        order.cancelReason = 'Thanh toán VNPay thất bại hoặc bị hủy';
        await order.save();
        return res.status(400).json({ message: 'Giao dịch thất bại hoặc đã bị khách hủy!' });
      }
    } catch (error) {
      console.error("Lỗi Verify VNPay:", error);
      res.status(500).json({ error: 'Lỗi hệ thống khi xác nhận thanh toán: ' + error.message });
    }
  });

  router.get('/api/vnpay/vnpay_ipn', async (req, res) => {
    try {
      const vnp_Params = { ...req.query };
      const orderId = vnp_Params.vnp_TxnRef;
      const rspCode = vnp_Params.vnp_ResponseCode;

      if (!verifyVnpayChecksumStrict(vnp_Params, vnp_Params.vnp_SecureHash) || vnp_Params.vnp_TmnCode !== vnp_TmnCode) {
        return res.status(200).json({ RspCode: '97', Message: 'Fail Checksum' });
      }

      if (rspCode === '00' && vnp_Params.vnp_TransactionStatus === '00') {
          if (orderId && orderId.startsWith('NAP_')) {
            const parts = orderId.split('_');
            const userId = parts[1];
            const amount = parseInt(vnp_Params['vnp_Amount']) / 100;

            // Idempotency Check: Prevent duplicate credit via webhook retry/replay attack
            const existingTx = await Transaction.findOne({ txnRef: orderId });
            if (!existingTx) {
              try {
                await Transaction.create({
                  user: userId,
                  type: 'Nạp tiền',
                  amount,
                  status: 'Thành công',
                  txnRef: orderId,
                  description: `Nạp tiền ví HaiPay qua VNPay IPN (Mã GD: ${orderId})`
                });
                await User.findByIdAndUpdate(userId, { $inc: { walletBalance: amount } });
              } catch (dupErr) {
                if (dupErr.code !== 11000) {
                  console.error("Lỗi ghi nhận Transaction IPN:", dupErr);
                }
              }
            }
          } else if (orderId) {
            // Check if parentOrderId matches PaymentSession
            const session = await PaymentSession.findOne({ parentOrderId: orderId });
            if (session) {
              if (session.method !== 'VNPAY' || String(session.amount * 100) !== vnp_Params.vnp_Amount) {
                return res.status(200).json({ RspCode: '04', Message: 'Invalid amount or method' });
              }
              await settlePaymentSession(orderId, {
                gatewayPayload: vnp_Params,
                paymentMethod: 'VNPAY'
              });
            } else if (mongoose.isValidObjectId(orderId)) {
              const order = await Order.findById(orderId);
              if (order && order.paymentStatus !== 'escrow') {
                if (order.paymentMethod !== 'VNPAY' || String(order.totalPrice * 100) !== vnp_Params.vnp_Amount) {
                  return res.status(200).json({ RspCode: '04', Message: 'Invalid amount or method' });
                }
                order.paymentStatus = 'escrow';
                order.status = 'Pending';
                order.paidAt = new Date();
                await order.save();
              }
            }
          }
        res.status(200).json({ RspCode: '00', Message: 'Confirm Success' });
      } else {
        res.status(200).json({ RspCode: '00', Message: 'Confirm Success' });
      }
    } catch (error) {
      res.status(200).json({ RspCode: '99', Message: 'Unknown error' });
    }
  });

  return router;
};
