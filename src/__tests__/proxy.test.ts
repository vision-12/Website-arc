import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proxy } from '../proxy';

const req = (path: string) => new NextRequest(new URL(path, 'https://www.example-school.test'));

// No Supabase URL in unit tests: refreshSession() returns no claims without network calls,
// which models a signed-out visitor.
beforeEach(() => vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ''));
afterEach(() => vi.unstubAllEnvs());

describe('proxy', () => {
  it('sets a CSP with a fresh nonce on every response and forwards it to the app', async () => {
    const a = await proxy(req('/'));
    const b = await proxy(req('/'));
    const csp = a.headers.get('content-security-policy')!;
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+'/);
    expect(csp).not.toBe(b.headers.get('content-security-policy'));
    expect(a.headers.get('x-middleware-request-x-nonce')).toBe(/'nonce-([^']+)'/.exec(csp)![1]);
  });

  it('sends signed-out visitors of the admin area to the login page, keeping their destination', async () => {
    const res = await proxy(req('/admin/news?page=2'));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location')!);
    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('next')).toBe('/admin/news?page=2');
    expect(res.headers.get('content-security-policy')).toMatch(/nonce-/);
  });

  it('marks admin and auth responses private and noindex', async () => {
    for (const path of ['/admin/overview', '/login', '/auth/confirm']) {
      const res = await proxy(req(path));
      expect(res.headers.get('cache-control'), path).toBe('private, no-store');
      expect(res.headers.get('x-robots-tag'), path).toMatch(/noindex/);
    }
    expect((await proxy(req('/'))).headers.get('cache-control')).toBeNull();
  });

  it('leaves public pages alone', async () => {
    expect((await proxy(req('/'))).status).toBe(200);
    expect((await proxy(req('/administration-policy'))).status).toBe(200);
  });
});

describe('proxy — old addresses (redirects)', () => {
  const rows = [
    { from_path: '/fees', to_path: '/school-fees', status_code: 308 },
    { from_path: '/about/old-history', to_path: '/about/history', status_code: 301 },
  ];

  beforeEach(async () => {
    const { resetRedirectCache } = await import('@/lib/redirects/lookup');
    resetRedirectCache();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example.test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.includes('/rest/v1/redirects')
          ? Promise.resolve(new Response(JSON.stringify(rows), { status: 200 }))
          : Promise.reject(new Error('offline')),
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends an old address to the new one with its status, keeping the query', async () => {
    const res = await proxy(req('/fees?term=1'));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://www.example-school.test/school-fees?term=1');
    const moved = await proxy(req('/about/old-history/'));
    expect(moved.status).toBe(301);
  });

  it('never redirects the admin area, files or unknown addresses', async () => {
    expect((await proxy(req('/school-fees'))).status).toBe(200);
    expect((await proxy(req('/fees.pdf'))).status).toBe(200);
    expect((await proxy(req('/admin/pages'))).status).toBe(307); // login, not a redirect target
  });

  it('keeps serving pages when the redirect table is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('down'))),
    );
    const { resetRedirectCache } = await import('@/lib/redirects/lookup');
    resetRedirectCache();
    expect((await proxy(req('/fees'))).status).toBe(200);
  });
});
