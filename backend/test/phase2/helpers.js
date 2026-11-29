/** Dữ liệu mẫu dùng chung cho test Phase 2. */
const ADDRESS = {
  fullName: 'Người Mua', phone: '0901234567', street: '1 Lê Lợi',
  provinceId: 202, provinceName: 'TP.HCM', districtId: 1442, districtName: 'Quận 1', wardCode: '20109', wardName: 'Bến Nghé'
};

function seedBasics(fakes, { wallet = 0, settings = {} } = {}) {
  fakes.Settings.seed({ platformFeePercentage: 5, commissionRate: 5, codEnabled: true, vnpayEnabled: true, haipayEnabled: true, autoApprovePosts: true, ...settings });
  const seller = fakes.User.seed({ name: 'Shop A', role: 'Khách hàng', isSeller: true, sellerStatus: 'approved', walletBalance: 0, pendingBalance: 0 });
  const buyer = fakes.User.seed({
    name: 'Buyer', role: 'Khách hàng', walletBalance: wallet, isWalletActive: true, pendingBalance: 0,
    addresses: [{ ...ADDRESS, isDefault: true }], cart: []
  });
  const admin = fakes.User.seed({ name: 'Admin', role: 'Admin' });
  return { seller, buyer, admin };
}

function seedProduct(fakes, seller, extra = {}) {
  return fakes.Post.seed({
    name: 'Áo', title: 'Áo', price: 100000, category: 'Thời trang', stockQuantity: 5, quantity: 5,
    sellerId: seller._id, author: seller._id, status: 'active', weight: 500, ...extra
  });
}

module.exports = { ADDRESS, seedBasics, seedProduct };
