import { render, screen } from '@testing-library/react';
import App from './App';

// Smoke test: toàn bộ App (provider + router) render được và hiện logo HaiHand ở header.
// Thay cho test mặc định của Create React App ("learn react") không còn đúng với giao diện hiện tại.
test('App render trang chủ với logo HaiHand', async () => {
  window.history.pushState({}, '', '/');
  render(<App />);
  const logos = await screen.findAllByAltText('HaiHand');
  expect(logos.length).toBeGreaterThan(0);
});

// Vào thẳng /login: trang chủ vẫn hiện phía sau, pop-up đăng nhập nổi lên trên.
test('vào thẳng /login hiện pop-up đăng nhập trên nền trang chủ', async () => {
  localStorage.removeItem('user');
  window.history.pushState({}, '', '/login');
  render(<App />);
  expect(await screen.findByRole('dialog', { name: 'Chào mừng trở lại' })).toBeInTheDocument();
  expect(screen.getAllByAltText('HaiHand').length).toBeGreaterThan(1); // logo header + logo pop-up
  expect(document.body.style.overflow).toBe('hidden');
});

// Route cần đăng nhập (/cart) khi chưa đăng nhập: mở pop-up thay vì sang trang riêng.
test('route cần đăng nhập mở pop-up đăng nhập và nhớ trang đích', async () => {
  localStorage.removeItem('user');
  window.history.pushState({}, '', '/cart');
  render(<App />);
  expect(await screen.findByRole('dialog', { name: 'Chào mừng trở lại' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/login');
  expect(window.history.state?.usr?.from?.pathname).toBe('/cart');
});
