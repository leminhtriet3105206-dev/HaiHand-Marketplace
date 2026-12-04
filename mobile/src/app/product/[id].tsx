import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { formatPrice, imageUrl, productTitle, request, type Product, type User } from '../../api/client';
import { getProductRecommendations, recordProductView, type ProductRecommendations } from '../../api/recommendations';
import { useSession } from '../../auth/SessionContext';
import { ProductTile, Screen, Status } from '../../components/ui';
import { colors } from '../../theme';

const EMPTY_RECOMMENDATIONS: ProductRecommendations = { similar: [], alsoViewed: [], recent: [] };
const DESCRIPTION_LINES = 6;

export default function ProductDetailScreen() {
  const { width } = useWindowDimensions();
  const gallerySize = Math.min(width, 480);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, token, ready } = useSession();
  const lastRecordedView = useRef('');
  const [product, setProduct] = useState<Product | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [imageIndex, setImageIndex] = useState(0);
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [descriptionLong, setDescriptionLong] = useState(false);
  // Gợi ý kèm id sản phẩm mà chúng thuộc về: khác id hiện tại nghĩa là đang tải
  const [recommendationState, setRecommendationState] = useState<{ forId: string; data: ProductRecommendations } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const post = await request<Product | null>(`/api/posts/${id}`);
      if (!post) throw new Error('Không tìm thấy sản phẩm.');
      setProduct(post);
      if (user) {
        const saved = await request<Product[]>(`/api/users/favorites/${user._id}`, { token: token || undefined });
        setFavorite(saved.some((item) => item._id === id));
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không tải được sản phẩm.'); }
    finally { setLoading(false); }
  }, [id, user, token]);

  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  useEffect(() => {
    if (!ready || !product || product._id !== id) return;
    const viewKey = `${user?._id ?? 'guest'}:${product._id}`;
    if (lastRecordedView.current === viewKey) return;
    lastRecordedView.current = viewKey;
    recordProductView(product._id, token);
  }, [id, product, ready, token, user?._id]);

  // Gợi ý tải sau khi đã có sản phẩm (để lượt xem hiện tại được ghi trước "đã xem gần đây")
  const productId = product?._id;
  useEffect(() => {
    if (!ready || !productId) return;
    const controller = new AbortController();
    getProductRecommendations(productId, token, controller.signal)
      .catch(() => EMPTY_RECOMMENDATIONS)
      .then((data) => { if (!controller.signal.aborted) setRecommendationState({ forId: productId, data }); });
    return () => controller.abort();
  }, [productId, ready, token]);
  const recommendations = recommendationState?.data ?? EMPTY_RECOMMENDATIONS;
  const recommendationsLoading = !!productId && recommendationState?.forId !== productId;

  const requireLogin = () => { if (!user) { router.push('/login'); return false; } return true; };
  const addToCart = async (buyNow = false) => {
    if (!requireLogin() || !product) return;
    setBusy(true); setMessage(null);
    try {
      await request('/api/users/cart', { method: 'POST', token: token || undefined, body: { userId: user!._id, postId: product._id, quantity: 1 } });
      if (buyNow) router.push('/cart'); else setMessage({ text: 'Đã thêm vào giỏ hàng.' });
    } catch (cause) { setMessage({ text: cause instanceof Error ? cause.message : 'Không thêm được vào giỏ hàng.', error: true }); }
    finally { setBusy(false); }
  };
  const toggleFavorite = async () => {
    if (!requireLogin() || !product) return;
    try {
      await request('/api/users/favorites', { method: 'POST', token: token || undefined, body: { userId: user!._id, postId: product._id } });
      setFavorite((value) => !value);
    } catch (cause) { setMessage({ text: cause instanceof Error ? cause.message : 'Không cập nhật được yêu thích.', error: true }); }
  };

  const seller = product && typeof product.sellerId === 'object' ? product.sellerId as User : product && typeof product.author === 'object' ? product.author as User : null;
  const images = product ? (product.images?.length ? product.images : product.image ? [product.image] : []) : [];
  const soldOut = product?.stockQuantity === 0;
  const isOwnProduct = !!seller && seller._id === user?._id;
  const discount = product?.originalPrice && product.originalPrice > product.price
    ? Math.round((1 - product.price / product.originalPrice) * 100) : 0;
  const onGalleryScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setImageIndex(Math.round(event.nativeEvent.contentOffset.x / gallerySize));
  };

  const bottomBar = product && !loading ? <View style={s.bottomBar}>
    {!!message && <Text style={[s.message, message.error && s.messageError]} accessibilityLiveRegion="polite">{message.text}</Text>}
    <View style={s.bottomRow}>
      {seller && !isOwnProduct && <Pressable accessibilityRole="button" accessibilityLabel="Nhắn tin người bán" style={s.iconButton}
        onPress={() => router.push({ pathname: '/chat/[userId]', params: { userId: seller._id, postId: product._id } })}>
        <Ionicons name="chatbubble-ellipses-outline" size={22} color={colors.orange} />
        <Text style={s.iconButtonText}>Chat</Text>
      </Pressable>}
      {soldOut ? <View style={[s.actionButton, s.soldOutButton]}><Text style={s.soldOutText}>Sản phẩm đã hết hàng</Text></View> : <>
        <Pressable accessibilityRole="button" disabled={busy || isOwnProduct} onPress={() => void addToCart()} style={[s.actionButton, s.cartButton, (busy || isOwnProduct) && s.disabled]}>
          <Ionicons name="bag-add-outline" size={19} color={colors.orange} />
          <Text style={s.cartButtonText}>Thêm vào giỏ</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy || isOwnProduct} onPress={() => void addToCart(true)} style={[s.actionButton, s.buyButton, (busy || isOwnProduct) && s.disabled]}>
          {busy ? <ActivityIndicator color={colors.text} /> : <Text style={s.buyButtonText}>Mua ngay</Text>}
        </Pressable>
      </>}
    </View>
  </View> : null;

  return <Screen title="Chi tiết sản phẩm" bottom={bottomBar}>
    <Status loading={loading} error={error} onRetry={load} />
    {product && !loading && <>
      <View style={[s.galleryWrap, { width: gallerySize }]}>
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onGalleryScroll}>
          {images.length ? images.map((path, index) => {
            const uri = imageUrl(path);
            return uri ? <Image key={`${path}-${index}`} source={{ uri }} resizeMode="contain" style={{ width: gallerySize, height: gallerySize }} /> : null;
          }) : <View style={[s.noImage, { width: gallerySize, height: gallerySize }]}><Ionicons name="image-outline" size={48} color={colors.muted} /></View>}
        </ScrollView>
        {images.length > 1 && <Text style={s.imageCounter}>{Math.min(imageIndex + 1, images.length)}/{images.length}</Text>}
        {discount > 0 && <Text style={s.discountBadge}>-{discount}%</Text>}
      </View>

      <View style={s.card}>
        <View style={s.priceRow}>
          <Text style={s.price}>{formatPrice(product.price)}</Text>
          {discount > 0 && <Text style={s.oldPrice}>{formatPrice(product.originalPrice!)}</Text>}
        </View>
        <View style={s.titleRow}>
          <Text style={s.title}>{productTitle(product)}</Text>
          <Pressable accessibilityLabel={favorite ? 'Bỏ yêu thích' : 'Yêu thích'} onPress={toggleFavorite} hitSlop={8}>
            <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={26} color={favorite ? colors.red : colors.orange} />
          </Pressable>
        </View>
        <View style={s.chips}>
          <Chip icon="pricetag-outline" label={product.condition || 'Đã qua sử dụng'} />
          <Chip icon="location-outline" label={product.location || 'Việt Nam'} />
          {typeof product.stockQuantity === 'number' && <Chip icon="cube-outline" label={soldOut ? 'Hết hàng' : `Còn ${product.stockQuantity}`} danger={soldOut} />}
          {!!product.soldCount && <Chip icon="flame-outline" label={`Đã bán ${product.soldCount}`} />}
        </View>
      </View>

      {seller && <Pressable style={[s.card, s.sellerCard]} onPress={() => router.push({ pathname: '/user/[id]', params: { id: seller._id } })}>
        <SellerAvatar seller={seller} />
        <View style={s.sellerInfo}>
          <Text style={s.sellerName} numberOfLines={1}>{seller.shopInfo?.shopName || seller.name}</Text>
          <Text style={s.meta}>{seller.isSeller ? 'Shop trên HaiHand' : 'Người bán'}</Text>
        </View>
        <View style={s.viewShop}><Text style={s.viewShopText}>Xem shop</Text><Ionicons name="chevron-forward" size={15} color={colors.orange} /></View>
      </Pressable>}

      <View style={s.card}>
        <Text style={s.sectionTitle}>Mô tả sản phẩm</Text>
        <Text style={s.description} numberOfLines={descriptionOpen ? undefined : DESCRIPTION_LINES}
          onTextLayout={(event) => { if (!descriptionOpen && event.nativeEvent.lines.length >= DESCRIPTION_LINES) setDescriptionLong(true); }}>
          {product.description || 'Người bán chưa thêm mô tả.'}
        </Text>
        {descriptionLong && <Pressable onPress={() => setDescriptionOpen((open) => !open)} style={s.moreButton}>
          <Text style={s.moreText}>{descriptionOpen ? 'Thu gọn' : 'Xem thêm'}</Text>
          <Ionicons name={descriptionOpen ? 'chevron-up' : 'chevron-down'} size={15} color={colors.orange} />
        </Pressable>}
      </View>

      <View style={[s.card, s.safety]}>
        <Ionicons name="shield-checkmark-outline" size={22} color={colors.orange} />
        <Text style={s.safetyText}>Thanh toán qua HaiHand được giữ an toàn (escrow) cho đến khi bạn xác nhận đã nhận hàng.</Text>
      </View>

      {recommendationsLoading
        ? <View style={s.recoLoading}><ActivityIndicator color={colors.orange} /></View>
        : <>
          <RecommendationRow title="Sản phẩm tương tự" subtitle="Cùng danh mục, mức giá tương đồng" products={recommendations.similar} />
          <RecommendationRow title="Người xem sản phẩm này cũng xem" subtitle="Được nhiều khách hàng khác quan tâm" products={recommendations.alsoViewed} />
          <RecommendationRow title="Bạn đã xem gần đây" products={recommendations.recent} />
        </>}
    </>}
  </Screen>;
}

function Chip({ icon, label, danger = false }: { icon: keyof typeof Ionicons.glyphMap; label: string; danger?: boolean }) {
  return <View style={[s.chip, danger && s.chipDanger]}>
    <Ionicons name={icon} size={13} color={danger ? colors.red : colors.muted} />
    <Text style={[s.chipText, danger && s.chipTextDanger]} numberOfLines={1}>{label}</Text>
  </View>;
}

function SellerAvatar({ seller }: { seller: User }) {
  const uri = imageUrl(seller.shopInfo?.avatar || seller.avatar || '');
  if (uri) return <Image source={{ uri }} style={s.avatar} />;
  return <View style={[s.avatar, s.avatarFallback]}><Text style={s.avatarLetter}>{(seller.shopInfo?.shopName || seller.name || '?').charAt(0).toUpperCase()}</Text></View>;
}

function RecommendationRow({ title, subtitle, products }: { title: string; subtitle?: string; products: Product[] }) {
  if (!products.length) return null;
  return <View style={s.recoSection}>
    <Text style={s.recoTitle}>{title}</Text>
    {!!subtitle && <Text style={s.recoSubtitle}>{subtitle}</Text>}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.recoList}>
      {products.map((item) => <ProductTile key={item._id} product={item} style={s.recoTile} />)}
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  galleryWrap: { marginHorizontal: -14, marginTop: -14, alignSelf: 'center', backgroundColor: '#F4ECE8' },
  noImage: { alignItems: 'center', justifyContent: 'center' },
  imageCounter: { position: 'absolute', right: 12, bottom: 12, backgroundColor: '#1E1B19AA', color: '#FFFFFF', fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden' },
  discountBadge: { position: 'absolute', left: 12, top: 12, backgroundColor: colors.red, color: '#FFFFFF', fontSize: 12, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, overflow: 'hidden' },
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: 15, marginTop: 12, borderWidth: 1, borderColor: colors.border },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' },
  price: { color: colors.orange, fontSize: 26, fontWeight: '800' }, oldPrice: { color: colors.muted, textDecorationLine: 'line-through', fontSize: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 6 }, title: { color: colors.text, fontSize: 18, fontWeight: '700', flex: 1, lineHeight: 25 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%', backgroundColor: colors.background, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 5, borderWidth: 1, borderColor: colors.border },
  chipDanger: { borderColor: colors.red, backgroundColor: '#FDECEC' }, chipText: { color: colors.muted, fontSize: 12, fontWeight: '600', flexShrink: 1 }, chipTextDanger: { color: colors.red },
  meta: { color: colors.muted, fontSize: 12, marginTop: 3 },
  sellerCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#F4ECE8' }, avatarFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.yellow }, avatarLetter: { color: colors.text, fontSize: 19, fontWeight: '800' },
  sellerInfo: { flex: 1, minWidth: 0 }, sellerName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  viewShop: { flexDirection: 'row', alignItems: 'center', gap: 2, borderWidth: 1, borderColor: colors.orange, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5 }, viewShopText: { color: colors.orange, fontSize: 12, fontWeight: '700' },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: 7 }, description: { color: colors.text, lineHeight: 22, fontSize: 14 },
  moreButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 3, marginTop: 8, paddingVertical: 4, paddingHorizontal: 10 }, moreText: { color: colors.orange, fontWeight: '700', fontSize: 13 },
  safety: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFFBEB' }, safetyText: { flex: 1, color: colors.text, fontSize: 12.5, lineHeight: 18 },
  recoLoading: { paddingVertical: 28 },
  recoSection: { marginTop: 20 }, recoTitle: { color: colors.text, fontSize: 17, fontWeight: '800' }, recoSubtitle: { color: colors.muted, fontSize: 12, marginTop: 2 },
  recoList: { gap: 9, paddingTop: 10, paddingRight: 4 }, recoTile: { width: 152 },
  bottomBar: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10 },
  message: { color: '#166534', fontSize: 12.5, marginBottom: 6, textAlign: 'center' }, messageError: { color: colors.red },
  bottomRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  iconButton: { width: 56, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }, iconButtonText: { color: colors.orange, fontSize: 10, fontWeight: '700', marginTop: 1 },
  actionButton: { flex: 1, minHeight: 48, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  cartButton: { borderWidth: 1.5, borderColor: colors.orange, backgroundColor: '#FFF4EC' }, cartButtonText: { color: colors.orange, fontWeight: '700', fontSize: 14 },
  buyButton: { backgroundColor: colors.yellow }, buyButtonText: { color: colors.text, fontWeight: '800', fontSize: 15 },
  soldOutButton: { backgroundColor: '#EEE7E3' }, soldOutText: { color: colors.muted, fontWeight: '700', fontSize: 14 },
  disabled: { opacity: 0.55 },
});
