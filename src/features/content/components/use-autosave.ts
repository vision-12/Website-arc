'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SaveState } from '@/components/shared/save-state-indicator';

const MAX_BACKOFF_MS = 60_000;

interface Latest<T> {
  json: string;
  value: T;
  save: (value: T) => Promise<boolean>;
  persistedJson: string;
}

/**
 * Autosave every 10 s while there are changes (MP §5, spec §4.1): the first change starts the
 * clock, so continuous typing saves every 10 s rather than never. Failed saves retry with
 * backoff and wait for the connection to return; leaving the tab saves at once, and closing it
 * with unsaved changes asks first.
 */
export function useAutosave<T>({
  value,
  persisted,
  enabled,
  save,
  intervalMs = 10_000,
}: {
  value: T;
  /** The value as stored when the editor opened (working copy or saved row). */
  persisted: T;
  enabled: boolean;
  save: (value: T) => Promise<boolean>;
  intervalMs?: number;
}) {
  const [persistedJson, setPersistedJson] = useState(() => JSON.stringify(persisted));
  const [phase, setPhase] = useState<'idle' | 'saving' | 'failed'>('idle');
  const json = JSON.stringify(value);
  const dirty = json !== persistedJson;

  const latest = useRef<Latest<T>>({ json, value, save, persistedJson });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<boolean> | null>(null);
  const backoff = useRef(2_000);
  const runRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));

  useEffect(() => {
    latest.current = { ...latest.current, json, value, save };
  });

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const schedule = useCallback((ms: number) => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void runRef.current();
    }, ms);
  }, []);

  const run = useCallback(async (): Promise<boolean> => {
    clear();
    if (running.current) await running.current;
    const snapshot = latest.current;
    if (snapshot.json === snapshot.persistedJson) {
      setPhase('idle');
      return true;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPhase('failed');
      return false;
    }
    setPhase('saving');
    const attempt = snapshot.save(snapshot.value).catch(() => false);
    running.current = attempt;
    const ok = await attempt;
    running.current = null;
    if (ok) {
      latest.current.persistedJson = snapshot.json;
      setPersistedJson(snapshot.json);
      backoff.current = 2_000;
      setPhase('idle');
      if (latest.current.json !== snapshot.json) schedule(intervalMs);
    } else {
      setPhase('failed');
      schedule(backoff.current);
      backoff.current = Math.min(backoff.current * 2, MAX_BACKOFF_MS);
    }
    return ok;
  }, [clear, schedule, intervalMs]);

  useEffect(() => {
    runRef.current = run;
  }, [run]);

  // The first change starts the clock.
  useEffect(() => {
    if (enabled && dirty) schedule(intervalMs);
  }, [enabled, dirty, json, schedule, intervalMs]);

  useEffect(() => {
    if (!enabled) return;
    const online = () => void runRef.current();
    const hidden = () => {
      if (document.visibilityState === 'hidden') void runRef.current();
    };
    const unload = (e: BeforeUnloadEvent) => {
      if (latest.current.json !== latest.current.persistedJson) e.preventDefault();
    };
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('beforeunload', unload);
      clear();
    };
  }, [enabled, clear]);

  /** Record that `next` is now stored (after an explicit save or publish). */
  const markPersisted = useCallback(
    (next: T) => {
      const nextJson = JSON.stringify(next);
      latest.current.persistedJson = nextJson;
      setPersistedJson(nextJson);
      clear();
      setPhase('idle');
    },
    [clear],
  );

  const state: SaveState =
    phase === 'saving' ? 'saving' : phase === 'failed' ? 'unsaved' : dirty ? 'pending' : 'saved';

  return { state, flush: run, markPersisted };
}
