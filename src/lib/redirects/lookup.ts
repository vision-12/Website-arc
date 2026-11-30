/**
 * Old-address redirects for proxy.ts (spec §1.3 redirects, D12: slug changes leave a 308).
 *
 * The proxy can't use 'use cache', and a database round trip on every page view would cost
 * visitors on slow connections, so each server instance keeps the (small) redirect table in memory
 * for a minute: stale-while-revalidate, with a short timeout so a slow database never holds a page.
 * Changes therefore reach visitors within about a minute. No 'server-only' import: the proxy isn't
 * bundled with the react-server condition.
 */
export interface RedirectTarget {
  to: string;
  status: 301 | 302 | 307 | 308;
}

/** Seconds a server keeps the redirect table (REDIRECT_CACHE_SECONDS, default 60; E2E uses 1). */
function ttlMs(): number {
  const seconds = Number(process.env.REDIRECT_CACHE_SECONDS ?? 60);
  return Number.isFinite(seconds) && seconds >= 0 && seconds <= 3600 ? seconds * 1000 : 60_000;
}
const TIMEOUT_MS = 1_500;
const MAX_ROWS = 10_000;

let cached: { at: number; map: Map<string, RedirectTarget> } | null = null;
let inflight: Promise<Map<string, RedirectTarget>> | null = null;

/** Paths that can never be redirects: app sections, files, the homepage. */
export function isRedirectCandidate(pathname: string): boolean {
  if (pathname === '/' || pathname.length > 512) return false;
  if (
    /^\/(admin|api|_next|preview|login|auth|mfa|forgot-password|reset-password|accept-invite)(\/|$)/.test(
      pathname,
    )
  )
    return false;
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  return !last.includes('.');
}

/** "/About/" → "/About"; decoding errors leave the path as it is. */
export function normalisePath(pathname: string): string {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // keep the raw path
  }
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

async function load(supabaseUrl: string, apiKey: string): Promise<Map<string, RedirectTarget>> {
  const url = `${supabaseUrl}/rest/v1/redirects?select=from_path,to_path,status_code&limit=${MAX_ROWS}`;
  const response = await fetch(url, {
    headers: { apikey: apiKey, accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`redirects ${response.status}`);
  const rows = (await response.json()) as {
    from_path: string;
    to_path: string;
    status_code: number;
  }[];
  const map = new Map<string, RedirectTarget>();
  for (const row of rows) {
    const status = [301, 302, 307, 308].includes(row.status_code) ? row.status_code : 308;
    map.set(row.from_path, { to: row.to_path, status: status as RedirectTarget['status'] });
  }
  return map;
}

function refresh(
  supabaseUrl: string,
  apiKey: string,
  now: number,
): Promise<Map<string, RedirectTarget>> {
  inflight ??= load(supabaseUrl, apiKey)
    .then((map) => {
      cached = { at: now, map };
      return map;
    })
    .catch(() => {
      // Keep serving what we had; try again on the next request after a short pause.
      if (cached) cached = { at: now - ttlMs() + 10_000, map: cached.map };
      return cached?.map ?? new Map<string, RedirectTarget>();
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function findRedirect(
  pathname: string,
  options: { supabaseUrl: string | undefined; apiKey: string | undefined; now?: number },
): Promise<RedirectTarget | null> {
  if (!options.supabaseUrl || !options.apiKey || !isRedirectCandidate(pathname)) return null;
  const now = options.now ?? Date.now();
  let map: Map<string, RedirectTarget>;
  if (!cached) {
    map = await refresh(options.supabaseUrl, options.apiKey, now);
  } else {
    map = cached.map;
    if (now - cached.at > ttlMs()) void refresh(options.supabaseUrl, options.apiKey, now);
  }
  const path = normalisePath(pathname);
  return map.get(path) ?? map.get(path.toLowerCase()) ?? null;
}

/** Tests only. */
export function resetRedirectCache(): void {
  cached = null;
  inflight = null;
}
