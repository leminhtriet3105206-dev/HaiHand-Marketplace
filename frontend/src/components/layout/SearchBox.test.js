import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import axios from 'axios';
import SearchBox from './SearchBox';

jest.mock('axios', () => ({ get: jest.fn(), isCancel: () => false }));

const SUGGEST = {
  keywords: ['iphone 13 pro'],
  products: [{ _id: 'p1', title: 'iPhone 13 Pro 128GB', price: 9900000, image: '' }],
  shops: [{ _id: 's1', name: 'Bán', shopInfo: { shopName: 'iPhone Cũ' }, productCount: 4 }]
};

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}</div>;
}

function Harness({ onSubmit }) {
  const [keyword, setKeyword] = useState('');
  return (
    <MemoryRouter initialEntries={['/']}>
      <SearchBox keyword={keyword} setKeyword={setKeyword} onSubmit={onSubmit} />
      <Routes><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>
  );
}

describe('SearchBox – gợi ý khi gõ', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    axios.get.mockReset();
    axios.get.mockResolvedValue({ data: SUGGEST });
  });
  afterEach(() => jest.useRealTimers());

  const type = async (value) => {
    fireEvent.change(screen.getByRole('combobox'), { target: { value } });
    await act(async () => { jest.advanceTimersByTime(300); });
  };

  test('gõ liên tục chỉ gọi API một lần sau khi ngừng gõ; hiện từ khóa, sản phẩm, Shop', async () => {
    render(<Harness onSubmit={jest.fn()} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'i' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ip' } });
    await type('iph');
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.get.mock.calls[0][1].params).toEqual({ q: 'iph' });
    await waitFor(() => expect(screen.getByText('Sản phẩm')).toBeInTheDocument());
    expect(screen.getByText('Shop')).toBeInTheDocument();
    expect(screen.getByText('4 sản phẩm đang bán')).toBeInTheDocument();
  });

  test('bấm sản phẩm mở trang sản phẩm; bấm Shop mở trang Shop', async () => {
    render(<Harness onSubmit={jest.fn()} />);
    await type('iph');
    await waitFor(() => screen.getByText('Sản phẩm'));
    fireEvent.click(screen.getAllByRole('option')[1]);
    expect(screen.getByTestId('where').textContent).toBe('/post/p1');

    await type('iphone');
    await waitFor(() => screen.getByText('Shop'));
    fireEvent.click(screen.getAllByRole('option')[2]);
    expect(screen.getByTestId('where').textContent).toBe('/shop/s1');
  });

  test('mũi tên xuống + Enter chọn từ khóa gợi ý; Enter không chọn gì thì tìm theo chữ đã gõ', async () => {
    const onSubmit = jest.fn();
    render(<Harness onSubmit={onSubmit} />);
    await type('iph');
    await waitFor(() => screen.getByText('Sản phẩm'));
    const input = screen.getByRole('combobox');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.submit(input.closest('form'));
    expect(onSubmit).toHaveBeenLastCalledWith('iphone 13 pro');

    await type('abc');
    fireEvent.submit(input.closest('form'));
    expect(onSubmit).toHaveBeenLastCalledWith('abc');
  });

  test('gõ không dấu vẫn tô đậm đúng phần có dấu', async () => {
    axios.get.mockResolvedValue({ data: { keywords: [], products: [{ _id: 'p2', title: 'Điện thoại Samsung', price: 1000 }], shops: [] } });
    render(<Harness onSubmit={jest.fn()} />);
    await type('dien thoai');
    await waitFor(() => screen.getByText('Sản phẩm'));
    const strong = screen.getByText('Điện thoại', { selector: 'strong' });
    expect(strong).toBeInTheDocument();
  });
});
