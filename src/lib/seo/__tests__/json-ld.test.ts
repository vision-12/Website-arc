import { describe, expect, it } from 'vitest';
import { serializeJsonLd } from '../json-ld';

describe('serializeJsonLd', () => {
  it('keeps school text from closing the script block', () => {
    const out = serializeJsonLd({ name: 'St Mary</script><script>alert(1)</script>' });
    expect(out).not.toContain('</script>');
    expect(out).not.toContain('<');
    expect(JSON.parse(out)).toEqual({ name: 'St Mary</script><script>alert(1)</script>' });
  });

  it('escapes ampersands and line separators but round-trips them', () => {
    const value = { motto: 'Faith & Service\u2028Always' };
    const out = serializeJsonLd(value);
    expect(out).not.toMatch(/[&\u2028]/);
    expect(JSON.parse(out)).toEqual(value);
  });
});
