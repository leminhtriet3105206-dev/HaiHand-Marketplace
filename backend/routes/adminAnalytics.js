// ============================================================================
// Cụm chức năng: Quản trị (admin)
// Trang và API phân tích sản phẩm cho admin (/admin/analytics): số liệu tính trực tiếp
// từ dữ liệu thật (services/productAnalyticsService), có tab Trực tiếp và xuất CSV.
// ============================================================================
const express = require('express');
const {
  createProductAnalyticsService,
  toCsv,
  maskEmail,
  FUNNEL_STEPS,
} = require('../services/productAnalyticsService');

const VALID_SECTIONS = new Set([
  'overview',
  'funnel',
  'customers',
  'products',
  'search',
  'retention',
  'traffic',
  'realtime',
]);

const VALID_DEVICES = new Set(['all', 'mobile', 'desktop', 'tablet']);
const VALID_SOURCES = new Set(['all', 'direct', 'facebook', 'google', 'zalo', 'other']);
const VALID_PRODUCT_SORTS = new Set(['views', 'viewers', 'addToCart', 'cartRate', 'conversion', 'favorites', 'orders', 'units', 'revenue']);
const EXPORT_SECTIONS = new Set(['overview', 'funnel', 'products', 'categories', 'search', 'zero-results', 'customers', 'retention']);

function toVnDateString(dateObj) {
  const vnMs = dateObj.getTime() + 7 * 60 * 60 * 1000;
  return new Date(vnMs).toISOString().slice(0, 10);
}

function parseDateRange(fromParam, toParam) {
  const now = new Date();
  const defaultTo = toVnDateString(now);
  const defaultFrom = toVnDateString(new Date(now.getTime() - 29 * 86400000));

  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  const to = typeof toParam === 'string' && isoRe.test(toParam.trim()) ? toParam.trim() : defaultTo;
  let from = typeof fromParam === 'string' && isoRe.test(fromParam.trim()) ? fromParam.trim() : defaultFrom;

  const fromDate = new Date(`${from}T00:00:00Z`);
  const toDate = new Date(`${to}T00:00:00Z`);

  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime()) || fromDate > toDate) {
    return { from: defaultFrom, to: defaultTo, days: 30, error: null };
  }

  const diffDays = Math.floor((toDate - fromDate) / 86400000) + 1;
  if (diffDays > 365) {
    const clampedFrom = toVnDateString(new Date(toDate.getTime() - 364 * 86400000));
    return { from: clampedFrom, to, days: 365, error: null };
  }

  return { from, to, days: diffDays, error: null };
}


function readParams(query) {
  const { from, to, days } = parseDateRange(query.from, query.to);
  return {
    from,
    to,
    days,
    device: VALID_DEVICES.has(query.device) ? query.device : 'all',
    source: VALID_SOURCES.has(query.source) ? query.source : 'all',
    sort: VALID_PRODUCT_SORTS.has(query.sort) ? query.sort : 'views',
    order: query.order === 'asc' ? 'asc' : 'desc',
  };
}

const dateVn = (d) => (d ? new Date(d).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '');

function buildExport(section, data) {
  switch (section) {
    case 'overview':
      return toCsv(
        [
          { label: 'Ngay', key: 'date' },
          { label: 'NguoiDungHoatDong', key: 'dau' },
          { label: 'DaDangNhap', key: 'loggedInDau' },
          { label: 'Phien', key: 'sessions' },
          { label: 'LuotXemTrang', key: 'pageViews' },
          { label: 'DonHang', key: 'orders' },
          { label: 'GMV', key: 'gmv' },
        ],
        data.dailySeries
      );
    case 'funnel':
      return toCsv(
        [
          { label: 'Buoc', key: 'label' },
          { label: 'SoPhien', key: 'sessions' },
          { label: 'KyTruoc', key: 'previousSessions' },
          { label: 'TyLeTuBuocTruoc(%)', key: 'pctFromPrev' },
          { label: 'TyLeTuDau(%)', key: 'pctFromStart' },
        ],
        data.steps
      );
    case 'products':
      return toCsv(
        [
          { label: 'MaSanPham', key: 'productId' },
          { label: 'TenSanPham', key: 'title' },
          { label: 'DanhMuc', key: 'category' },
          { label: 'Gia', key: 'price' },
          { label: 'LuotXem', key: 'views' },
          { label: 'NguoiXem', key: 'viewers' },
          { label: 'ThemGio', key: 'addToCart' },
          { label: 'YeuThich', key: 'favorites' },
          { label: 'DonHang', key: 'orders' },
          { label: 'SoLuongBan', key: 'units' },
          { label: 'DoanhThu', key: 'revenue' },
          { label: 'TyLeThemGio(%)', get: (r) => Number((r.cartRate * 100).toFixed(2)) },
          { label: 'TyLeChuyenDoi(%)', get: (r) => Number((r.conversion * 100).toFixed(2)) },
        ],
        data.products
      );
    case 'categories':
      return toCsv(
        [
          { label: 'DanhMuc', key: 'category' },
          { label: 'SoSanPham', key: 'products' },
          { label: 'LuotXem', key: 'views' },
          { label: 'NguoiXem', key: 'viewers' },
          { label: 'ThemGio', key: 'addToCart' },
          { label: 'DonHang', key: 'orders' },
          { label: 'DoanhThu', key: 'revenue' },
          { label: 'TyLeChuyenDoi(%)', key: 'conversionRate' },
        ],
        data.categoryStats
      );
    case 'search':
    case 'zero-results':
      return toCsv(
        [
          { label: 'TuKhoa', key: 'query' },
          { label: 'LuotTim', key: 'count' },
          { label: 'CoBamXem', key: 'clicks' },
          { label: 'KhongCoKetQua', key: 'zeroResults' },
          { label: 'CTR(%)', key: 'ctr' },
          { label: 'ChuyenDoi(%)', key: 'conversionRate' },
        ],
        section === 'search' ? data.topQueries : data.zeroResultQueries
      );
    case 'customers':
      return toCsv(
        [
          { label: 'TenKhachHang', key: 'name' },
          { label: 'EmailChe', key: 'emailMasked' },
          { label: 'NhomRFM', key: 'rfmLabel' },
          { label: 'DiemRFM', key: 'rfmScore' },
          { label: 'SoDon365Ngay', key: 'frequency' },
          { label: 'ChiTieu365Ngay', key: 'monetary' },
          { label: 'SoNgayTuLanMuaCuoi', key: 'recencyDays' },
          { label: 'LanMuaCuoi', get: (r) => dateVn(r.lastOrderAt) },
        ],
        data.atRiskCustomers
      );
    case 'retention':
      return toCsv(
        [
          { label: 'TuanBatDau', key: 'cohortWeek' },
          { label: 'SoNguoi', key: 'cohortSize' },
          ...Array.from({ length: 9 }, (_, w) => ({ label: `Tuan${w}(%)`, get: (r) => r.eventRetention[String(w)] })),
          { label: 'SoNguoiMuaMoi', key: 'orderCohortSize' },
          ...Array.from({ length: 9 }, (_, w) => ({ label: `DonTuan${w}(%)`, get: (r) => r.orderRetention[String(w)] })),
        ],
        data.cohorts
      );
    default:
      return null;
  }
}

function createAnalyticsRouter({ checkLogin, getCollection, service } = {}) {
  const router = express.Router();
  const analytics = service || createProductAnalyticsService({ getCollection });

  router.get('/admin/analytics', checkLogin, (req, res) => {
    res.render('analytics', {
      active: 'analytics',
      pageTitle: 'Phân tích Hành vi & Sản phẩm | HaiHand Admin',
      funnelSteps: FUNNEL_STEPS,
      currentUser: req.session?.user,
    });
  });

  router.get('/admin/analytics/api/:section', checkLogin, async (req, res) => {
    const section = String(req.params.section || '').toLowerCase();
    if (!VALID_SECTIONS.has(section)) {
      return res.status(400).json({ success: false, error: 'Mục phân tích không hợp lệ.' });
    }
    const params = readParams(req.query);
    const { days, ...queryParams } = params;
    try {
      const data = await analytics.getSection(section, queryParams, { refresh: req.query.refresh === '1' });
      res.set('Cache-Control', 'no-store');
      return res.json({ success: true, dataSource: 'live', hasSynthetic: false, ...data });
    } catch (err) {
      console.error(`Admin analytics API error [${section}]:`, err);
      return res.status(500).json({ success: false, error: 'Lỗi máy chủ khi truy vấn dữ liệu phân tích.' });
    }
  });

  router.get('/admin/analytics/export/:section', checkLogin, async (req, res) => {
    const section = String(req.params.section || '').toLowerCase().replace(/\.csv$/, '');
    if (!EXPORT_SECTIONS.has(section)) {
      return res.status(400).json({ success: false, error: 'Mục xuất CSV không hợp lệ.' });
    }
    const params = readParams(req.query);
    const { days, ...queryParams } = params;
    const dataSection = section === 'categories' ? 'products' : section === 'zero-results' ? 'search' : section;
    try {
      const data = await analytics.getSection(dataSection, { ...queryParams, limit: 500 });
      const csv = buildExport(section, data);
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="haihand-${section}-${params.from}_${params.to}.csv"`);
      return res.send(csv);
    } catch (err) {
      console.error(`Admin analytics export error [${section}]:`, err);
      return res.status(500).json({ success: false, error: 'Lỗi máy chủ khi xuất CSV.' });
    }
  });

  return router;
}

module.exports = { createAnalyticsRouter, maskEmail, parseDateRange, buildExport };
