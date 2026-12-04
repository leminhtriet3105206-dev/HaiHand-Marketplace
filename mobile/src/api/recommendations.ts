import AsyncStorage from '@react-native-async-storage/async-storage';

import { queryString, request, type Product } from './client';

const guestKey = 'haihand-recommendation-guest';
const newId = () => `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const sessionId = newId();
let guestId: Promise<string> | undefined;
let pendingView = Promise.resolve();

function getGuestId() {
  guestId ??= AsyncStorage.getItem(guestKey).then(async (stored) => {
    if (stored) return stored;
    const id = newId();
    await AsyncStorage.setItem(guestKey, id);
    return id;
  }).catch(() => newId());
  return guestId;
}

export function recordProductView(productId: string, token: string | null) {
  pendingView = pendingView.then(async () => {
    // Signed-in events are identified by JWT. Keep them out of guest history.
    const anonymousId = token ? sessionId : await getGuestId();
    await request('/api/track', {
      method: 'POST',
      token: token ?? undefined,
      body: { type: 'product_view', productId, source: 'detail', anonymousId, sessionId },
      timeoutMs: 5000,
    });
  }).catch(() => {});
}

export type ProductRecommendations = { similar: Product[]; alsoViewed: Product[]; recent: Product[] };

/**
 * Ba nhóm gợi ý ở cuối trang chi tiết, giống web: sản phẩm tương tự, người xem cũng xem,
 * đã xem gần đây. Nhóm nào lỗi thì trả rỗng để màn hình chỉ ẩn nhóm đó.
 */
export async function getProductRecommendations(productId: string, token: string | null, signal: AbortSignal): Promise<ProductRecommendations> {
  const options = {
    token: token ?? undefined,
    headers: token ? undefined : { 'X-Anonymous-Id': await getGuestId() },
    signal,
    timeoutMs: 10000,
  };
  const id = encodeURIComponent(productId);
  const [similar, alsoViewed, recent] = await Promise.allSettled([
    request<Product[]>(`/api/recommendations/similar/${id}?limit=10`, options),
    request<Product[]>(`/api/recommendations/also-viewed/${id}?limit=10`, options),
    pendingView.then(() => request<Product[]>('/api/recommendations/recently-viewed?limit=11', options)),
  ]);
  const pick = (result: PromiseSettledResult<Product[]>) =>
    result.status === 'fulfilled' && Array.isArray(result.value) ? result.value.filter((item) => item?._id && item._id !== productId) : [];
  const similarItems = pick(similar);
  const shown = new Set(similarItems.map((item) => item._id));
  // Không lặp lại sản phẩm đã có ở nhóm "tương tự"
  const alsoViewedItems = pick(alsoViewed).filter((item) => !shown.has(item._id));
  return { similar: similarItems, alsoViewed: alsoViewedItems, recent: pick(recent).slice(0, 10) };
}

export async function getViewedProductRecommendations(token: string | null, signal: AbortSignal) {
  await pendingView;
  if (signal.aborted) return [];
  const options = {
    token: token ?? undefined,
    headers: token ? undefined : { 'X-Anonymous-Id': await getGuestId() },
    signal,
    timeoutMs: 10000,
  };
  const [latest] = await request<Product[]>('/api/recommendations/recently-viewed?limit=1', options);
  if (!latest?.category) return [];
  const items = await request<Product[]>(`/api/recommendations/related-to-recent${queryString({
    productId: latest._id, limit: 8, sameCategoryOnly: 'true',
  })}`, options);
  return items.filter((item) => item._id !== latest._id && item.category === latest.category);
}
