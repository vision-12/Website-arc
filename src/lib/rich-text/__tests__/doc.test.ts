import { describe, expect, it } from 'vitest';
import { collectMediaIds, normalizeDoc, toPlainText } from '../doc';
import { richTextExtensions } from '../extensions';

const A = '0d3e0000-0000-4000-8000-000000000001';
const B = '0d3e0000-0000-4000-8000-000000000002';
const text = (value: string, marks?: unknown[]) => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});
const para = (...content: unknown[]) => ({ type: 'paragraph', content });
const image = (mediaId: unknown, extra: Record<string, unknown> = {}) => ({
  type: 'image',
  attrs: { mediaId, ...extra },
});

describe('collectMediaIds', () => {
  it('finds images anywhere, once each, and ignores malformed ids', () => {
    const doc = {
      type: 'doc',
      content: [
        image(A),
        image('not-a-uuid'),
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [{ type: 'tableCell', content: [image(B), image(A)] }] },
          ],
        },
      ],
    };
    expect(collectMediaIds(doc)).toEqual([A, B]);
    expect(collectMediaIds(null)).toEqual([]);
  });
});

describe('toPlainText', () => {
  it('joins blocks with spaces and collapses whitespace', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [text('Fees')] },
        para(text('Term one'), text(' is due.')),
        { type: 'bulletList', content: [{ type: 'listItem', content: [para(text('Uniform'))] }] },
      ],
    };
    expect(toPlainText(doc)).toBe('Fees Term one is due. Uniform');
  });
});

describe('normalizeDoc', () => {
  it('accepts documents in the editor schema and keeps their content', () => {
    const result = normalizeDoc({ type: 'doc', content: [para(text('Hello'))] });
    expect(result).toEqual({
      ok: true,
      doc: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { textAlign: null }, content: [text('Hello')] }],
      },
    });
  });

  it('strips URLs and unknown attributes from images', () => {
    const result = normalizeDoc({
      type: 'doc',
      content: [image(A, { src: 'data:image/png;base64,AAAA', onerror: 'x' })],
    });
    expect(result.ok && result.doc.content[0]).toEqual({ type: 'image', attrs: { mediaId: A } });
  });

  it('refuses images that are not from the media library', () => {
    expect(normalizeDoc({ type: 'doc', content: [image(null)] }).ok).toBe(false);
    expect(normalizeDoc({ type: 'doc', content: [image('../../etc')] }).ok).toBe(false);
  });

  it('removes unsafe links but keeps their text', () => {
    const result = normalizeDoc({
      type: 'doc',
      content: [
        para(text('bad', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }])),
        para(text('good', [{ type: 'link', attrs: { href: '/about', target: '_blank' } }])),
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [bad, good] = result.doc.content as { content: { marks?: unknown[] }[] }[];
    expect(bad!.content[0]!.marks).toBeUndefined();
    expect(good!.content[0]!.marks).toEqual([{ type: 'link', attrs: { href: '/about' } }]);
  });

  it('refuses node types outside the schema instead of storing them', () => {
    expect(
      normalizeDoc({ type: 'doc', content: [{ type: 'codeBlock', content: [text('x')] }] }).ok,
    ).toBe(false);
    expect(normalizeDoc({ type: 'doc', content: [{ type: 'iframe' }] }).ok).toBe(false);
    expect(normalizeDoc({ type: 'paragraph' }).ok).toBe(false);
  });
});

describe('extension list', () => {
  it('is the one list the editor and renderer share (no code blocks, h2–h4 only)', () => {
    const names = richTextExtensions.map((e) => e.name);
    expect(names).toEqual(['starterKit', 'image', 'tableKit', 'textAlign']);
  });
});
