'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { searchMedia } from '../actions';
import type { MediaItem } from '../queries';

export interface BrowserFilters {
  q: string;
  kind: 'all' | 'image' | 'document';
  missingAlt: boolean;
  page: number;
}

export interface BrowserState {
  items: MediaItem[];
  total: number;
  pages: number;
}

/**
 * Loads pages of the media library for the current filters. Typing is debounced; a newer request
 * always wins over an older one that answers late.
 */
export function useMediaBrowser(initialFilters: BrowserFilters, initial: BrowserState | null) {
  const [filters, setFilters] = useState(initialFilters);
  const [state, setState] = useState<BrowserState | null>(initial);
  const [loading, setLoading] = useState(initial === null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const skipFirst = useRef(initial !== null);

  const load = useCallback(async (f: BrowserFilters) => {
    const id = ++request.current;
    setLoading(true);
    const result = await searchMedia({
      ...(f.q.trim() ? { q: f.q.trim() } : {}),
      ...(f.kind !== 'all' ? { kind: f.kind } : {}),
      ...(f.missingAlt ? { missingAlt: true } : {}),
      page: f.page,
    });
    if (id !== request.current) return;
    setLoading(false);
    if (result.ok) {
      setError(null);
      setState({ items: result.data.items, total: result.data.total, pages: result.data.pages });
    } else {
      setError(result.error.message);
    }
  }, []);

  useEffect(() => {
    if (skipFirst.current) {
      skipFirst.current = false;
      return;
    }
    const timer = setTimeout(() => void load(filters), filters.q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [filters, load]);

  const update = useCallback(
    (patch: Partial<BrowserFilters>) =>
      setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 })),
    [],
  );

  const reload = useCallback(() => void load(filters), [filters, load]);

  const replaceItem = useCallback((item: MediaItem) => {
    setState((s) => (s ? { ...s, items: s.items.map((i) => (i.id === item.id ? item : i)) } : s));
  }, []);

  const removeItem = useCallback((id: string) => {
    setState((s) =>
      s ? { ...s, items: s.items.filter((i) => i.id !== id), total: s.total - 1 } : s,
    );
  }, []);

  return { filters, update, state, loading, error, reload, replaceItem, removeItem };
}
