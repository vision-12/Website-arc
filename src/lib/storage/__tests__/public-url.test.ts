import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/env/public', () => ({
  publicEnv: { NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.example' },
}));
const { publicObjectUrl } = await import('../public-url');

describe('publicObjectUrl', () => {
  it('builds the public object address for a bucket and path', () => {
    expect(publicObjectUrl('media', 'a/b.jpg')).toBe(
      'https://project.supabase.example/storage/v1/object/public/media/a/b.jpg',
    );
  });
});
