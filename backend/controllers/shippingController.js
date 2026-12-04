// ============================================================================
// Cụm chức năng: Vận chuyển & địa chỉ (GHN)
// Xử lý tạo vận đơn và cập nhật trạng thái giao hàng.
// ============================================================================
let axios;
try {
  axios = require('axios');
} catch (e) {
  // Dự phòng an toàn nếu môi trường thiếu axios
  axios = {
    post: async (url, data, config = {}) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: config.headers || {},
        body: JSON.stringify(data)
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(resData.message || `HTTP ${res.status}`);
        err.response = { status: res.status, data: resData };
        throw err;
      }
      return { data: resData, status: res.status };
    }
  };
}
const Order = require('../models/Order');
const User = require('../models/User');
const { handleGHNWebhook } = require('./webhookController');
const { sellerOrigin } = require('../services/shipping');
const { transitionOrder, OrderError } = require('../services/orderService');
const { canonicalStatus, orderSellerId } = require('../utils/b2c');

// Giới hạn của GHN cho tiền thu hộ và giá trị khai giá (bảo hiểm)
const GHN_MAX_COD = 50000000;
const GHN_MAX_INSURANCE = 5000000;

/**
 * Controller: Tạo đơn giao hàng GHN (Giao Hàng Nhanh)
 * Endpoint: POST /api/seller/orders/:orderId/ship
 */
const createShipmentGHN = async (req, res) => {
  try {
    const orderId = req.params.orderId || req.params.id;

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: 'Thiếu mã đơn hàng (orderId)!'
      });
    }

    // 1. Lấy thông tin đơn hàng từ DB
    const order = await Order.findById(orderId).populate('buyer buyerId items orderItems.productId');
    if (!order) {
      return res.status(404).json({
        success: false,
        message: `Không tìm thấy đơn hàng #${orderId}`
      });
    }

    // B4: chỉ người bán của đơn (hoặc Admin) được tạo vận đơn
    const sellerRef = orderSellerId(order);
    const isAdmin = req.user && req.user.role === 'Admin';
    if (!req.user || (!isAdmin && String(sellerRef && (sellerRef._id || sellerRef)) !== String(req.user._id))) {
      return res.status(403).json({ success: false, message: 'Đơn này không thuộc Shop bạn' });
    }

    // Nếu đơn đã có trackingCode hoặc đã được tạo GHN trước đó
    if (order.trackingCode || (order.shipment && order.shipment.trackingCode)) {
      const existingCode = order.trackingCode || order.shipment.trackingCode;
      return res.status(200).json({
        success: true,
        message: `Đơn hàng này đã có mã vận đơn GHN (${existingCode})`,
        trackingCode: existingCode,
        order
      });
    }

    // B4: chỉ tạo vận đơn cho đơn 'Pending' đã thanh toán (hoặc COD)
    if (canonicalStatus(order.status) !== 'Pending') {
      return res.status(400).json({ success: false, message: 'Chỉ tạo vận đơn cho đơn hàng đang chờ xác nhận' });
    }
    if (order.paymentMethod !== 'COD' && order.paymentStatus !== 'escrow') {
      return res.status(400).json({ success: false, message: 'Đơn hàng chưa được thanh toán thành công, không thể tạo vận đơn!' });
    }

    // B4: địa chỉ lấy hàng thật của Shop (không dùng địa chỉ/SĐT gán cứng)
    const sellerDoc = await User.findById(sellerRef && (sellerRef._id || sellerRef)).select('name phone shopInfo addresses');
    const from = sellerOrigin(sellerDoc);
    if (!from) {
      return res.status(400).json({ success: false, message: 'Shop chưa thiết lập địa chỉ lấy hàng (Cài đặt Shop)' });
    }

    // 2. Trích xuất thông tin người nhận
    const shippingAddr = order.shippingAddress || {};

    const to_name = String(
      shippingAddr.fullName ||
      order.buyer?.name ||
      order.buyerId?.name ||
      'Khách hàng HaiHand'
    ).trim();

    const rawPhone = String(
      shippingAddr.phone ||
      order.phone ||
      order.buyer?.phone ||
      order.buyerId?.phone ||
      ''
    ).replace(/\D/g, '');

    const to_address = String(
      shippingAddr.street ||
      shippingAddr.address ||
      order.address ||
      order.buyer?.address ||
      order.buyerId?.address ||
      ''
    ).trim();

    if (!rawPhone) {
      return res.status(400).json({
        success: false,
        message: 'Đơn hàng thiếu số điện thoại người nhận để tạo vận đơn GHN!'
      });
    }

    if (!to_address) {
      return res.status(400).json({
        success: false,
        message: 'Đơn hàng thiếu địa chỉ nhận hàng để tạo vận đơn GHN!'
      });
    }

    // Chuẩn hóa SĐT 10 số hợp lệ cho GHN (B4: sai thì báo lỗi, không thay bằng số gán cứng)
    const to_phone = rawPhone.startsWith('84') && rawPhone.length === 11
      ? '0' + rawPhone.slice(2)
      : rawPhone;
    if (!/^0(3|5|7|8|9)\d{8}$/.test(to_phone)) {
      return res.status(400).json({
        success: false,
        message: 'Số điện thoại người nhận không hợp lệ để tạo vận đơn GHN!'
      });
    }

    // Ép kiểu rõ ràng theo đúng yêu cầu GHN API (B4: thiếu quận/phường thì báo lỗi, không gán mặc định)
    const parsedDistrictId = parseInt(shippingAddr.districtId ?? order.toDistrictId, 10);
    const rawWardCode = shippingAddr.wardCode ?? order.toWardCode;
    if (!Number.isInteger(parsedDistrictId) || parsedDistrictId <= 0 || !rawWardCode) {
      return res.status(400).json({
        success: false,
        message: 'Đơn hàng thiếu Quận/Huyện hoặc Phường/Xã người nhận để tạo vận đơn GHN!'
      });
    }
    const to_district_id = parsedDistrictId;
    const to_ward_code = String(rawWardCode).trim();

    // Tên Phường/Quận/Tỉnh (bắt buộc cho các tài khoản GHN tạo sau ngày 22/09/2026)
    const to_ward_name = String(shippingAddr.wardName || '').trim();
    const to_district_name = String(shippingAddr.districtName || '').trim();
    const to_province_name = String(shippingAddr.provinceName || '').trim();

    // 3. Chuẩn bị danh sách sản phẩm và tính tổng khối lượng (weight là Integer, fallback 200)
    const rawItems = (order.orderItems && order.orderItems.length > 0)
      ? order.orderItems
      : (order.items && order.items.length > 0)
        ? order.items
        : [];

    let totalWeight = 0;
    const items = rawItems.map((item) => {
      const name = String(item.name || item.title || 'Sản phẩm HaiHand').trim();
      const parsedQty = parseInt(item.quantity, 10);
      const quantity = Number.isInteger(parsedQty) && parsedQty > 0 ? parsedQty : 1;

      const parsedItemWeight = parseInt(item.weight, 10);
      const itemWeight = Number.isInteger(parsedItemWeight) && parsedItemWeight > 0 ? parsedItemWeight : 200;

      totalWeight += itemWeight * quantity;

      const parsedPrice = Math.round(Number(item.price));
      return {
        name: name.slice(0, 100),
        quantity,
        weight: itemWeight,
        ...(Number.isFinite(parsedPrice) && parsedPrice > 0 ? { price: parsedPrice } : {})
      };
    });

    // Dự phòng nếu đơn hàng không có mảng items
    if (items.length === 0) {
      items.push({
        name: 'Gói hàng thương mại điện tử HaiHand',
        quantity: 1,
        weight: 200
      });
      totalWeight = 200;
    }

    // Đảm bảo weight, length, width, height luôn là số nguyên (Integer)
    const weight = parseInt(totalWeight, 10) || 200;
    const length = parseInt(order.length, 10) || 15;
    const width = parseInt(order.width, 10) || 15;
    const height = parseInt(order.height, 10) || 15;

    // Tiền thu hộ: đơn COD thu đúng tổng đơn (tiền hàng + phí ship người mua đã chịu); đơn đã trả trước thu 0
    const isCod = order.paymentMethod === 'COD';
    const orderTotal = Math.round(Number(order.totalPrice) || 0);
    if (isCod && orderTotal <= 0) {
      return res.status(400).json({ success: false, message: 'Đơn COD không có tổng tiền hợp lệ để thu hộ, không thể tạo vận đơn GHN!' });
    }
    if (isCod && orderTotal > GHN_MAX_COD) {
      return res.status(400).json({ success: false, message: `Tiền thu hộ vượt mức tối đa GHN cho phép (${GHN_MAX_COD.toLocaleString('vi-VN')}đ)` });
    }
    const cod_amount = isCod ? orderTotal : 0;
    const itemsValue = Math.round(Number(order.itemsSubtotal) || 0) || items.reduce((sum, i) => sum + (i.price || 0) * i.quantity, 0);
    const insurance_value = Math.min(Math.max(itemsValue, 0), GHN_MAX_INSURANCE);

    // 4. Chuẩn bị Payload chuẩn gửi sang GHN '/v2/shipping-order/create'
    const payload = {
      // 1 = Shop trả phí GHN: người mua đã trả phí ship trong tổng đơn (và trong tiền thu hộ nếu COD),
      // nên không để GHN thu phí ship thêm lần nữa ở người nhận.
      payment_type_id: 1,
      cod_amount,
      insurance_value,
      note: 'Đơn hàng từ HaiHand',
      required_note: 'KHONGCHOXEMHANG',
      client_order_code: String(order._id),
      // Thông tin kho gửi (From) đầy đủ cho các Shop mới tạo trên GHN
      from_name: from.fullName,
      from_phone: from.phone,
      from_address: from.street,
      from_ward_name: from.wardName,
      from_district_name: from.districtName,
      from_province_name: from.provinceName,
      // Thông tin người nhận (To)
      to_name,
      to_phone,
      to_address,
      to_ward_code,
      to_district_id,
      to_ward_name,
      to_district_name,
      to_province_name,
      // Kích thước & Khối lượng (Integers)
      weight,
      length,
      width,
      height,
      service_type_id: 2, // 2 = Chuẩn E-commerce (Standard)
      items
    };

    // 5. Gửi request sang GHN API
    const ghnToken = (process.env.GHN_TOKEN || '').trim();
    const ghnShopId = (process.env.GHN_SHOP_ID || '').trim();

    if (!ghnToken || !ghnShopId) {
      return res.status(500).json({
        success: false,
        message: 'Hệ thống chưa được cấu hình GHN_TOKEN hoặc GHN_SHOP_ID trong biến môi trường!'
      });
    }

    // Dùng chung GHN_API_URL với ghnProvider (mặc định sandbox), để production trỏ được sang API thật
    const ghnBase = (process.env.GHN_API_URL || 'https://dev-online-gateway.ghn.vn/shiip/public-api').replace(/\/$/, '');
    const ghnEndpoint = `${ghnBase}/v2/shipping-order/create`;

    // B4: bỏ cơ chế "tự phục hồi" gửi lại với quận/phường và ShopId gán cứng
    const response = await axios.post(ghnEndpoint, payload, {
      headers: {
        'Content-Type': 'application/json',
        Token: ghnToken,
        ShopId: String(ghnShopId)
      },
      timeout: 15000
    });

    const ghnData = response.data;
    const order_code = ghnData?.data?.order_code || ghnData?.order_code;

    if (!order_code) {
      return res.status(502).json({
        success: false,
        message: 'GHN không trả về mã đơn hàng hợp lệ.',
        details: ghnData
      });
    }

    // 6. Cập nhật Order: B4 chuyển Pending -> Processing qua transitionOrder (cổng nguyên tử)
    const shipment = {
      ...(order.shipment && typeof order.shipment.toObject === 'function' ? order.shipment.toObject() : (order.shipment || {})),
      provider: 'ghn',
      trackingCode: order_code,
      fee: ghnData?.data?.total_fee || 0,
      createdAt: new Date(),
      raw: ghnData.data
    };
    if (ghnData?.data?.expected_delivery_time) {
      shipment.expectedDeliveryTime = new Date(ghnData.data.expected_delivery_time);
    }
    const actor = isAdmin ? { role: 'admin', userId: req.user._id } : { role: 'seller', userId: req.user._id };
    const updatedOrder = await transitionOrder(order._id, 'Processing', actor, {
      silent: true,
      set: {
        trackingCode: order_code,
        shippingCode: order_code,
        shippingCarrier: 'Giao Hàng Nhanh (GHN)',
        shippingStatus: order.shippingStatus || 'ready_to_pick',
        shipment
      }
    });

    // 7. Gửi thông báo đến người mua (nếu có service thông báo)
    try {
      const notificationService = require('../utils/notificationService');
      const buyerId = order.buyerId?._id || order.buyer?._id || order.buyerId || order.buyer;
      if (buyerId && notificationService?.sendNotification) {
        await notificationService.sendNotification(
          buyerId,
          '📦 Đơn hàng đã giao cho GHN',
          `Đơn hàng #${order._id.toString().slice(-6).toUpperCase()} đã được tạo vận đơn GHN thành công (Mã vận đơn: ${order_code}).`,
          'ORDER',
          '/profile?tab=orders_buy'
        );
      }
    } catch (notifErr) {
      console.warn('Không thể gửi thông báo sau khi tạo đơn GHN:', notifErr.message);
    }

    return res.status(200).json({
      success: true,
      message: 'Tạo đơn giao hàng GHN thành công!',
      order_code,
      trackingCode: order_code,
      order: updatedOrder
    });

  } catch (error) {
    if (error instanceof OrderError) {
      return res.status(error.status).json({ success: false, message: error.message, code: error.code });
    }
    // 1. Log chính xác lỗi từ GHN ra terminal backend
    console.log('GHN API Error:', error.response?.data || error.message);

    const errorData = error.response?.data;
    // Ưu tiên lấy message cụ thể từ GHN (errorData.message) thay vì câu chung chung "Lỗi hệ thống. Vui lòng thử lại sau"
    const exactMessage =
      errorData?.message && errorData?.code_message_value && errorData.message !== errorData.code_message_value
        ? `${errorData.message} (${errorData.code_message_value})`
        : (errorData?.message || errorData?.code_message_value || error.message || 'Failed to create GHN order');

    // 401/403 từ GHN nghĩa là GHN_TOKEN/ShopId của máy chủ sai, không phải người bán hết phiên đăng nhập:
    // trả 502 để frontend không hiểu nhầm là lỗi đăng nhập.
    const upstreamStatus = error.response?.status;
    const status = upstreamStatus === 401 || upstreamStatus === 403 ? 502 : (upstreamStatus || 400);
    return res.status(status).json({
      success: false,
      message: exactMessage,
      error: errorData || error.message
    });
  }
};

module.exports = {
  createShipmentGHN,
  handleShipGHN: createShipmentGHN, // alias
  handleGHNWebhook
};
