import 'server-only';
import type { ReactNode } from 'react';
import { collectMediaIds } from '@/lib/rich-text/doc';
import { renderRichText } from '@/lib/rich-text/render';
import { Picture } from '../ui/picture';
import { getImageRefs } from './media';

/**
 * Page text as React nodes, with library photos resolved (spec §6.1 RenderedRichText). Photos
 * that were deleted or aren't available to visitors are left out rather than shown broken.
 */
export async function renderPageBody(
  doc: unknown,
  layout: 'default' | 'wide' | 'with_sidebar',
): Promise<ReactNode> {
  const images = await getImageRefs(collectMediaIds(doc));
  const sizes =
    layout === 'wide' ? '(min-width: 1024px) 960px, 100vw' : '(min-width: 768px) 720px, 100vw';
  return renderRichText(doc, {
    renderImage: (id) => {
      const image = images[id];
      if (!image) return null;
      return (
        <figure>
          <Picture image={image} sizes={sizes} />
          {image.caption ? <figcaption>{image.caption}</figcaption> : null}
        </figure>
      );
    },
  });
}
