import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { request, type Category } from '../api/client';
import { cacheFirst } from './cache';

export function useCategories() {
  const [categories, setCategories] = useState<Category[]>([]);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    void cacheFirst('categories', () => request<Category[]>('/api/categories', { signal: controller.signal, timeoutMs: 10000 }),
      (items) => { if (!controller.signal.aborted) setCategories(items); })
      .catch(() => {});
    return () => controller.abort();
  }, []));

  return categories;
}
