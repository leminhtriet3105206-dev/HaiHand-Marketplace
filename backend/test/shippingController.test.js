/**
 * Integration & Unit Tests for GHN Shipment Order Creation Controller
 * File: backend/test/shippingController.test.js
 */

const request = require('supertest');
const express = require('express');

// 1. Mock dependencies trước khi require controller
jest.mock('axios');
jest.mock('../models/Order');
jest.mock('../models/User');
jest.mock('../utils/notificationService', () => ({
  sendNotification: jest.fn().mockResolvedValue(true),
  sendAdminNotification: jest.fn().mockResolvedValue(true)
}));
// B4: chuyển trạng thái đi qua orderService.transitionOrder
jest.mock('../services/orderService', () => {
  const actual = jest.requireActual('../services/orderService');
  return { ...actual, transitionOrder: jest.fn() };
});

const axios = require('axios');
const Order = require('../models/Order');
const User = require('../models/User');
const orderService = require('../services/orderService');
const { createShipmentGHN } = require('../controllers/shippingController');

const SELLER_ID = '66a000000000000000000001';
const PICKUP = {
  fullName: 'Shop A', phone: '0911111111', street: '1 Pasteur',
  provinceId: 202, provinceName: 'Hồ Chí Minh', districtId: 1442, districtName: 'Quận 1', wardCode: '20109', wardName: 'Phường Bến Nghé'
};

// Khởi tạo app Express giả lập cho Supertest (req.user = người bán của đơn)
const app = express();
app.use(express.json());
app.use((req, res, next) => { req.user = { _id: req.headers['x-user'] || SELLER_ID, role: 'Khách hàng' }; next(); });
app.post('/api/seller/orders/:orderId/ship', createShipmentGHN);

function mockSeller(seller) {
  User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(seller) });
}

describe('POST /api/seller/orders/:orderId/ship - Tạo đơn giao hàng GHN', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSeller({ _id: SELLER_ID, name: 'Shop A', shopInfo: { pickupAddress: PICKUP } });
    orderService.transitionOrder.mockImplementation(async (id, to, actor, opts) => ({ _id: id, status: to, ...(opts && opts.set) }));
    process.env = {
      ...originalEnv,
      GHN_TOKEN: 'mock_ghn_token_123',
      GHN_SHOP_ID: 'mock_shop_id_456',
      GHN_API_URL: ''
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  /**
   * Case 1 (Success): Gửi thông tin hợp lệ -> Mock Axios trả về status 200 kèm order_code
   * -> Kiểm tra HTTP response trả về 200 và hàm update DB được gọi đúng với status 'Processing'.
   */
  test('Case 1 (Success): Tạo đơn GHN thành công với thông tin hợp lệ', async () => {
    const mockOrder = {
      _id: '66a123456789abcdef012345',
      sellerId: SELLER_ID,
      paymentMethod: 'COD',
      trackingCode: '',
      shippingCode: '',
      status: 'Pending',
      itemsSubtotal: 250000,
      shippingFee: 30000,
      totalPrice: 280000,
      shippingAddress: {
        fullName: 'Nguyễn Văn A',
        phone: '0987654321',
        street: '123 Đường Nguyễn Huệ, Phường Bến Nghé, Quận 1',
        wardCode: '20308',
        districtId: 1442
      },
      orderItems: [
        { name: 'Áo thun HaiHand', quantity: 2, weight: 250, price: 100000 },
        { name: 'Nón lưỡi trai', quantity: 1, weight: 150, price: 50000 }
      ],
      shipment: {},
      save: jest.fn().mockResolvedValue(true)
    };

    // Mock Order.findById chaining .populate()
    Order.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue(mockOrder)
    });

    // Mock Axios response từ GHN API
    const mockGhnResponse = {
      data: {
        code: 200,
        message: 'Success',
        data: {
          order_code: 'GHN_TEST_998877',
          total_fee: 28000,
          expected_delivery_time: '2026-11-01T10:00:00.000Z'
        }
      }
    };
    axios.post.mockResolvedValue(mockGhnResponse);

    // Gửi request test
    const res = await request(app).post('/api/seller/orders/66a123456789abcdef012345/ship');

    // Kiểm tra kết quả HTTP Response
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.order_code).toBe('GHN_TEST_998877');
    expect(res.body.trackingCode).toBe('GHN_TEST_998877');
    expect(res.body.message).toMatch(/thành công/i);

    // Kiểm tra Axios được gọi với đúng Endpoint, Payload và Headers
    expect(axios.post).toHaveBeenCalledTimes(1);
    const [callUrl, callPayload, callConfig] = axios.post.mock.calls[0];
    expect(callUrl).toBe('https://dev-online-gateway.ghn.vn/shiip/public-api/v2/shipping-order/create');
    expect(callConfig.headers.Token).toBe('mock_ghn_token_123');
    expect(callConfig.headers.ShopId).toBe('mock_shop_id_456');
    // Shop trả phí GHN (người mua đã trả phí ship trong tổng đơn); đơn COD thu hộ đúng tổng đơn
    expect(callPayload.payment_type_id).toBe(1);
    expect(callPayload.cod_amount).toBe(280000);
    expect(callPayload.insurance_value).toBe(250000);
    expect(callPayload.required_note).toBe('KHONGCHOXEMHANG');
    expect(callPayload.to_name).toBe('Nguyễn Văn A');
    expect(callPayload.to_phone).toBe('0987654321');
    expect(callPayload.to_address).toBe('123 Đường Nguyễn Huệ, Phường Bến Nghé, Quận 1');
    expect(callPayload.to_ward_code).toBe('20308');
    expect(callPayload.to_district_id).toBe(1442);
    // B4: địa chỉ lấy hàng là địa chỉ thật của Shop, không gán cứng
    expect(callPayload.from_name).toBe('Shop A');
    expect(callPayload.from_phone).toBe('0911111111');
    expect(callPayload.from_address).toBe('1 Pasteur');
    expect(callPayload.weight).toBe(650); // 250*2 + 150*1 = 650g
    expect(callPayload.length).toBe(15);
    expect(callPayload.width).toBe(15);
    expect(callPayload.height).toBe(15);
    expect(callPayload.items).toEqual([
      { name: 'Áo thun HaiHand', quantity: 2, weight: 250, price: 100000 },
      { name: 'Nón lưỡi trai', quantity: 1, weight: 150, price: 50000 }
    ]);

    // Kiểm tra cập nhật DB Order: B4 đi qua transitionOrder(Processing) của người bán
    expect(orderService.transitionOrder).toHaveBeenCalledTimes(1);
    const [tId, tTo, tActor, tOpts] = orderService.transitionOrder.mock.calls[0];
    expect(String(tId)).toBe('66a123456789abcdef012345');
    expect(tTo).toBe('Processing');
    expect(tActor).toEqual({ role: 'seller', userId: SELLER_ID });
    expect(tOpts.set.trackingCode).toBe('GHN_TEST_998877');
    expect(tOpts.set.shippingCode).toBe('GHN_TEST_998877');
    expect(tOpts.set.shipment.provider).toBe('ghn');
    expect(tOpts.set.shipment.fee).toBe(28000);
    expect(res.body.order.status).toBe('Processing');
  });

  describe('Tiền thu hộ (COD) trên vận đơn GHN', () => {
    const baseOrder = (extra) => ({
      _id: '66a123456789abcdef0123aa',
      sellerId: SELLER_ID,
      status: 'Pending',
      shippingAddress: { fullName: 'B', phone: '0987654321', street: '1 A', wardCode: '20308', districtId: 1442 },
      orderItems: [{ name: 'Áo', quantity: 1, weight: 300, price: 120000 }],
      itemsSubtotal: 120000,
      shippingFee: 25000,
      ...extra
    });
    const ok = { data: { code: 200, data: { order_code: 'GHN_COD_1', total_fee: 25000 } } };

    test('đơn đã trả trước (escrow) -> cod_amount = 0, vẫn để Shop trả phí GHN', async () => {
      Order.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue(baseOrder({ paymentMethod: 'VNPAY', paymentStatus: 'escrow', totalPrice: 145000 })) });
      axios.post.mockResolvedValue(ok);
      const res = await request(app).post('/api/seller/orders/66a123456789abcdef0123aa/ship');
      expect(res.status).toBe(200);
      const [, payload] = axios.post.mock.calls[0];
      expect(payload.cod_amount).toBe(0);
      expect(payload.payment_type_id).toBe(1);
    });

    test('đơn COD không có tổng tiền -> 400, không gọi GHN', async () => {
      Order.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue(baseOrder({ paymentMethod: 'COD', totalPrice: 0 })) });
      const res = await request(app).post('/api/seller/orders/66a123456789abcdef0123aa/ship');
      expect(res.status).toBe(400);
      expect(axios.post).not.toHaveBeenCalled();
    });

    test('đơn COD vượt 50.000.000đ -> 400, không gọi GHN', async () => {
      Order.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue(baseOrder({ paymentMethod: 'COD', totalPrice: 50000001 })) });
      const res = await request(app).post('/api/seller/orders/66a123456789abcdef0123aa/ship');
      expect(res.status).toBe(400);
      expect(axios.post).not.toHaveBeenCalled();
    });

    test('GHN_API_URL đổi được địa chỉ API (production)', async () => {
      process.env.GHN_API_URL = 'https://online-gateway.ghn.vn/shiip/public-api/';
      Order.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue(baseOrder({ paymentMethod: 'COD', totalPrice: 145000 })) });
      axios.post.mockResolvedValue(ok);
      const res = await request(app).post('/api/seller/orders/66a123456789abcdef0123aa/ship');
      expect(res.status).toBe(200);
      const [url, payload] = axios.post.mock.calls[0];
      expect(url).toBe('https://online-gateway.ghn.vn/shiip/public-api/v2/shipping-order/create');
      expect(payload.cod_amount).toBe(145000);
    });
  });

  test('B4: người bán khác -> 403, không gọi GHN', async () => {
    Order.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({ _id: 'o1', sellerId: SELLER_ID, status: 'Pending', paymentMethod: 'COD', shippingAddress: {} })
    });
    const res = await request(app).post('/api/seller/orders/o1/ship').set('x-user', '66a0000000000000000000ff');
    expect(res.status).toBe(403);
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('B4: đơn chưa thanh toán hoặc không còn Pending -> 400', async () => {
    Order.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({ _id: 'o2', sellerId: SELLER_ID, status: 'Pending', paymentMethod: 'VNPAY', paymentStatus: 'unpaid' })
    });
    expect((await request(app).post('/api/seller/orders/o2/ship')).status).toBe(400);
    Order.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({ _id: 'o3', sellerId: SELLER_ID, status: 'Shipped', paymentMethod: 'COD' })
    });
    expect((await request(app).post('/api/seller/orders/o3/ship')).status).toBe(400);
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('B4: SĐT người nhận sai định dạng -> 400 (không thay bằng số gán cứng)', async () => {
    Order.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({
        _id: 'o4', sellerId: SELLER_ID, status: 'Pending', paymentMethod: 'COD',
        shippingAddress: { fullName: 'A', phone: '12345', street: '1 A', wardCode: '20308', districtId: 1442 }
      })
    });
    const res = await request(app).post('/api/seller/orders/o4/ship');
    expect(res.status).toBe(400);
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('B4: Shop chưa có địa chỉ lấy hàng -> 400', async () => {
    mockSeller({ _id: SELLER_ID, name: 'Shop A', shopInfo: {} });
    Order.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({
        _id: 'o5', sellerId: SELLER_ID, status: 'Pending', paymentMethod: 'COD',
        shippingAddress: { fullName: 'A', phone: '0901234567', street: '1 A', wardCode: '20308', districtId: 1442 }
      })
    });
    const res = await request(app).post('/api/seller/orders/o5/ship');
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/địa chỉ lấy hàng/i);
  });

  /**
   * Case 2 (Fail - Missing Data): Đơn hàng thiếu địa chỉ hoặc to_phone -> Kiểm tra HTTP response trả về 400.
   */
  describe('Case 2 (Fail - Missing Data): Thiếu thông tin người nhận', () => {
    test('Trả về 400 khi đơn hàng thiếu số điện thoại (to_phone)', async () => {
      const mockOrderNoPhone = {
        _id: 'order_missing_phone_1',
        sellerId: SELLER_ID,
        status: 'Pending',
        paymentMethod: 'COD',
        shippingAddress: {
          fullName: 'Trần Thị B',
          phone: '', // Thiếu số điện thoại
          street: '456 Lê Lợi, Quận 1',
          wardCode: '20308',
          districtId: 1442
        },
        phone: '',
        orderItems: [{ name: 'Váy hoa', quantity: 1, weight: 200 }],
        save: jest.fn()
      };

      Order.findById.mockReturnValue({
        populate: jest.fn().mockResolvedValue(mockOrderNoPhone)
      });

      const res = await request(app).post('/api/seller/orders/order_missing_phone_1/ship');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/thiếu số điện thoại/i);
      expect(axios.post).not.toHaveBeenCalled();
      expect(mockOrderNoPhone.save).not.toHaveBeenCalled();
    });

    test('Trả về 400 khi đơn hàng thiếu địa chỉ nhận hàng (to_address)', async () => {
      const mockOrderNoAddress = {
        _id: 'order_missing_address_2',
        sellerId: SELLER_ID,
        status: 'Pending',
        paymentMethod: 'COD',
        shippingAddress: {
          fullName: 'Lê Văn C',
          phone: '0901234567',
          street: '', // Thiếu địa chỉ đường
          wardCode: '20308',
          districtId: 1442
        },
        address: '', // Cả address lẫn street đều trống
        phone: '0901234567',
        orderItems: [{ name: 'Giày sneaker', quantity: 1, weight: 500 }],
        save: jest.fn()
      };

      Order.findById.mockReturnValue({
        populate: jest.fn().mockResolvedValue(mockOrderNoAddress)
      });

      const res = await request(app).post('/api/seller/orders/order_missing_address_2/ship');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/thiếu địa chỉ/i);
      expect(axios.post).not.toHaveBeenCalled();
      expect(mockOrderNoAddress.save).not.toHaveBeenCalled();
    });
  });

  /**
   * Case 3 (Fail - GHN Error): Mock Axios văng lỗi (VD: Sai token) -> Kiểm tra HTTP response trả về 500 kèm message lỗi.
   */
  test('Case 3 (Fail - GHN Error): Mock Axios văng lỗi (VD: Sai token) -> Trả về lỗi 500 kèm message', async () => {
    const mockOrder = {
      _id: 'order_ghn_error_3',
      sellerId: SELLER_ID,
      status: 'Pending',
      paymentMethod: 'COD',
      totalPrice: 350000,
      shippingAddress: {
        fullName: 'Phạm Văn D',
        phone: '0912345678',
        street: '789 CMT8, Phường 5, Tân Bình',
        wardCode: '20308',
        districtId: 1442
      },
      orderItems: [{ name: 'Balo laptop', quantity: 1, weight: 800 }],
      save: jest.fn()
    };

    Order.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue(mockOrder)
    });

    // Mock Axios ném lỗi xác thực từ GHN (Invalid Token)
    const ghnAuthError = new Error('Token không hợp lệ hoặc đã hết hạn');
    ghnAuthError.response = {
      status: 500,
      data: {
        code: 401,
        message: 'Token is invalid or expired',
        code_message_value: 'Token không hợp lệ hoặc đã hết hạn'
      }
    };
    axios.post.mockRejectedValue(ghnAuthError);

    const res = await request(app).post('/api/seller/orders/order_ghn_error_3/ship');

    // Kiểm tra HTTP Response trả về 500
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/thất bại|Token không hợp lệ/i);
    // Đảm bảo không đổi trạng thái Order nếu GHN báo lỗi
    expect(orderService.transitionOrder).not.toHaveBeenCalled();
  });
});
