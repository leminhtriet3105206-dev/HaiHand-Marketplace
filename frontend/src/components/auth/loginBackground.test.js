// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// Test chọn trang nền phía sau pop-up đăng nhập.
// ============================================================================
import { HOME_LOCATION, canBeLoginBackground, pickLoginBackground } from './loginBackground';

const loc = (pathname, key = pathname) => ({ pathname, search: '', hash: '', state: null, key });

test('trang đăng nhập/đăng ký và trang cần đăng nhập không làm nền', () => {
  expect(canBeLoginBackground('/')).toBe(true);
  expect(canBeLoginBackground('/post/123')).toBe(true);
  expect(canBeLoginBackground('/login')).toBe(false);
  expect(canBeLoginBackground('/register')).toBe(false);
  expect(canBeLoginBackground('/cart')).toBe(false);
  expect(canBeLoginBackground('/seller-channel/orders')).toBe(false);
  expect(canBeLoginBackground('/profile')).toBe(false);
  expect(canBeLoginBackground('/products')).toBe(true);
});

test('ưu tiên backgroundLocation do nút Đăng nhập truyền vào', () => {
  const bg = loc('/products');
  expect(pickLoginBackground({ pathname: '/login', state: { backgroundLocation: bg } }, [loc('/')])).toBe(bg);
});

test('không có state: dùng trang vừa xem, bỏ qua trang đích from', () => {
  const product = loc('/post/1');
  const recent = [product, loc('/faq')];
  expect(pickLoginBackground({ pathname: '/login', state: null }, recent)).toBe(recent[1]);
  expect(pickLoginBackground({ pathname: '/login', state: { from: { pathname: '/faq' } } }, recent)).toBe(product);
});

test('vào thẳng /login: nền là trang chủ', () => {
  expect(pickLoginBackground({ pathname: '/login', state: null }, [])).toBe(HOME_LOCATION);
  expect(pickLoginBackground({ pathname: '/login', state: { backgroundLocation: loc('/cart') } }, [])).toBe(HOME_LOCATION);
});
