import { mergeAttributes, Node } from '@tiptap/core';

/**
 * An image from the media library. The document stores only the media id (CLAUDE.md: no base64,
 * no URLs): the file, its size and its description always come from the media library, so
 * replacing a photo there updates every page, and a photo can't be placed without a description
 * (the database refuses the usage). Pasted <img> tags don't match this node and are dropped.
 */
export const MediaImage = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      mediaId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-media-id'),
        renderHTML: (attributes: { mediaId?: string | null }) =>
          attributes.mediaId ? { 'data-media-id': attributes.mediaId } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-media-id]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['figure', mergeAttributes(HTMLAttributes)];
  },
});
