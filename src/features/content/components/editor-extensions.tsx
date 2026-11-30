'use client';
import { createContext, useContext } from 'react';
import { Placeholder } from '@tiptap/extensions';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { MediaImage } from '@/lib/rich-text/media-image';
import { richTextExtensions } from '@/lib/rich-text/extensions';

export interface EditorThumb {
  url: string;
  alt: string;
}

/** Photos the editor can show, by media id. Provided around <EditorContent>. */
export const EditorThumbsContext = createContext<Record<string, EditorThumb>>({});

function MediaImageView({ node, selected }: ReactNodeViewProps) {
  const thumbs = useContext(EditorThumbsContext);
  const id = node.attrs.mediaId as string | null;
  const thumb = id ? thumbs[id] : undefined;
  return (
    <NodeViewWrapper
      as="figure"
      className={selected ? 'rt-editor-figure is-selected' : 'rt-editor-figure'}
      data-drag-handle=""
    >
      {thumb ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- editor preview of a library photo */}
          <img src={thumb.url} alt={thumb.alt} draggable={false} />
          {thumb.alt.trim() ? null : (
            <figcaption className="rt-editor-warning">
              This photo needs a description before the page can be saved.
            </figcaption>
          )}
        </>
      ) : (
        <p className="rt-editor-missing">
          This photo is no longer in the media library. Remove it or choose another.
        </p>
      )}
    </NodeViewWrapper>
  );
}

/**
 * The editor's version of the media image node: same schema as the shared one (so documents stay
 * identical), drawn as the photo itself, with a warning when it has no description yet.
 */
export const EditorMediaImage = MediaImage.extend({
  addNodeView() {
    return ReactNodeViewRenderer(MediaImageView);
  },
});

/** Shared list with the image node swapped for the editor view, plus a placeholder hint. */
export function editorExtensions(placeholder: string) {
  return [
    ...richTextExtensions.map((ext) => (ext.name === 'image' ? EditorMediaImage : ext)),
    Placeholder.configure({ placeholder }),
  ];
}
