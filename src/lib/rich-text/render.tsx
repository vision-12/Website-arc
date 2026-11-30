import 'server-only';
import type { ReactNode } from 'react';
import type { JSONContent } from '@tiptap/core';
import { renderToReactElement } from '@tiptap/static-renderer/pm/react';
import { richTextExtensions, type TextAlignment } from './extensions';
import { isExternalHref, safeHref } from './safe-href';
import { TiptapDoc } from './schema';

export interface RenderOptions {
  /**
   * Renders a media-library image by id. Callers resolve ids first (collectMediaIds) so this stays
   * synchronous; returning null drops the image (deleted or not found).
   */
  renderImage?: (mediaId: string) => ReactNode;
}

const ALIGN_CLASS: Record<TextAlignment, string | undefined> = {
  left: undefined,
  center: 'text-center',
  right: 'text-right',
};

const alignClass = (attrs: Record<string, unknown> | undefined) =>
  ALIGN_CLASS[(attrs?.textAlign as TextAlignment | undefined) ?? 'left'];

/**
 * Server-side rendering of stored rich text (CLAUDE.md: store JSON, render with the static
 * renderer, never dangerouslySetInnerHTML). Returns null for missing or malformed documents, so a
 * bad value hides one block instead of breaking the page.
 */
export function renderRichText(doc: unknown, options: RenderOptions = {}): ReactNode {
  const parsed = TiptapDoc.safeParse(doc);
  if (!parsed.success) return null;
  try {
    return renderToReactElement({
      // Top-level shape checked above; node content is checked against the editor schema here (throws → null).
      content: parsed.data as JSONContent,
      extensions: richTextExtensions,
      options: {
        nodeMapping: {
          paragraph: ({ node, children }) => {
            const className = alignClass(node.attrs);
            return className ? <p className={className}>{children}</p> : <p>{children}</p>;
          },
          heading: ({ node, children }) => {
            const level = node.attrs.level as 2 | 3 | 4;
            const Tag = level === 3 ? 'h3' : level === 4 ? 'h4' : 'h2';
            const className = alignClass(node.attrs);
            return className ? <Tag className={className}>{children}</Tag> : <Tag>{children}</Tag>;
          },
          image: ({ node }) => {
            const id = node.attrs.mediaId as unknown;
            if (typeof id !== 'string' || !options.renderImage) return null;
            return options.renderImage(id) ?? null;
          },
          // Wide tables scroll sideways on phones; the region is focusable so keyboard users can scroll it
          // (axe scrollable-region-focusable).
          table: ({ children }) => (
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            <div className="rt-table" role="region" aria-label="Table" tabIndex={0}>
              <table>
                <tbody>{children}</tbody>
              </table>
            </div>
          ),
          tableRow: ({ children }) => <tr>{children}</tr>,
          tableHeader: ({ node, children }) => (
            <th scope="col" {...spans(node.attrs)}>
              {children}
            </th>
          ),
          tableCell: ({ node, children }) => <td {...spans(node.attrs)}>{children}</td>,
        },
        markMapping: {
          link: ({ mark, children }) => {
            const href = safeHref((mark.attrs as { href?: unknown }).href);
            if (!href) return <>{children}</>;
            // Same tab, by design: new tabs disorient screen-reader and mobile users.
            return isExternalHref(href) ? (
              <a href={href} rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <a href={href}>{children}</a>
            );
          },
        },
        unhandledNode: () => null,
        unhandledMark: ({ children }) => <>{children}</>,
      },
    });
  } catch {
    return null;
  }
}

function spans(attrs: Record<string, unknown>): { colSpan?: number; rowSpan?: number } {
  const colspan = Number(attrs.colspan);
  const rowspan = Number(attrs.rowspan);
  return {
    ...(Number.isInteger(colspan) && colspan > 1 && colspan <= 20 ? { colSpan: colspan } : {}),
    ...(Number.isInteger(rowspan) && rowspan > 1 && rowspan <= 50 ? { rowSpan: rowspan } : {}),
  };
}
