import { TableKit } from '@tiptap/extension-table';
import TextAlign from '@tiptap/extension-text-align';
import StarterKit from '@tiptap/starter-kit';
import { MediaImage } from './media-image';

/**
 * The one extension list for school rich text (spec §0.1 §6.4). The public static renderer and the
 * admin editor both use it, so everything an editor can write can also be rendered, and nothing
 * else can be stored (actions validate documents against this schema).
 * Headings start at h2: a page's h1 is always its title.
 */
export const richTextExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3, 4] },
    code: false,
    codeBlock: false,
    link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
  }),
  MediaImage,
  TableKit.configure({ table: { resizable: false } }),
  TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center', 'right'] }),
];

export type TextAlignment = 'left' | 'center' | 'right';
