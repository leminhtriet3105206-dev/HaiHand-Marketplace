// ============================================================================
// Cụm chức năng: Đặt hàng & đơn hàng
// Xử lý đặt hàng (POST /api/checkout): kiểm tra giỏ, giữ tồn kho, tạo đơn, phiên thanh toán VNPay/HaiPay/COD.
// ============================================================================
const mongoose = require('mongoose');
const User = require('../models/User');
const Order = require('../models/Order');
const PaymentSession = require('../models/PaymentSession');
const Transaction = require('../models/Transaction');
const { Product, Post } = require('../models/Product');
const Notification = require('../models/Notification');
const Settings = require('../models/Settings');
const { sendNotification } = require('../utils/notificationService');
const shippingService = require('../services/shipping');
const { pickAddressFields, isCompleteAddress, formatAddress } = require('../models/schemas/Address');
const { addAddressToUser } = require('../routes/address');
const { productOwnerId, displayProductName, orderSellerId, CATALOG_VISIBLE } = require('../utils/b2c');
const { buildVnpayPaymentUrl, normalizeIp } = require('../utils/vnpay');
const { recordServerEvent } = require('../services/behaviorAnalysisService');
const { trackServerEvent } = require('../tracking/track');
const { getPlatformFeePercent, computeOrderFees, orderSellerReceive } = require('../utils/fees');
const { isApprovedSeller } = require('../utils/sellerBackfill');

const PAYMENT_METHODS = ['COD', 'VNPAY', 'HAIPAY'];
const METHOD_FLAG = { COD: 'codEnabled', VNPAY: 'vnpayEnabled', HAIPAY: 'haipayEnabled' };

class CheckoutError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * B7: giữ kho nguyên tử cho từng dòng hàng. Lỗi ở dòng nào thì trả lại các dòng đã giữ.
 * lines: [{ productId, quantity, name }]
 */
async function reserveStock(lines) {
  const reserved = [];
  for (const line of lines) {
    const res = await Post.updateOne(
      { _id: line.productId, stockQuantity: { $gte: line.quantity } },
      { $inc: { stockQuantity: -line.quantity, quantity: -line.quantity } }
    );
    if (!res || !res.modifiedCount) {
      await releaseStock(reserved);
      throw new CheckoutError(409, `Sản phẩm "${line.name || line.productId}" không còn đủ ${line.quantity} cái trong kho.`);
    }
    reserved.push(line);
  }
  await markSoldOut(reserved.map((l) => l.productId));
  return reserved;
}

async function releaseStock(lines) {
  for (const line of lines) {
    await Post.updateOne({ _id: line.productId }, { $inc: { stockQuantity: line.quantity, quantity: line.quantity } });
    // Hết hàng do đơn này -> mở bán lại; sản phẩm chờ duyệt / bị ẩn giữ nguyên
    await Post.updateOne({ _id: line.productId, status: { $in: ['out_of_stock', 'sold'] }, stockQuantity: { $gt: 0 } }, { $set: { status: 'active' } });
  }
}

/**
 * Trừ kho cho một đơn chưa trừ (VNPAY sau khi thanh toán). Cổng stockDeducted false -> true
 * bảo đảm chỉ trừ một lần. Thiếu hàng -> không trừ âm, ghi stockShortage để admin xử lý.
 */
async function deductStockForOrder(order) {
  const gate = await Order.findOneAndUpdate(
    { _id: order._id, stockDeducted: { $ne: true } },
    { $set: { stockDeducted: true } },
    { new: true }
  );
  if (!gate) return { skipped: true };
  const lines = (order.orderItems || [])
    .filter((it) => it.productId)
    .map((it) => ({ productId: String(it.productId), quantity: Math.max(1, Number(it.quantity) || 1), name: it.name }));
  try {
    await reserveStock(lines);
    return { deducted: true };
  } catch (err) {
    if (!(err instanceof CheckoutError)) throw err;
    await Order.updateOne({ _id: order._id }, { $set: { stockDeducted: false, stockShortage: true } });
    console.warn(`[checkout] Thiếu hàng khi trừ kho đơn ${order._id}: ${err.message}`);
    return { shortage: true };
  }
}

async function markSoldOut(productIds) {
  if (!productIds.length) return;
  await Post.updateMany(
    { _id: { $in: productIds }, stockQuantity: { $lte: 0 }, status: { $in: CATALOG_VISIBLE } },
    { $set: { status: 'sold' } }
  );
}

const CANCELLED_ORDER_STATUSES = ['Cancelled', 'Đã hủy', 'Đã hủy (Chờ hoàn tiền)'];

/**
 * B1: tiền về cho một đơn đã bị hủy trước đó (vd. khách hủy đơn VNPAY rồi vẫn thanh toán).
 * Cổng 'unpaid' -> 'refunded' rồi cộng lại ví người mua đúng một lần.
 */
async function refundLatePayment(orderId, session) {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, paymentStatus: 'unpaid', status: { $in: CANCELLED_ORDER_STATUSES } },
    { $set: { paymentStatus: 'refunded', paidAt: new Date(), refundedAt: new Date() } },
    { new: true }
  );
  if (!order) return null;
  const amount = Math.round(Number(order.totalPrice) || 0);
  const buyerId = order.buyerId || order.buyer || session.buyer;
  await User.updateOne({ _id: buyerId }, { $inc: { walletBalance: amount } });
  try {
    await Transaction.create({
      user: buyerId,
      type: 'Hoàn tiền',
      amount,
      status: 'Thành công',
      description: `Hoàn tiền đơn #${String(order._id).slice(-6).toUpperCase()} đã hủy trước khi thanh toán hoàn tất`
    });
  } catch (e) {
    console.warn('Lỗi ghi Transaction hoàn tiền:', e.message);
  }
  return order;
}

/**
 * Helper to settle payment for a paymentSession (called by VNPAY verify/IPN or HaiPay)
 */
/** C7: id analytics từ header client (chỉ ký tự an toàn, tối đa 64). */
function analyticsIdFromHeader(value) {
  return typeof value === 'string' ? value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) : '';
}

async function settlePaymentSession(parentOrderId, { gatewayPayload = {}, paymentMethod } = {}) {
  // Atomic state transition: Only transition if status is not already paid
  let session = await PaymentSession.findOneAndUpdate(
    { parentOrderId, status: { $ne: 'paid' } },
    {
      $set: {
        status: 'paid',
        paidAt: new Date(),
        gatewayPayload
      }
    },
    { new: true }
  );
  let alreadyPaid = false;

  if (!session) {
    const verifiedSession = await PaymentSession.findOne({ parentOrderId });
    if (!verifiedSession || verifiedSession.status !== 'paid') {
      throw new Error(`Không tìm thấy phiên thanh toán với mã ${parentOrderId}`);
    }
    // B1: phiên đã 'paid' (IPN lặp lại hoặc lần settle trước dừng giữa chừng): chạy lại các cổng
    // theo từng đơn; đơn nào đã xử lý thì bị bỏ qua nên không cộng tiền 2 lần.
    session = verifiedSession;
    alreadyPaid = true;
  }

  // B1: từng đơn con đi qua cổng nguyên tử 'unpaid' (chưa hủy) -> 'escrow'.
  // Đơn đã bị hủy trước khi tiền về thì hoàn tiền vào ví người mua (đúng 1 lần).
  const orders = [];
  for (const orderId of session.orderIds || []) {
    const order = await Order.findOneAndUpdate(
      { _id: orderId, paymentStatus: 'unpaid', status: { $nin: CANCELLED_ORDER_STATUSES } },
      { $set: { paymentStatus: 'escrow', paidAt: new Date() } },
      { new: true }
    );
    if (!order) {
      await refundLatePayment(orderId, session);
      continue;
    }
    orders.push(order);

    Promise.resolve(
      trackServerEvent('payment_success', {
        userId: order.buyerId || order.buyer,
        sessionId: session.analyticsSessionId || '',
        anonymousId: session.analyticsAnonymousId || '',
        props: {
          orderId: order._id,
          method: paymentMethod || session.paymentMethod || 'VNPAY'
        }
      })
    ).catch(() => {});

    // Increase seller pendingBalance
    const sId = orderSellerId(order);
    if (sId) {
      await User.findByIdAndUpdate(sId, {
        $inc: { pendingBalance: orderSellerReceive(order) }
      });
    }

    // Notify seller in real-time
    try {
      if (sId) {
        await sendNotification({
          userId: sId,
          shopId: sId,
          recipientRole: 'seller',
          type: 'NEW_ORDER',
          orderId: order._id,
          title: '🎉 Đơn hàng mới đã thanh toán!',
          message: `Khách hàng vừa thanh toán đơn hàng #${order._id.toString().slice(-6).toUpperCase()} trị giá ${(order.totalPrice || 0).toLocaleString('vi-VN')} đ qua ${order.paymentMethod}. Hãy chuẩn bị hàng nhé!`,
          link: '/seller-channel/orders',
          targetUrl: '/seller-channel/orders'
        });
      }
    } catch (notifErr) {
      console.warn('Notification to seller error:', notifErr.message);
    }
  }

  // B7: trừ kho đúng một lần cho các đơn chưa giữ kho (VNPAY), bằng $inc có điều kiện
  for (const order of orders) {
    await deductStockForOrder(order);
  }

  if (orders.length === 0) return { session, orders, alreadyPaid };

  // Clear purchased items from buyer's cart
  const buyer = await User.findById(session.buyer);
  if (buyer && Array.isArray(buyer.cart)) {
    const purchasedIdsStr = session.purchasedItems.map((p) => p.productId.toString());
    buyer.cart = buyer.cart.filter(
      (c) => c.product && !purchasedIdsStr.includes(c.product.toString())
    );
    await buyer.save();
  }

  return { session, orders, alreadyPaid };
}

/**
 * POST /api/checkout
 * Main multi-vendor checkout endpoint
 */
async function processCheckout(req, res) {
  try {
    const buyerId = req.user ? req.user._id : req.body.userId;
    if (!buyerId || !mongoose.Types.ObjectId.isValid(buyerId)) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập để tiến hành đặt hàng' });
    }

    const buyer = await User.findById(buyerId);
    if (!buyer) {
      return res.status(404).json({ message: 'Không tìm thấy thông tin tài khoản người mua' });
    }

    const {
      items, // array of { productId, quantity } or string ids
      shippingAddress: rawAddress,
      saveAsDefault = false,
      paymentMethod = 'COD'
    } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Vui lòng chọn ít nhất 1 sản phẩm để đặt hàng' });
    }

    // B7: chỉ nhận phương thức thanh toán hợp lệ và đang được bật
    if (!PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({ message: 'Phương thức thanh toán không hợp lệ' });
    }
    let globalSetting = null;
    try { globalSetting = await Settings.findOne(); } catch (e) { globalSetting = null; }
    if (globalSetting && globalSetting[METHOD_FLAG[paymentMethod]] === false) {
      return res.status(400).json({ message: 'Phương thức thanh toán này đang tạm tắt' });
    }

    // 1. Resolve and validate Shipping Address
    let targetAddress = null;
    if (rawAddress && typeof rawAddress === 'object') {
      targetAddress = pickAddressFields(rawAddress);
    } else if (buyer.addresses && buyer.addresses.length > 0) {
      const def = buyer.addresses.find((a) => a.isDefault) || buyer.addresses[0];
      targetAddress = pickAddressFields(def);
    }

    if (!targetAddress || !isCompleteAddress(targetAddress)) {
      return res.status(400).json({
        message: 'Vui lòng cung cấp đầy đủ địa chỉ giao hàng (Họ tên, SĐT, Đường/Số nhà, Tỉnh/Thành, Quận/Huyện, Phường/Xã)'
      });
    }

    // Save as default in address book if requested
    if (saveAsDefault) {
      try {
        await addAddressToUser(buyer._id, targetAddress, { makeDefault: true });
      } catch (addrErr) {
        console.warn('Failed to save default address:', addrErr.message);
      }
    }

    // 2. Normalize requested items
    const normalizedItems = [];
    const buyerCart = Array.isArray(buyer.cart) ? buyer.cart : [];

    for (const it of items) {
      let pId = null;
      let qty = 1;
      if (typeof it === 'string' || mongoose.Types.ObjectId.isValid(it)) {
        pId = it.toString();
        const cartMatch = buyerCart.find((c) => c.product && c.product.toString() === pId);
        qty = cartMatch ? Math.max(1, parseInt(cartMatch.quantity, 10) || 1) : 1;
      } else if (it && (it.productId || it._id || it.product)) {
        pId = (it.productId || it._id || it.product).toString();
        const rawQty = it.quantity !== undefined ? it.quantity : 1;
        const parsed = parseInt(rawQty, 10);
        if (isNaN(parsed) || parsed < 1 || !Number.isInteger(parsed) || String(rawQty).includes('.')) {
          return res.status(400).json({ message: 'Số lượng sản phẩm không hợp lệ (phải là số nguyên dương >= 1)' });
        }
        qty = parsed;
      }
      if (pId && mongoose.Types.ObjectId.isValid(pId)) {
        // B7: gộp các dòng trùng sản phẩm
        const existing = normalizedItems.find((n) => n.productId === pId);
        if (existing) existing.quantity += qty;
        else normalizedItems.push({ productId: pId, quantity: qty });
      }
    }

    if (normalizedItems.length === 0) {
      return res.status(400).json({ message: 'Danh sách sản phẩm không hợp lệ' });
    }

    // 3. Load products from DB and check stock server-side
    const productIds = normalizedItems.map((n) => n.productId);
    // B7: chỉ bán sản phẩm đang hiển thị trên catalog
    const dbProducts = await Post.find({ _id: { $in: productIds }, status: { $in: CATALOG_VISIBLE } });
    if (!dbProducts || dbProducts.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy sản phẩm trong hệ thống' });
    }

    const productMap = new Map(dbProducts.map((p) => [p._id.toString(), p]));
    const missing = normalizedItems.filter((n) => !productMap.has(n.productId));
    if (missing.length > 0) {
      return res.status(400).json({ message: 'Có sản phẩm đã ngừng bán hoặc chưa được duyệt. Vui lòng cập nhật lại giỏ hàng.' });
    }

    // Group items by sellerId
    const groupsBySeller = {};
    for (const item of normalizedItems) {
      const p = productMap.get(item.productId);
      if (!p) continue;

      const sId = productOwnerId(p);
      if (!sId || !mongoose.Types.ObjectId.isValid(sId)) {
        return res.status(400).json({ message: `Sản phẩm "${displayProductName(p)}" không có người bán hợp lệ` });
      }
      if (sId === buyer._id.toString()) {
        return res.status(400).json({ message: 'Bạn không thể mua sản phẩm của chính mình' });
      }

      if (!groupsBySeller[sId]) {
        groupsBySeller[sId] = [];
      }
      groupsBySeller[sId].push({
        product: p,
        quantity: item.quantity
      });
    }

    const sellerIds = Object.keys(groupsBySeller);
    if (sellerIds.length === 0) {
      return res.status(400).json({ message: 'Không thể khởi tạo nhóm sản phẩm theo người bán' });
    }

    // Chỉ bán cho shop đã được duyệt: shop chưa duyệt bị chặn khỏi Kênh Người Bán,
    // nên đơn (kể cả đã thanh toán VNPay) sẽ không có ai nhìn thấy để xử lý.
    const sellerUsers = await User.find({ _id: { $in: sellerIds } }).select('isSeller sellerStatus');
    const approvedSellerIds = new Set(sellerUsers.filter(isApprovedSeller).map((u) => String(u._id)));
    const unapprovedSellerId = sellerIds.find((id) => !approvedSellerIds.has(id));
    if (unapprovedSellerId) {
      const p = groupsBySeller[unapprovedSellerId][0].product;
      return res.status(400).json({
        message: `Sản phẩm "${displayProductName(p)}" thuộc shop chưa được duyệt bán hàng nên tạm thời chưa thể đặt mua.`
      });
    }

    // 4. Calculate dynamic shipping fee per seller package
    let totalItemsSubtotal = 0;
    let totalShippingFee = 0;
    const sellerPackages = [];

    for (const sId of sellerIds) {
      const pkgItems = groupsBySeller[sId];
      let pkgItemsSubtotal = 0;
      const orderItems = [];

      for (const { product: p, quantity: qty } of pkgItems) {
        const unitPrice = Number(p.price) || 0;
        const currentStock = p.stockQuantity ?? p.quantity ?? 0;
        if (currentStock < qty) {
          return res.status(400).json({
            message: `Sản phẩm "${displayProductName(p)}" chỉ còn ${currentStock} cái trong kho, không đủ số lượng ${qty}.`
          });
        }

        pkgItemsSubtotal += unitPrice * qty;
        orderItems.push({
          productId: p._id,
          name: displayProductName(p),
          price: unitPrice,
          quantity: qty,
          weight: Number(p.weight) || 500,
          image: (p.images && p.images[0]) || ''
        });
      }

      // Calculate real/mock shipping quote server-side
      let shippingQuote;
      try {
        shippingQuote = await shippingService.quotePackage({
          sellerId: sId,
          items: pkgItems.map((i) => ({ productId: i.product._id, quantity: i.quantity })),
          toAddress: targetAddress
        });
      } catch (shipErr) {
        console.warn(`Shipping calculation warning for seller ${sId}:`, shipErr.message);
        // Fallback standard fee if seller has not configured address yet
        shippingQuote = {
          fee: 25000,
          provider: 'mock',
          carrier: 'HaiHand Express (Tiêu chuẩn)'
        };
      }

      const pkgShippingFee = Math.max(0, Number(shippingQuote.fee) || 0);
      const pkgTotal = pkgItemsSubtotal + pkgShippingFee;

      totalItemsSubtotal += pkgItemsSubtotal;
      totalShippingFee += pkgShippingFee;

      sellerPackages.push({
        sellerId: sId,
        orderItems,
        itemIds: pkgItems.map((i) => i.product._id),
        itemsSubtotal: pkgItemsSubtotal,
        shippingFee: pkgShippingFee,
        totalPrice: pkgTotal,
        shippingService: {
          provider: shippingQuote.provider || '',
          serviceId: shippingQuote.serviceId,
          serviceTypeId: shippingQuote.serviceTypeId,
          expectedDeliveryTime: shippingQuote.expectedDeliveryTime
        }
      });
    }

    const finalAmount = Math.round(totalItemsSubtotal + totalShippingFee);
    if (!(finalAmount > 0) || !(totalItemsSubtotal > 0)) {
      return res.status(400).json({ message: 'Giá trị đơn hàng không hợp lệ' });
    }

    // Check HaiPay balance if using wallet
    if (paymentMethod === 'HAIPAY') {
      if (!buyer.isWalletActive) {
        return res.status(400).json({ message: 'Bạn chưa kích hoạt Ví HaiPay. Vui lòng kích hoạt trong mục Ví!' });
      }
      if ((buyer.walletBalance || 0) < finalAmount) {
        return res.status(400).json({
          message: `Số dư Ví HaiPay không đủ (Hiện có: ${(buyer.walletBalance || 0).toLocaleString('vi-VN')} đ, Cần thanh toán: ${finalAmount.toLocaleString('vi-VN')} đ). Vui lòng nạp thêm tiền!`
        });
      }
    }

    // 5. Generate parentOrderId sharing across all sub-orders
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
    const parentOrderId = `HH${dateStr}${randSuffix}`;

    // B7: COD và HAIPAY giữ kho ngay khi đặt (nguyên tử). VNPAY chỉ trừ kho khi thanh toán thành công.
    const reservesNow = paymentMethod === 'COD' || paymentMethod === 'HAIPAY';
    let reservedLines = [];
    if (reservesNow) {
      try {
        reservedLines = await reserveStock(normalizedItems.map((n) => ({
          productId: n.productId,
          quantity: n.quantity,
          name: displayProductName(productMap.get(n.productId))
        })));
      } catch (err) {
        if (err instanceof CheckoutError) return res.status(err.status).json({ message: err.message });
        throw err;
      }
    }

    // 6. Create Order documents
    const savedOrders = [];
    const formattedAddressStr = formatAddress(targetAddress);
    const feePercent = await getPlatformFeePercent();
    try {

    for (const pkg of sellerPackages) {
      const newOrder = new Order({
        parentOrderId,
        buyer: buyer._id,
        buyerId: buyer._id,
        seller: pkg.sellerId,
        sellerId: pkg.sellerId,
        items: pkg.itemIds,
        orderItems: pkg.orderItems,
        itemsSubtotal: pkg.itemsSubtotal,
        shippingFee: pkg.shippingFee,
        totalPrice: pkg.totalPrice,
        ...computeOrderFees(pkg.itemsSubtotal, feePercent),
        phone: targetAddress.phone,
        address: formattedAddressStr,
        shippingAddress: targetAddress,
        shippingService: pkg.shippingService,
        paymentMethod,
        paymentStatus: 'unpaid', // B1: chỉ settlePaymentSession mới chuyển sang 'escrow'
        status: 'Pending',
        stockDeducted: reservesNow
      });

      await newOrder.save();
      savedOrders.push(newOrder);
    }
    } catch (createErr) {
      // Không tạo được đơn -> trả lại kho đã giữ
      await Order.deleteMany({ parentOrderId });
      await releaseStock(reservedLines);
      throw createErr;
    }

    // 7. Create PaymentSession
    const paymentSession = new PaymentSession({
      parentOrderId,
      buyer: buyer._id,
      orderIds: savedOrders.map((o) => o._id),
      purchasedItems: normalizedItems.map((n) => ({
        productId: n.productId,
        quantity: n.quantity
      })),
      itemsSubtotal: totalItemsSubtotal,
      shippingTotal: totalShippingFee,
      amount: finalAmount,
      method: paymentMethod,
      status: 'pending', // B1: kể cả HAIPAY, để settlePaymentSession chạy đúng 1 lần
      analyticsSessionId: analyticsIdFromHeader(req.headers['x-hh-sid']),
      analyticsAnonymousId: analyticsIdFromHeader(req.headers['x-hh-aid'])
    });
    await paymentSession.save();

    // 8. Handle Payment Method branches
    let paymentUrl = null;

    if (paymentMethod === 'HAIPAY') {
      // Deduct wallet balance atomically with conditional query (Prevents TOCTOU Double-Spending)
      const updatedBuyer = await User.findOneAndUpdate(
        {
          _id: buyer._id,
          isWalletActive: true,
          walletBalance: { $gte: finalAmount }
        },
        {
          $inc: { walletBalance: -finalAmount }
        },
        { new: true }
      );

      if (!updatedBuyer) {
        // Rollback created sub-orders and session upon balance or concurrency failure
        await Order.deleteMany({ parentOrderId });
        await PaymentSession.deleteOne({ parentOrderId });
        await releaseStock(reservedLines);
        return res.status(400).json({
          message: 'Số dư Ví HaiPay không đủ hoặc giao dịch bị từ chối do xung đột đồng thời. Vui lòng thử lại!'
        });
      }

      // Record transaction ledger
      try {
        await Transaction.create({
          user: buyer._id,
          type: 'Thanh toán đơn hàng',
          amount: -finalAmount,
          status: 'Thành công',
          txnRef: parentOrderId,
          description: `Thanh toán đơn hàng #${parentOrderId} bằng Ví HaiPay`
        });
      } catch (txErr) {
        console.warn('Lỗi ghi Transaction ví:', txErr.message);
      }

      // B1: ví đã trừ -> settle (escrow, cộng pendingBalance người bán, xóa giỏ). Settle idempotent nên thử lại 1 lần.
      const payload = { type: 'HAIPAY_WALLET', buyerBalanceAfter: updatedBuyer.walletBalance };
      try {
        await settlePaymentSession(parentOrderId, { gatewayPayload: payload, paymentMethod: 'HAIPAY' });
      } catch (settleErr) {
        console.error(`[checkout] settle HAIPAY ${parentOrderId} lỗi, thử lại:`, settleErr.message);
        await settlePaymentSession(parentOrderId, { gatewayPayload: payload, paymentMethod: 'HAIPAY' });
      }
    } else if (paymentMethod === 'COD') {
      // Kho đã được giữ nguyên tử ở trên (B7); chỉ còn xóa khỏi giỏ hàng
      const purchasedIdsStr = normalizedItems.map((n) => n.productId);
      buyer.cart = buyerCart.filter(
        (c) => c.product && !purchasedIdsStr.includes(c.product.toString())
      );
      await buyer.save();

      // Notify sellers in real-time
      for (const order of savedOrders) {
        try {
          const sId = orderSellerId(order);
          if (sId) {
            await sendNotification({
              userId: sId,
              shopId: sId,
              recipientRole: 'seller',
              type: 'NEW_ORDER',
              orderId: order._id,
              title: '🎉 Đơn hàng mới (COD)!',
              message: `Bạn có đơn hàng COD #${order._id.toString().slice(-6).toUpperCase()} trị giá ${(order.totalPrice || 0).toLocaleString('vi-VN')} đ. Hãy chuẩn bị hàng nhé!`,
              link: '/seller-channel/orders',
              targetUrl: '/seller-channel/orders'
            });
          }
        } catch (e) {}
      }
    } else if (paymentMethod === 'VNPAY') {
      // Generate VNPAY payment URL using parentOrderId
      const ipAddr = normalizeIp(req);
      paymentUrl = buildVnpayPaymentUrl({
        orderId: parentOrderId,
        amount: finalAmount,
        ipAddr,
        orderInfo: `Thanh toan don hang HaiHand ${parentOrderId}`
      });
    }

    // Buyer notification in real-time
    try {
      await sendNotification({
        userId: buyer._id,
        recipientRole: 'buyer',
        type: 'ORDER',
        title: '📦 Đặt hàng thành công!',
        message: `Đơn hàng ${parentOrderId} gồm ${savedOrders.length} gói hàng đã được khởi tạo thành công.`,
        link: '/profile?tab=orders_buy',
        targetUrl: '/profile?tab=orders_buy'
      });
    } catch (e) {}

    // Server-side purchase tracking for behavioral recommendation engine & Product Analytics
    try {
      const hhSid = req.headers['x-hh-sid'];
      const hhAid = req.headers['x-hh-aid'];
      for (const order of savedOrders) {
        const lineItems = Array.isArray(order.orderItems) && order.orderItems.length > 0
          ? order.orderItems
          : (Array.isArray(order.items) ? order.items : []);
        const itemCount = lineItems.length > 0
          ? lineItems.reduce((s, it) => s + Math.max(1, Number(it?.quantity) || 1), 0)
          : 1;
        Promise.resolve(
          trackServerEvent('order_placed', {
            userId: buyer._id,
            sessionId: hhSid,
            anonymousId: hhAid,
            props: {
              orderId: order._id,
              sellerId: orderSellerId(order),
              value: order.totalPrice,
              itemCount,
              paymentMethod
            }
          })
        ).catch(() => {});
        if (Array.isArray(order.items)) {
          for (const item of order.items) {
            recordServerEvent({
              userId: buyer._id,
              type: 'purchase',
              productId: item.productId,
              price: item.price,
              source: 'checkout',
              meta: {
                orderId: order._id,
                parentOrderId,
                paymentMethod,
                quantity: item.quantity
              }
            });
          }
        }
      }
    } catch (trackErr) {
      console.warn('Purchase event tracking warning:', trackErr.message);
    }

    return res.status(200).json({
      success: true,
      message: 'Đặt hàng thành công!',
      parentOrderId,
      amount: finalAmount,
      itemsSubtotal: totalItemsSubtotal,
      shippingTotal: totalShippingFee,
      orders: savedOrders,
      paymentUrl,
      paymentMethod
    });
  } catch (error) {
    console.error('Checkout error:', error);
    return res.status(500).json({
      message: 'Lỗi trong quá trình tạo đơn hàng: ' + error.message,
      error: error.message
    });
  }
}

module.exports = {
  processCheckout,
  settlePaymentSession,
  reserveStock,
  releaseStock,
  deductStockForOrder
};
