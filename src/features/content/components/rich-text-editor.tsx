'use client';
import { useEffect, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Table as TableIcon,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MediaPicker } from '@/features/media/components/media-picker';
import { safeHref } from '@/lib/rich-text/safe-href';
import type { TiptapDoc } from '@/lib/rich-text/schema';
import { cn } from '@/lib/utils';
import { EditorThumbsContext, editorExtensions, type EditorThumb } from './editor-extensions';
import './rich-text-editor.css';

export interface RichTextEditorProps {
  labelId: string;
  describedBy?: string;
  value: TiptapDoc;
  /** Change it to replace the content from outside (e.g. "use their version" after a conflict). */
  resetKey: number;
  onChange: (doc: TiptapDoc) => void;
  thumbs: Record<string, EditorThumb>;
  onThumb: (id: string, thumb: EditorThumb) => void;
  readOnly?: boolean;
  canUpload: boolean;
  canDescribe: boolean;
  placeholder?: string;
}

/**
 * The school's rich-text editor (spec §0.1 §6.4): Tiptap with exactly the extension list the public
 * renderer uses. immediatelyRender is off (CLAUDE.md) so the server never renders the editor.
 */
export function RichTextEditor({
  labelId,
  describedBy,
  value,
  resetKey,
  onChange,
  thumbs,
  onThumb,
  readOnly = false,
  canUpload,
  canDescribe,
  placeholder = 'Start writing…',
}: RichTextEditorProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const editor = useEditor({
    extensions: editorExtensions(placeholder),
    // TiptapDoc's content is validated as unknown[]; the editor schema checks the nodes themselves.
    content: value as JSONContent,
    editable: !readOnly,
    immediatelyRender: false,
    // Tiptap would inject a <style> element, which the nonce CSP blocks; the base rules are in
    // rich-text-editor.css instead (CLAUDE.md: no runtime-injected styles without a nonce).
    injectCSS: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        class: 'rt-editor-content',
      },
    },
    onUpdate: ({ editor: e }) => onChangeRef.current(e.getJSON() as TiptapDoc),
  });

  useEffect(() => {
    if (editor && resetKey > 0)
      editor.commands.setContent(value as JSONContent, { emitUpdate: false });
    // Only an explicit reset replaces the content; ordinary typing must not loop back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, resetKey]);

  useEffect(() => {
    editor?.setEditable(!readOnly);
  }, [editor, readOnly]);

  return (
    <div className={cn('rounded-md border border-input bg-card', readOnly && 'opacity-90')}>
      {editor && !readOnly ? (
        <Toolbar
          editor={editor}
          labelId={labelId}
          onImage={() => setPickerOpen(true)}
          onLink={() => setLinkOpen(true)}
        />
      ) : null}
      <EditorThumbsContext.Provider value={thumbs}>
        <EditorContent editor={editor} />
      </EditorThumbsContext.Provider>
      {editor ? (
        <>
          <LinkDialog editor={editor} open={linkOpen} onOpenChange={setLinkOpen} />
          <MediaPicker
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            canUpload={canUpload}
            canDescribe={canDescribe}
            title="Add a photo"
            onPick={(media) => {
              onThumb(media.id, { url: media.url, alt: media.alt });
              editor
                .chain()
                .focus()
                .insertContent({ type: 'image', attrs: { mediaId: media.id } })
                .run();
              setPickerOpen(false);
            }}
          />
        </>
      ) : null}
    </div>
  );
}

const BLOCKS = [
  { value: 'p', label: 'Normal text' },
  { value: '2', label: 'Heading' },
  { value: '3', label: 'Subheading' },
  { value: '4', label: 'Small heading' },
] as const;

function Toolbar({
  editor,
  labelId,
  onImage,
  onLink,
}: {
  editor: Editor;
  labelId: string;
  onImage: () => void;
  onLink: () => void;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive('heading', { level: 2 })
        ? '2'
        : e.isActive('heading', { level: 3 })
          ? '3'
          : e.isActive('heading', { level: 4 })
            ? '4'
            : 'p',
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      link: e.isActive('link'),
      table: e.isActive('table'),
      align: e.isActive({ textAlign: 'center' })
        ? 'center'
        : e.isActive({ textAlign: 'right' })
          ? 'right'
          : 'left',
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  const tool = (
    label: string,
    active: boolean,
    onClick: () => void,
    Icon: typeof Bold,
    disabled = false,
  ) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn('size-9', active && 'bg-accent text-accent-foreground')}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </Button>
  );

  return (
    <div
      role="toolbar"
      aria-label="Text formatting"
      className="sticky top-16 z-10 flex flex-wrap items-center gap-0.5 border-b bg-card p-1"
    >
      <label className="sr-only" htmlFor={`${labelId}-block`}>
        Text style
      </label>
      <select
        id={`${labelId}-block`}
        value={state.block}
        onChange={(e) => {
          const v = e.target.value;
          const chain = editor.chain().focus();
          if (v === 'p') chain.setParagraph().run();
          else chain.setHeading({ level: Number(v) as 2 | 3 | 4 }).run();
        }}
        className="h-9 rounded-md border border-input bg-card px-2 text-sm"
      >
        {BLOCKS.map((b) => (
          <option key={b.value} value={b.value}>
            {b.label}
          </option>
        ))}
      </select>
      <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
      {tool('Bold', state.bold, () => editor.chain().focus().toggleBold().run(), Bold)}
      {tool('Italic', state.italic, () => editor.chain().focus().toggleItalic().run(), Italic)}
      {tool('Link', state.link, onLink, Link2)}
      <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
      {tool(
        'Bulleted list',
        state.bullet,
        () => editor.chain().focus().toggleBulletList().run(),
        List,
      )}
      {tool(
        'Numbered list',
        state.ordered,
        () => editor.chain().focus().toggleOrderedList().run(),
        ListOrdered,
      )}
      {tool('Quote', state.quote, () => editor.chain().focus().toggleBlockquote().run(), Quote)}
      <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
      {tool(
        'Align left',
        state.align === 'left',
        () => editor.chain().focus().setTextAlign('left').run(),
        AlignLeft,
      )}
      {tool(
        'Centre',
        state.align === 'center',
        () => editor.chain().focus().setTextAlign('center').run(),
        AlignCenter,
      )}
      {tool(
        'Align right',
        state.align === 'right',
        () => editor.chain().focus().setTextAlign('right').run(),
        AlignRight,
      )}
      <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
      {tool('Add a photo', false, onImage, ImagePlus)}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn('size-9', state.table && 'bg-accent text-accent-foreground')}
            aria-label="Table"
          >
            <TableIcon aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {!state.table ? (
            <DropdownMenuItem
              onSelect={() =>
                editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
              }
            >
              Insert a table
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem onSelect={() => editor.chain().focus().addRowAfter().run()}>
                Add a row below
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => editor.chain().focus().addColumnAfter().run()}>
                Add a column to the right
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => editor.chain().focus().deleteRow().run()}>
                Remove this row
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => editor.chain().focus().deleteColumn().run()}>
                Remove this column
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => editor.chain().focus().deleteTable().run()}>
                Remove the table
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
      {tool('Undo', false, () => editor.chain().focus().undo().run(), Undo2, !state.canUndo)}
      {tool('Redo', false, () => editor.chain().focus().redo().run(), Redo2, !state.canRedo)}
    </div>
  );
}

function LinkDialog({
  editor,
  open,
  onOpenChange,
}: {
  editor: Editor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel="Close">
        <DialogHeader>
          <DialogTitle>Link</DialogTitle>
          <DialogDescription>
            Links open in the same tab, so visitors can always go back.
          </DialogDescription>
        </DialogHeader>
        {open ? <LinkForm editor={editor} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so it starts from the link under the cursor. */
function LinkForm({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const [href, setHref] = useState(
    () => (editor.getAttributes('link') as { href?: string }).href ?? '',
  );
  const [error, setError] = useState<string | null>(null);

  const apply = () => {
    const raw = href.trim();
    const candidate = /^(www\.|[a-z0-9-]+\.[a-z]{2,}(\/|$))/i.test(raw) ? `https://${raw}` : raw;
    const safe = safeHref(candidate);
    if (!safe) {
      setError(
        'Use a web address (https://…), a page on this site (/about), an email (mailto:…) or a phone number (tel:…).',
      );
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: safe }).run();
    onDone();
  };

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        // The dialog is portalled, but React still bubbles submit to any form around the editor.
        e.stopPropagation();
        apply();
      }}
    >
      <Label htmlFor="link-href">Where the link goes</Label>
      <Input
        id="link-href"
        value={href}
        onChange={(e) => setHref(e.target.value)}
        placeholder="https://… or /admissions"
        aria-invalid={error ? true : undefined}
        {...(error ? { 'aria-describedby': 'link-error' } : {})}
      />
      {error ? (
        <p id="link-error" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter className="pt-2">
        {editor.isActive('link') ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              editor.chain().focus().extendMarkRange('link').unsetLink().run();
              onDone();
            }}
          >
            Remove link
          </Button>
        ) : null}
        <Button type="submit">Apply</Button>
      </DialogFooter>
    </form>
  );
}
