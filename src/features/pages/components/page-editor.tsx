'use client';
import { useCallback, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Eye, ImagePlus, Trash2, X } from 'lucide-react';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { SaveStateIndicator } from '@/components/shared/save-state-indicator';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { ConflictDialog } from '@/features/content/components/conflict-dialog';
import type { EditorThumb } from '@/features/content/components/editor-extensions';
import { PublishDialog } from '@/features/content/components/publish-dialog';
import { RichTextEditor } from '@/features/content/components/rich-text-editor';
import { useAutosave } from '@/features/content/components/use-autosave';
import type { LatestVersion, SaveResult } from '@/features/content/types';
import { MediaPicker } from '@/features/media/components/media-picker';
import { useHydrated } from '@/hooks/use-hydrated';
import type { Result } from '@/lib/actions/result';
import { formatDateTime } from '@/lib/dates/zoned';
import { slugify } from '@/lib/text/slug';
import {
  autosavePage,
  discardPageChanges,
  getLatestPage,
  publishPage,
  savePage,
  sendPageBack,
  submitPageForReview,
  trashPage,
  unpublishPage,
} from '../actions';
import type { PageEditorData } from '../queries';
import { LAYOUT_LABELS, PAGE_LAYOUTS, PageFields, RESERVED_ROOT_SLUGS } from '../schema';

const FIELD_LABELS: Record<keyof PageFields, string> = {
  title: 'Title',
  slug: 'Web address',
  body: 'Page text',
  excerpt: 'Summary',
  layout: 'Layout',
  show_in_nav: 'Side menu',
  seo: 'Search and sharing',
  cover_media_id: 'Cover photo',
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const changedKeys = (from: PageFields, to: PageFields) =>
  (Object.keys(FIELD_LABELS) as (keyof PageFields)[]).filter((k) => !same(from[k], to[k]));

type Meta = PageEditorData['page'];

/**
 * The page editor (spec §5.4 /admin/pages/[id]): fields, autosave to the working copy, and the
 * lifecycle actions the user's permissions allow, with conflict handling (ADR-005).
 */
export function PageEditor({ data, timezone }: { data: PageEditorData; timezone: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [meta, setMeta] = useState<Meta>(data.page);
  const [saved, setSaved] = useState<PageFields>(data.saved);
  const [form, setForm] = useState<PageFields>(
    () => ({ ...data.saved, ...data.workingCopy?.data }) as PageFields,
  );
  const [hasWorkingCopy, setHasWorkingCopy] = useState(!!data.workingCopy);
  const [submittedAt, setSubmittedAt] = useState(data.workingCopy?.submittedAt ?? null);
  const [otherEditor, setOtherEditor] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, EditorThumb>>(() =>
    Object.fromEntries(
      Object.entries(data.media).map(([id, m]) => [id, { url: m.url, alt: m.alt }]),
    ),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [resetKey, setResetKey] = useState(0);
  const [slugTouched, setSlugTouched] = useState(
    data.page.publishedAt !== null || data.saved.slug !== slugify(data.saved.title),
  );
  const [busy, start] = useTransition();
  const [publishOpen, setPublishOpen] = useState(false);
  const [coverPicker, setCoverPicker] = useState(false);
  const [ogPicker, setOgPicker] = useState(false);
  const [sendBackOpen, setSendBackOpen] = useState(false);
  const [conflict, setConflict] = useState<{
    latest: LatestVersion<PageFields>;
    fields: (keyof PageFields)[];
    retry: (version: number, values: PageFields) => Promise<void>;
  } | null>(null);
  const errorSummary = useRef<HTMLDivElement>(null);

  const readOnly = !data.can.edit;
  const live = meta.status === 'published';
  const approvalOn = data.approvalOn;
  const canPublish = data.can.publish;
  const parentPath = meta.path.slice(0, meta.path.lastIndexOf('/'));

  const autosave = useAutosave({
    value: form,
    persisted: form,
    enabled: !readOnly,
    save: async (values) => {
      const result = await autosavePage({ id: meta.id, baseVersion: meta.version, data: values });
      if (!result.ok) return false;
      setHasWorkingCopy(true);
      setSubmittedAt(null);
      setOtherEditor(result.data.otherEditor);
      return true;
    },
  });

  const update = useCallback(<K extends keyof PageFields>(key: K, value: PageFields[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      return Object.fromEntries(Object.entries(e).filter(([k]) => k !== key));
    });
  }, []);

  const validate = (): PageFields | null => {
    const parsed = PageFields.safeParse(form);
    const next: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '_form');
        next[key] ??= issue.message;
      }
    }
    if (!meta.parentId && (RESERVED_ROOT_SLUGS as readonly string[]).includes(form.slug)) {
      next.slug = `“${form.slug}” is used by a built-in part of the website. Choose another address.`;
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      requestAnimationFrame(() => errorSummary.current?.focus());
      return null;
    }
    return parsed.success ? parsed.data : null;
  };

  const applyResult = (result: SaveResult, values: PageFields | null) => {
    setMeta((m) => ({
      ...m,
      version: result.version,
      status: result.status,
      publishAt: result.publishAt,
      path: result.path ?? m.path,
      publishedAt:
        result.status === 'published' ? (m.publishedAt ?? new Date().toISOString()) : m.publishedAt,
      updatedAt: new Date().toISOString(),
      updatedByName: 'you',
    }));
    if (values) {
      setSaved(values);
      setHasWorkingCopy(false);
      setSubmittedAt(null);
      autosave.markPersisted(values);
    }
    router.refresh();
  };

  /**
   * Runs a write; on CONFLICT reloads the page. If the other person changed only fields this editor
   * didn't touch, their changes are merged in and the write retried silently (ADR-005 §3).
   */
  const withConflictCheck = async (
    values: PageFields,
    run: (version: number, values: PageFields) => Promise<Result<SaveResult>>,
    onOk: (result: SaveResult, values: PageFields) => void,
  ) => {
    const first = await run(meta.version, values);
    if (first.ok) return onOk(first.data, values);
    if (first.error.code !== 'CONFLICT') {
      toast.error(first.error.message);
      return;
    }
    const latest = await getLatestPage({ id: meta.id });
    if (!latest.ok) {
      toast.error(first.error.message);
      return;
    }
    const mine = changedKeys(saved, values);
    const theirs = changedKeys(saved, latest.data.data);
    const overlap = mine.filter((k) => theirs.includes(k));
    const retry = async (version: number, merged: PageFields) => {
      setMeta((m) => ({ ...m, version }));
      const again = await run(version, merged);
      if (again.ok) onOk(again.data, merged);
      else toast.error(again.error.message);
    };
    if (overlap.length === 0) {
      const merged: PageFields = {
        ...latest.data.data,
        ...Object.fromEntries(mine.map((k) => [k, values[k]])),
      };
      setSaved(latest.data.data);
      setForm(merged);
      await retry(latest.data.version, merged);
      return;
    }
    setConflict({ latest: latest.data, fields: overlap, retry });
  };

  const saveDraft = () => {
    const values = validate();
    if (!values) return;
    start(async () => {
      await withConflictCheck(
        values,
        (version, v) => savePage({ id: meta.id, version, data: v }),
        (result, v) => {
          applyResult(result, v);
          toast.success(live ? 'Changes published' : 'Draft saved');
        },
      );
    });
  };

  const publish = (publishAt?: string) => {
    const values = validate();
    if (!values) return;
    const withChanges = !same(values, saved) || hasWorkingCopy;
    start(async () => {
      await withConflictCheck(
        values,
        (version, v) =>
          publishPage({
            id: meta.id,
            version,
            ...(withChanges ? { data: v } : {}),
            ...(publishAt ? { publishAt } : {}),
          }),
        (result, v) => {
          setPublishOpen(false);
          applyResult(result, v);
          toast.success(
            result.status === 'scheduled'
              ? 'Scheduled'
              : live
                ? 'Changes published'
                : 'Published to the website',
            result.status === 'scheduled' && result.publishAt
              ? `It will appear on ${formatDateTime(result.publishAt, timezone)}.`
              : undefined,
          );
        },
      );
    });
  };

  const submitForReview = () => {
    const values = validate();
    if (!values) return;
    start(async () => {
      await autosave.flush();
      const result = await submitPageForReview({
        id: meta.id,
        version: meta.version,
        data: values,
      });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      if (result.data.result) applyResult(result.data.result, values);
      else {
        setSubmittedAt(new Date().toISOString());
        router.refresh();
      }
      toast.success(
        'Sent for approval',
        'An approver will review it before it goes on the website.',
      );
    });
  };

  const hide = () =>
    start(async () => {
      const result = await unpublishPage({ id: meta.id, version: meta.version });
      if (result.ok) {
        applyResult(result.data, null);
        toast.success(
          meta.status === 'scheduled' ? 'Schedule cancelled' : 'Hidden from the website',
        );
      } else toast.error(result.error.message);
    });

  const discard = () =>
    start(async () => {
      const result = await discardPageChanges({ id: meta.id });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setForm(saved);
      setHasWorkingCopy(false);
      setSubmittedAt(null);
      setResetKey((k) => k + 1);
      autosave.markPersisted(saved);
      toast.success('Changes discarded');
    });

  const preview = async () => {
    // Open the tab inside the click (popup blockers allow that), then load it once the latest
    // changes are in the working copy the preview shows.
    const tab = window.open('about:blank', '_blank');
    await autosave.flush();
    const url = `/preview/page/${meta.id}` as Route;
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      router.push(url);
    }
  };

  const dirty = !same(form, saved);
  const pendingChanges = live && (dirty || hasWorkingCopy);
  const errorList = Object.entries(errors);

  const coverThumb = form.cover_media_id ? thumbs[form.cover_media_id] : undefined;
  const ogThumb = form.seo.ogImageMediaId ? thumbs[form.seo.ogImageMediaId] : undefined;

  return (
    <div className="pb-28">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/pages">
            <ArrowLeft aria-hidden="true" />
            All pages
          </Link>
        </Button>
      </div>

      <header className="mb-6 space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight break-words">
          {form.title || 'Untitled page'}
        </h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          <StatusBadge status={meta.status} />
          {meta.status === 'scheduled' && meta.publishAt ? (
            <span>Goes live {formatDateTime(meta.publishAt, timezone)}</span>
          ) : null}
          <span>
            Version {meta.version}
            {meta.updatedByName ? ` · last saved by ${meta.updatedByName}` : ''}
            {` · ${formatDateTime(meta.updatedAt, timezone)}`}
          </span>
          {!readOnly ? <SaveStateIndicator state={autosave.state} /> : null}
        </div>
        {pendingChanges ? (
          <p className="rounded-md border border-warning bg-card px-4 py-3 text-sm" role="status">
            <strong>You have unpublished changes.</strong>{' '}
            {submittedAt
              ? 'They are waiting for approval. Visitors still see the published version.'
              : 'Visitors still see the published version until the changes are published.'}
          </p>
        ) : null}
        {otherEditor ? (
          <p className="rounded-md border bg-card px-4 py-3 text-sm" role="status">
            {otherEditor} is also editing this page. Your changes are saved together; agree who
            finishes it.
          </p>
        ) : null}
        {readOnly ? (
          <p className="rounded-md border bg-card px-4 py-3 text-sm">
            You can review this page but not change its text.
          </p>
        ) : null}
      </header>

      {errorList.length > 0 ? (
        <div
          ref={errorSummary}
          tabIndex={-1}
          role="alert"
          className="mb-6 rounded-md border border-destructive bg-card p-4 text-sm"
        >
          <p className="font-semibold text-destructive">Please fix these before saving:</p>
          <ul className="mt-2 list-disc pl-5">
            {errorList.map(([key, message]) => (
              <li key={key}>
                <a href={`#field-${key}`} className="underline underline-offset-4">
                  {key in FIELD_LABELS ? FIELD_LABELS[key as keyof PageFields] : 'Page'}: {message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <Field id="title" label="Title" error={errors.title}>
            <Input
              id="field-title"
              value={form.title}
              readOnly={readOnly}
              onChange={(e) => {
                update('title', e.target.value);
                if (!slugTouched) update('slug', slugify(e.target.value));
              }}
              className="h-11 text-lg"
              {...fieldA11y('title', errors.title)}
            />
          </Field>

          <Field
            id="slug"
            label="Web address"
            error={errors.slug}
            help={
              live
                ? 'Changing the address of a live page keeps the old address working: visitors are sent to the new one.'
                : 'Lowercase words joined by hyphens.'
            }
          >
            <div className="flex items-center rounded-md border border-input bg-card focus-within:ring-2 focus-within:ring-ring">
              <span
                className="pl-3 text-sm whitespace-nowrap text-muted-foreground"
                aria-hidden="true"
              >
                {parentPath}/
              </span>
              <input
                id="field-slug"
                value={form.slug}
                readOnly={readOnly}
                onChange={(e) => {
                  setSlugTouched(true);
                  update('slug', e.target.value.toLowerCase().replace(/\s+/g, '-'));
                }}
                className="h-10 min-w-0 flex-1 bg-transparent pr-3 text-base outline-none md:text-sm"
                {...fieldA11y('slug', errors.slug, true)}
              />
            </div>
          </Field>

          <div className="space-y-1.5">
            <Label id="body-label" htmlFor="field-body">
              Page text
            </Label>
            <div id="field-body" tabIndex={-1}>
              <RichTextEditor
                labelId="body-label"
                {...(errors.body ? { describedBy: 'body-error' } : {})}
                value={form.body}
                resetKey={resetKey}
                onChange={(doc) => update('body', doc)}
                thumbs={thumbs}
                onThumb={(id, thumb) => setThumbs((t) => ({ ...t, [id]: thumb }))}
                readOnly={readOnly}
                canUpload={data.can.mediaCreate}
                canDescribe={data.can.edit}
                placeholder="Write the page here. Use headings to break it into sections."
              />
            </div>
            {errors.body ? (
              <p id="body-error" className="text-sm font-medium text-destructive">
                {errors.body}
              </p>
            ) : null}
          </div>

          <Field
            id="excerpt"
            label="Summary (optional)"
            error={errors.excerpt}
            help="One or two sentences, shown in search results on this website and when the page is shared."
          >
            <Textarea
              id="field-excerpt"
              rows={2}
              value={form.excerpt ?? ''}
              readOnly={readOnly}
              onChange={(e) => update('excerpt', e.target.value)}
              {...fieldA11y('excerpt', errors.excerpt, true)}
            />
          </Field>
        </div>

        <aside className="space-y-6" aria-label="Page settings">
          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">Cover photo</h2>
            {coverThumb ? (
              // eslint-disable-next-line @next/next/no-img-element -- admin preview
              <img
                src={coverThumb.url}
                alt={coverThumb.alt}
                className="aspect-video w-full rounded-md object-cover"
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Shown at the top of the page in some layouts.
              </p>
            )}
            {!readOnly ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!hydrated}
                  onClick={() => setCoverPicker(true)}
                >
                  <ImagePlus aria-hidden="true" />
                  {coverThumb ? 'Change' : 'Choose a photo'}
                </Button>
                {coverThumb ? (
                  <Button variant="ghost" size="sm" onClick={() => update('cover_media_id', null)}>
                    <X aria-hidden="true" />
                    Remove
                  </Button>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-sm font-semibold">Layout</h2>
            <Label htmlFor="field-layout" className="sr-only">
              Layout
            </Label>
            <NativeSelect
              id="field-layout"
              value={form.layout}
              disabled={readOnly}
              onChange={(e) => update('layout', e.target.value as PageFields['layout'])}
            >
              {PAGE_LAYOUTS.map((layout) => (
                <option key={layout} value={layout}>
                  {LAYOUT_LABELS[layout]}
                </option>
              ))}
            </NativeSelect>
            <label htmlFor="field-show_in_nav" className="flex min-h-10 items-start gap-3 text-sm">
              <Checkbox
                id="field-show_in_nav"
                checked={form.show_in_nav}
                disabled={readOnly}
                onChange={(e) => update('show_in_nav', e.target.checked)}
                className="mt-0.5"
              />
              <span>List this page in its section’s side menu</span>
            </label>
          </section>

          <details className="group rounded-lg border bg-card p-4">
            <summary className="cursor-pointer text-sm font-semibold">
              Search engines and sharing
            </summary>
            <div className="mt-4 space-y-4">
              <Field
                id="seo-title"
                label="Title in search results"
                error={errors.seo}
                help="Leave empty to use the page title."
              >
                <Input
                  id="field-seo-title"
                  value={form.seo.title ?? ''}
                  readOnly={readOnly}
                  maxLength={70}
                  onChange={(e) => update('seo', { ...form.seo, title: e.target.value })}
                />
              </Field>
              <Field
                id="seo-description"
                label="Description in search results"
                help="Up to 160 characters."
              >
                <Textarea
                  id="field-seo-description"
                  rows={3}
                  value={form.seo.description ?? ''}
                  readOnly={readOnly}
                  maxLength={160}
                  onChange={(e) => update('seo', { ...form.seo, description: e.target.value })}
                />
              </Field>
              <div className="space-y-2">
                <p className="text-sm font-medium">Image when shared</p>
                {ogThumb ? (
                  // eslint-disable-next-line @next/next/no-img-element -- admin preview
                  <img
                    src={ogThumb.url}
                    alt={ogThumb.alt}
                    className="aspect-[1.91/1] w-full rounded-md object-cover"
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Uses the cover photo, or the school’s default image.
                  </p>
                )}
                {!readOnly ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!hydrated}
                      onClick={() => setOgPicker(true)}
                    >
                      {ogThumb ? 'Change' : 'Choose'}
                    </Button>
                    {ogThumb ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const rest = { ...form.seo };
                          delete rest.ogImageMediaId;
                          update('seo', rest);
                        }}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <label
                htmlFor="field-seo-noindex"
                className="flex min-h-10 items-start gap-3 text-sm"
              >
                <Checkbox
                  id="field-seo-noindex"
                  checked={form.seo.noindex ?? false}
                  disabled={readOnly}
                  onChange={(e) => update('seo', { ...form.seo, noindex: e.target.checked })}
                  className="mt-0.5"
                />
                <span>Ask search engines not to list this page</span>
              </label>
            </div>
          </details>

          {data.can.delete && !meta.isSystem ? (
            <section className="rounded-lg border bg-card p-4">
              <h2 className="text-sm font-semibold">Remove</h2>
              {meta.hasChildren ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  This page has sub-pages. Move or remove them first.
                </p>
              ) : (
                <ConfirmDialog
                  trigger={
                    <Button variant="outline" size="sm" className="mt-3 text-destructive">
                      <Trash2 aria-hidden="true" />
                      Move to Trash
                    </Button>
                  }
                  title={`Move “${saved.title}” to Trash?`}
                  description={
                    live
                      ? 'It will disappear from the website straight away. You can restore it from Trash for 30 days.'
                      : 'You can restore it from Trash for 30 days.'
                  }
                  confirmLabel="Move to Trash"
                  destructive
                  onConfirm={async () => {
                    const result = await trashPage({ id: meta.id, version: meta.version });
                    if (result.ok) {
                      toast.success('Moved to Trash');
                      router.push('/admin/pages');
                    } else toast.error(result.error.message);
                  }}
                />
              )}
            </section>
          ) : null}
        </aside>
      </div>

      <ActionBar
        meta={meta}
        live={live}
        readOnly={readOnly}
        approvalOn={approvalOn}
        canPublish={canPublish}
        canApprove={data.can.approve}
        dirty={dirty || hasWorkingCopy}
        submitted={!!submittedAt}
        busy={busy || !hydrated}
        onSave={saveDraft}
        onPublishDialog={() => setPublishOpen(true)}
        onPublishChanges={() => publish()}
        onSubmit={submitForReview}
        onSendBack={() => setSendBackOpen(true)}
        onHide={hide}
        onDiscard={discard}
        onPreview={() => void preview()}
      />

      <PublishDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        timezone={timezone}
        title={form.title}
        busy={busy}
        onPublish={(at) => publish(at)}
      />

      <MediaPicker
        open={coverPicker}
        onOpenChange={setCoverPicker}
        canUpload={data.can.mediaCreate}
        canDescribe={data.can.edit}
        title="Choose a cover photo"
        onPick={(media) => {
          setThumbs((t) => ({ ...t, [media.id]: { url: media.url, alt: media.alt } }));
          update('cover_media_id', media.id);
          setCoverPicker(false);
        }}
      />
      <MediaPicker
        open={ogPicker}
        onOpenChange={setOgPicker}
        canUpload={data.can.mediaCreate}
        canDescribe={data.can.edit}
        title="Choose the image shown when this page is shared"
        onPick={(media) => {
          setThumbs((t) => ({ ...t, [media.id]: { url: media.url, alt: media.alt } }));
          update('seo', { ...form.seo, ogImageMediaId: media.id });
          setOgPicker(false);
        }}
      />

      <SendBackDialog
        open={sendBackOpen}
        onOpenChange={setSendBackOpen}
        busy={busy}
        onSend={(note) =>
          start(async () => {
            const result = await sendPageBack({
              id: meta.id,
              version: meta.version,
              ...(note ? { note } : {}),
            });
            if (!result.ok) {
              toast.error(result.error.message);
              return;
            }
            setSendBackOpen(false);
            if (result.data.result) applyResult(result.data.result, null);
            else {
              setSubmittedAt(null);
              router.refresh();
            }
            toast.success('Sent back to the editor');
          })
        }
      />

      {conflict ? (
        <ConflictDialog
          open
          noun="page"
          byName={conflict.latest.updatedByName}
          at={conflict.latest.updatedAt}
          fields={conflict.fields.map((k) => FIELD_LABELS[k])}
          timezone={timezone}
          busy={busy}
          onCancel={() => setConflict(null)}
          onUseTheirs={() => {
            const theirs = conflict.latest.data;
            setSaved(theirs);
            setForm(theirs);
            setMeta((m) => ({
              ...m,
              version: conflict.latest.version,
              status: conflict.latest.status,
            }));
            setResetKey((k) => k + 1);
            setConflict(null);
            start(async () => {
              await discardPageChanges({ id: meta.id });
              setHasWorkingCopy(false);
              autosave.markPersisted(theirs);
            });
          }}
          onKeepMine={() => {
            const { latest, retry } = conflict;
            setConflict(null);
            start(async () => {
              await retry(latest.version, form);
            });
          }}
        />
      ) : null}
    </div>
  );
}

function fieldA11y(key: string, error: string | undefined, hasHelp = false) {
  const describedBy = [hasHelp ? `help-${key}` : null, error ? `error-${key}` : null]
    .filter(Boolean)
    .join(' ');
  return {
    'aria-invalid': error ? true : undefined,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
  } as const;
}

function Field({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={`field-${id}`}>{label}</Label>
      {children}
      {help ? (
        <p id={`help-${id}`} className="text-xs text-muted-foreground">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`error-${id}`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The sticky bar of what this user can do to this page now (MP §11: plain language). */
function ActionBar(props: {
  meta: Meta;
  live: boolean;
  readOnly: boolean;
  approvalOn: boolean;
  canPublish: boolean;
  canApprove: boolean;
  dirty: boolean;
  submitted: boolean;
  busy: boolean;
  onSave: () => void;
  onPublishDialog: () => void;
  onPublishChanges: () => void;
  onSubmit: () => void;
  onSendBack: () => void;
  onHide: () => void;
  onDiscard: () => void;
  onPreview: () => void;
}) {
  const { meta, live, readOnly, approvalOn, canPublish, canApprove, dirty, submitted, busy } =
    props;
  const inReview = meta.status === 'in_review';
  const scheduled = meta.status === 'scheduled';
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] lg:left-64 lg:px-8">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={busy} onClick={props.onPreview}>
          <Eye aria-hidden="true" />
          Preview
        </Button>
        <span className="flex-1" />
        {live ? (
          <>
            {dirty && !readOnly ? (
              <Button variant="ghost" disabled={busy} onClick={props.onDiscard}>
                Discard changes
              </Button>
            ) : null}
            {canPublish ? (
              <Button variant="outline" disabled={busy} onClick={props.onHide}>
                Hide from website
              </Button>
            ) : null}
            {submitted && canApprove ? (
              <Button variant="outline" disabled={busy} onClick={props.onSendBack}>
                Send back
              </Button>
            ) : null}
            {canPublish ? (
              <Button disabled={busy || !dirty} onClick={props.onPublishChanges}>
                Publish changes
              </Button>
            ) : approvalOn && !readOnly ? (
              <Button disabled={busy || !dirty || submitted} onClick={props.onSubmit}>
                {submitted ? 'Waiting for approval' : 'Submit changes for approval'}
              </Button>
            ) : null}
          </>
        ) : (
          <>
            {scheduled && canPublish ? (
              <Button variant="outline" disabled={busy} onClick={props.onHide}>
                Cancel schedule
              </Button>
            ) : null}
            {inReview && canApprove ? (
              <Button variant="outline" disabled={busy} onClick={props.onSendBack}>
                Send back
              </Button>
            ) : null}
            {!readOnly ? (
              <Button variant="outline" disabled={busy} onClick={props.onSave}>
                Save draft
              </Button>
            ) : null}
            {canPublish ? (
              <Button disabled={busy} onClick={props.onPublishDialog}>
                {inReview
                  ? 'Approve and publish'
                  : scheduled
                    ? 'Publish now or reschedule'
                    : 'Publish to website'}
              </Button>
            ) : approvalOn && !readOnly && !inReview ? (
              <Button disabled={busy} onClick={props.onSubmit}>
                Submit for approval
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function SendBackDialog({
  open,
  onOpenChange,
  busy,
  onSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onSend: (note: string) => void;
}) {
  const [note, setNote] = useState('');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel="Close">
        <DialogHeader>
          <DialogTitle>Send back to the editor</DialogTitle>
          <DialogDescription>
            It stays off the website (or keeps its published version) until it’s submitted again.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="send-back-note">What needs changing? (optional)</Label>
          <Textarea
            id="send-back-note"
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => onSend(note.trim())}>
            Send back
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
