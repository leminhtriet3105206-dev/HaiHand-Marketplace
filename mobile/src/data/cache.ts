import AsyncStorage from '@react-native-async-storage/async-storage';

import { API_URL } from '../api/client';

// Cache-first (stale-while-revalidate) for read-only screens:
// 1. show the last saved copy at once, 2. fetch fresh data from the server,
// 3. replace the screen and save it. If the fetch fails, the saved copy stays visible.
// Writes (checkout, payment, cart, favorites) always go to the server: price, stock
// and payment status must come from the server, so they are never queued offline.

const PREFIX = '@haihand/cache/';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type Entry<T> = { data: T; savedAt: number };
export type CacheResult = { stale: false } | { stale: true; savedAt: number; error: unknown };

const fullKey = (key: string) => `${PREFIX}${encodeURIComponent(API_URL)}/${key}`;

export async function readCache<T>(key: string, isValid: (value: unknown) => boolean): Promise<Entry<T> | null> {
  const raw = await AsyncStorage.getItem(fullKey(key));
  if (!raw) return null;
  try {
    const entry = JSON.parse(raw) as Entry<unknown>;
    if (typeof entry?.savedAt !== 'number' || Date.now() - entry.savedAt > MAX_AGE_MS || !isValid(entry.data)) return null;
    return entry as Entry<T>;
  } catch {
    await AsyncStorage.removeItem(fullKey(key)).catch(() => {});
    return null;
  }
}

export async function writeCache<T>(key: string, data: T) {
  await AsyncStorage.setItem(fullKey(key), JSON.stringify({ data, savedAt: Date.now() } satisfies Entry<T>));
}

export async function cacheFirst<T>(
  key: string,
  fetcher: () => Promise<T>,
  show: (data: T) => void,
  isValid: (value: unknown) => boolean = Array.isArray,
): Promise<CacheResult> {
  const cached = await readCache<T>(key, isValid).catch(() => null);
  if (cached) show(cached.data);
  try {
    const fresh = await fetcher();
    show(fresh);
    void writeCache(key, fresh).catch(() => {});
    return { stale: false };
  } catch (error) {
    if (!cached || (error instanceof Error && error.name === 'AbortError')) throw error;
    return { stale: true, savedAt: cached.savedAt, error };
  }
}

export function staleMessage(result: CacheResult): string {
  if (!result.stale) return '';
  const time = new Date(result.savedAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  return `Đang hiển thị dữ liệu đã lưu lúc ${time}. Kéo xuống để thử tải lại.`;
}

// Saved data belongs to the signed-in user: remove it on logout.
export async function clearUserCaches() {
  const keys = await AsyncStorage.getAllKeys();
  await AsyncStorage.multiRemove(keys.filter((key) => key.startsWith(PREFIX) || key.startsWith('@haihand/cart/')));
}
