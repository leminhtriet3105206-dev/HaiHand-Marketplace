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
