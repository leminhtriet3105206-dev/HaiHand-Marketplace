// ============================================================================
// Cụm chức năng: Xác thực & tài khoản
// Test pop-up đăng nhập: mở/đóng, khóa cuộn, focus, đăng nhập thành công/thất bại.
// ============================================================================
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import LoginModal from './LoginModal';

jest.mock('axios', () => ({ post: jest.fn() }));

const mockToast = { success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn() };
jest.mock('../common/Toast', () => ({ useToast: () => mockToast }));

const renderModal = (props = {}) => {
  const onClose = jest.fn();
  const onSuccess = jest.fn();
  const utils = render(
    <MemoryRouter>
      <LoginModal onClose={onClose} onSuccess={onSuccess} {...props} />
    </MemoryRouter>
  );
  return { ...utils, onClose, onSuccess };
};

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  document.body.style.overflow = '';
  axios.post.mockReset();
  Object.values(mockToast).forEach((fn) => fn.mockReset());
});

afterEach(() => {
  jest.useRealTimers();
});

test('hiện hộp thoại đăng nhập và focus vào ô email', () => {
  renderModal();
  const dialog = screen.getByRole('dialog', { name: 'Chào mừng trở lại' });
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(screen.getByLabelText('Email')).toHaveFocus();
  expect(screen.getByRole('link', { name: 'Tham gia HaiHand' })).toHaveAttribute('href', '/register');
});

test('khóa cuộn trang khi mở và mở khóa khi đóng', () => {
  document.body.style.overflow = 'auto';
  const { unmount } = renderModal();
  expect(document.body.style.overflow).toBe('hidden');
  unmount();
  expect(document.body.style.overflow).toBe('auto');
});

test('nút X đóng pop-up sau hiệu ứng', () => {
  const { onClose } = renderModal();
  fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
  expect(screen.getByTestId('login-modal-overlay')).toHaveClass('is-closing');
  expect(onClose).not.toHaveBeenCalled();
  act(() => { jest.advanceTimersByTime(200); });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('phím Esc đóng pop-up', () => {
  const { onClose } = renderModal();
  fireEvent.keyDown(document, { key: 'Escape' });
  act(() => { jest.advanceTimersByTime(200); });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('bấm ra nền thì đóng, bấm trong hộp thoại thì không', () => {
  const { onClose } = renderModal();
  const panel = screen.getByRole('dialog');
  fireEvent.mouseDown(panel);
  fireEvent.click(panel);
  act(() => { jest.advanceTimersByTime(200); });
  expect(onClose).not.toHaveBeenCalled();

  const overlay = screen.getByTestId('login-modal-overlay');
  fireEvent.mouseDown(overlay);
  fireEvent.click(overlay);
  act(() => { jest.advanceTimersByTime(200); });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('bôi đen chữ trong hộp thoại rồi thả chuột ở nền không đóng pop-up', () => {
  const { onClose } = renderModal();
  fireEvent.mouseDown(screen.getByLabelText('Email'));
  fireEvent.click(screen.getByTestId('login-modal-overlay'));
  act(() => { jest.advanceTimersByTime(200); });
  expect(onClose).not.toHaveBeenCalled();
});

test('đăng nhập thành công: lưu user, báo userUpdated và gọi onSuccess', async () => {
  const user = { _id: 'u1', name: 'Tú', token: 't' };
  axios.post.mockResolvedValueOnce({ data: user });
  const onUpdated = jest.fn();
  window.addEventListener('userUpdated', onUpdated);
  const { onSuccess } = renderModal();

  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'tu@gmail.com' } });
  fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(user));
  expect(axios.post).toHaveBeenCalledWith(expect.stringMatching(/\/api\/users\/login$/), { email: 'tu@gmail.com', password: '123456' });
  expect(JSON.parse(localStorage.getItem('user'))).toEqual(user);
  expect(onUpdated).toHaveBeenCalled();
  window.removeEventListener('userUpdated', onUpdated);
});

test('đăng nhập sai: báo lỗi, pop-up vẫn mở', async () => {
  axios.post.mockRejectedValueOnce({ response: { data: { message: 'Sai mật khẩu' } } });
  const { onSuccess, onClose } = renderModal();
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'tu@gmail.com' } });
  fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'sai' } });
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

  await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('Lỗi', expect.stringContaining('Sai mật khẩu')));
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Đăng nhập' })).not.toBeDisabled();
  expect(localStorage.getItem('user')).toBeNull();
});

test('chuyển sang Quên mật khẩu rồi quay lại', () => {
  renderModal();
  fireEvent.click(screen.getByRole('button', { name: 'Quên mật khẩu?' }));
  expect(screen.getByRole('dialog', { name: 'Lấy lại mật khẩu' })).toBeInTheDocument();
  expect(screen.getByLabelText('Email tài khoản')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Quay lại đăng nhập/ }));
  expect(screen.getByRole('dialog', { name: 'Chào mừng trở lại' })).toBeInTheDocument();
});
