import { getSchema, type JSONContent } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { richTextExtensions } from './extensions';
import { safeHref } from './safe-href';
import { TiptapDoc as TiptapDocSchema, type TiptapDoc } from './schema';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let cachedSchema: ReturnType<typeof getSchema> | null = null;
const schema = () => (cachedSchema ??= getSchema(richTextExtensions));

interface AnyNode {
  type?: unknown;
  text?: unknown;
  attrs?: Record<string, unknown>;
  marks?: { type?: unknown; attrs?: Record<string, unknown> }[];
  content?: unknown;
}

function walk(node: unknown, visit: (n: AnyNode) => void): void {
  if (!node || typeof node !== 'object') return;
  const n = node as AnyNode;
  visit(n);
  if (Array.isArray(n.content)) for (const child of n.content) walk(child, visit);
}

/** Media ids of every image in a document, in order, without duplicates. */
export function collectMediaIds(doc: unknown): string[] {
  const ids = new Set<string>();
  walk(doc, (n) => {
    const id = n.type === 'image' ? n.attrs?.mediaId : undefined;
    if (typeof id === 'string' && UUID.test(id)) ids.add(id);
  });
  return [...ids];
}

const BLOCKS = new Set([
  'paragraph',
  'heading',
  'listItem',
  'blockquote',
  'tableCell',
  'tableHeader',
  'hardBreak',
]);

/** Plain text of a document, for search (`body_text`) and excerpts. Capped at 100,000 characters. */
export function toPlainText(doc: unknown): string {
  const parts: string[] = [];
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    const n = node as AnyNode;
    if (n.type === 'text' && typeof n.text === 'string') parts.push(n.text);
    if (Array.isArray(n.content)) for (const child of n.content) visit(child);
    if (typeof n.type === 'string' && BLOCKS.has(n.type)) parts.push(' ');
  };
  visit(doc);
  return parts.join('').replace(/\s+/g, ' ').trim().slice(0, 100_000);
}

export type NormalizeResult = { ok: true; doc: TiptapDoc } | { ok: false; reason: string };

/**
 * Checks a document against the shared editor schema and returns its canonical form: unknown
 * attributes are dropped, links with unsafe targets lose their link, and image nodes keep only a
 * valid media id. Anything the schema can't represent is refused (never silently stored).
 */
export function normalizeDoc(input: unknown): NormalizeResult {
  const shape = TiptapDocSchema.safeParse(input);
  if (!shape.success) return { ok: false, reason: 'This text is too long or not readable.' };
  let node: PMNode;
  try {
    node = PMNode.fromJSON(schema(), shape.data);
    node.check();
    if (node.type.name !== 'doc') throw new Error('not a document');
  } catch {
    return { ok: false, reason: 'This text contains formatting the editor does not support.' };
  }
  const json = node.toJSON() as JSONContent;
  const problems: string[] = [];
  const clean = (n: JSONContent): JSONContent => {
    const out: JSONContent = { ...n };
    if (n.type === 'image') {
      const id: unknown = n.attrs?.mediaId;
      if (typeof id !== 'string' || !UUID.test(id))
        problems.push('An image is missing from the media library.');
      out.attrs = { mediaId: typeof id === 'string' ? id : null };
    }
    if (n.marks) {
      out.marks = n.marks.flatMap((mark) => {
        if (mark.type !== 'link') return [mark];
        const href = safeHref(mark.attrs?.href);
        return href ? [{ type: 'link', attrs: { href } }] : [];
      });
      if (out.marks.length === 0) delete out.marks;
    }
    if (n.content) out.content = n.content.map(clean);
    return out;
  };
  const doc = clean(json);
  if (problems[0]) return { ok: false, reason: problems[0] };
  return { ok: true, doc: doc as TiptapDoc };
}

export const EMPTY_DOC: TiptapDoc = { type: 'doc', content: [] };
