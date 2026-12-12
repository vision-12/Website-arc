'use client';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { SaveStateIndicator } from '@/components/shared/save-state-indicator';
import { toast } from '@/components/ui/toast';
import { useHydrated } from '@/hooks/use-hydrated';
import { cn } from '@/lib/utils';
import { ConflictDialog, OtherEditorsNotice } from '@/features/content/components/editor-notices';
import { useAutosave, type SaveOutcome } from '@/features/content/components/use-autosave';
import type { OtherEditor } from '@/features/content/schema';
import type { MediaItem } from '@/features/media/schema';
import {
  autosaveAppearance,
  createPreviewToken,
  discardAppearance,
  publishAppearance,
} from '../actions';
import { PublishableAppearance } from '../schema';
import { BrandTab, TemplateTab, type TemplateCard } from './brand-tabs';
import { EditorEnvContext, type EditorEnv } from './fields';
import { FooterTab, GoogleTab, HomepageTab, MenuTab, SocialTab } from './site-tabs';
import { changedSections, toDraft, type AppearanceValues } from './values';

const TABS = [
  { key: 'template', label: 'Template' },
  { key: 'brand', label: 'Logo & colours' },
  { key: 'homepage', label: 'Homepage' },
  { key: 'menu', label: 'Menu' },
  { key: 'footer', label: 'Footer' },
  { key: 'social', label: 'Social media' },
  { key: 'google', label: 'Google' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

/** Which tab shows a problem at this path ("theme.primary", "homepage.2.settings.heading"…). */
const tabOf = (path: string): TabKey => {
  if (path === 'theme.template') return 'template';
  const head = path.split('.')[0];
  if (head === 'identity' || head === 'theme') return 'brand';
  if (head === 'navigation') return 'menu';
  if (head === 'seo') return 'google';
  return TABS.find((t) => t.key === head)?.key ?? 'brand';
};

const WIDTHS = [
  { px: 360, label: 'Phone' },
  { px: 768, label: 'Tablet' },
  { px: 1280, label: 'Computer' },
] as const;

const NARROW = '(max-width: 767px)';
const subscribeNarrow = (onChange: () => void) => {
  const query = window.matchMedia(NARROW);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const isNarrow = () => window.matchMedia(NARROW).matches;

export interface AppearanceEditorProps {
  version: number;
  live: AppearanceValues;
  initial: AppearanceValues;
  /** Your unpublished changes were started before someone else published (ADR-019). */
  staleCopy: { savedAt: string; values: AppearanceValues } | null;
  hasCopy: boolean;
  editors: OtherEditor[];
  media: Record<string, MediaItem>;
  pages: EditorEnv['pages'];
  templates: TemplateCard[];
  canManage: boolean;
  canUpload: boolean;
  canDescribe: boolean;
  renderedAt: number;
}

/** The Appearance screen (spec §5.4 `/admin/appearance`, MP §3.3–3.4, §11). */
export function AppearanceEditor(props: AppearanceEditorProps) {
  const router = useRouter();
  const hydrated = useHydrated();
  const editable = props.canManage;
  const [values, setValues] = useState(props.initial);
  const [staleCopy, setStaleCopy] = useState(props.staleCopy);
  const [media, setMedia] = useState(props.media);
  const [tab, setTab] = useState<TabKey>('template');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editors, setEditors] = useState(props.editors);
  const [remoteChanged, setRemoteChanged] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState<'publish' | 'discard' | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [chosenWidth, setWidth] = useState<(typeof WIDTHS)[number]['px'] | null>(null);
  // On a phone or small tablet the preview starts at phone width, so it isn't cropped.
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow, () => false);
  const width = chosenWidth ?? (narrow ? 360 : 1280);
  const summaryRef = useRef<HTMLDivElement>(null);
  const template = useRef(values.theme.template);
  useEffect(() => {
    template.current = values.theme.template;
  }, [values.theme.template]);

  const refreshPreview = useCallback(async () => {
    if (!editable) return;
    const r = await createPreviewToken({ template: template.current, draft: true });
    if (r.ok) setPreviewUrl(`${r.data.url}&r=${Date.now().toString(36)}`);
  }, [editable]);

  const autosave = useAutosave<AppearanceValues>(
    async (snapshot, { force }): Promise<SaveOutcome> => {
      const r = await autosaveAppearance({
        baseVersion: props.version,
        data: toDraft(snapshot),
        ...(force ? { force } : {}),
      });
      if (!r.ok) return 'failed';
      setEditors(r.data.editors);
      if (r.data.stale) setRemoteChanged(true);
      if (r.data.savedAt === null) return 'retry';
      void refreshPreview();
      return 'saved';
    },
  );

  useEffect(() => {
    void refreshPreview();
  }, [refreshPreview]);

  const update = <K extends keyof AppearanceValues>(key: K, v: AppearanceValues[K]) => {
    setValues((current) => {
      const next = { ...current, [key]: v };
      autosave.changed(next);
      return next;
    });
  };

  const env: EditorEnv = {
    editable,
    media,
    addMedia: (item) => setMedia((m) => ({ ...m, [item.id]: item })),
    pages: props.pages,
    canUpload: props.canUpload,
    canDescribe: props.canDescribe,
    errors,
  };

  async function publish() {
    const changes = changedSections(values, props.live);
    if (Object.keys(changes).length === 0) {
      toast.success('Nothing to publish', 'The website already shows these settings.');
      return;
    }
    const parsed = PublishableAppearance.safeParse(changes);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const issue of parsed.error.issues) found[issue.path.join('.')] ??= issue.message;
      setErrors(found);
      const first = Object.keys(found)[0];
      if (first) setTab(tabOf(first));
      summaryRef.current?.focus();
      return;
    }
    setErrors({});
    setBusy('publish');
    await autosave.settle();
    const r = await publishAppearance({ version: props.version, sections: parsed.data });
    setBusy(null);
    if (!r.ok) {
      autosave.resume();
      if (r.error.code === 'CONFLICT') return setConflict(true);
      const found: Record<string, string> = {};
      for (const [k, m] of Object.entries(r.error.fieldErrors ?? {}))
        found[k.replace(/^sections\./, '')] ??= m[0] ?? 'Please check this.';
      setErrors(found);
      toast.error('Not published', r.error.message);
      return;
    }
    autosave.markSaved();
    toast.success('Published to the website', 'Visitors see the changes now.');
    router.refresh();
  }

  async function discard() {
    setBusy('discard');
    const r = await discardAppearance({});
    setBusy(null);
    if (!r.ok) return toast.error('Not discarded', r.error.message);
    autosave.markSaved();
    toast.success('Changes discarded');
    window.location.reload();
  }

  const pending = Object.keys(changedSections(values, props.live)).length > 0;
  const errorList = Object.entries(errors);
  const disabled = !hydrated || busy !== null;

  return (
    <EditorEnvContext.Provider value={env}>
      <div className="space-y-4">
        <ConflictDialog open={conflict} onOpenChange={setConflict} />
        {remoteChanged ? (
          <Banner
            action={
              <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
                Reload
              </Button>
            }
          >
            Someone else has published appearance changes since you opened this screen. Your changes
            are kept; reload to see theirs before publishing.
          </Banner>
        ) : null}
        <OtherEditorsNotice editors={editors} now={props.renderedAt} />
        {staleCopy ? (
          <Banner
            action={
              <>
                <Button
                  size="sm"
                  disabled={disabled}
                  onClick={() => {
                    setValues(staleCopy.values);
                    autosave.changed(staleCopy.values);
                    setStaleCopy(null);
                  }}
                >
                  Show my changes
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => void discard()}
                >
                  Discard them
                </Button>
              </>
            }
          >
            You have unpublished changes made before someone else published. Below is what the
            website shows now.
          </Banner>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
          <p className="min-w-0 flex-1 text-sm">
            {!editable
              ? 'You can look at the appearance settings but not change them.'
              : pending
                ? 'You have changes that are not on the website yet.'
                : 'The website shows these settings.'}
          </p>
          {editable ? <SaveStateIndicator state={autosave.state} /> : null}
          {editable ? (
            <>
              {props.hasCopy || pending ? (
                <ConfirmDialog
                  trigger={
                    <Button variant="outline" disabled={disabled}>
                      Discard changes
                    </Button>
                  }
                  title="Discard your appearance changes?"
                  description="Everything you changed here since the last publish is thrown away. The website stays as it is."
                  confirmLabel="Discard changes"
                  destructive
                  onConfirm={discard}
                />
              ) : null}
              <Button disabled={disabled || !pending} onClick={() => void publish()}>
                {busy === 'publish' ? 'Publishing…' : 'Publish changes'}
              </Button>
            </>
          ) : null}
        </div>

        {errorList.length ? (
          <div
            ref={summaryRef}
            tabIndex={-1}
            role="alert"
            className="rounded-lg border border-destructive p-4"
          >
            <p className="font-semibold">
              Please fix {errorList.length === 1 ? 'this' : 'these'} before publishing:
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {errorList.slice(0, 8).map(([path, message]) => (
                <li key={path}>
                  <button
                    type="button"
                    className="underline underline-offset-4"
                    onClick={() => setTab(tabOf(path))}
                  >
                    {TABS.find((t) => t.key === tabOf(path))?.label}
                  </button>
                  : {message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-4">
            <div
              role="tablist"
              aria-label="Appearance settings"
              className="flex flex-wrap gap-1 border-b"
            >
              {TABS.map((t) => (
                <button
                  key={t.key}
                  id={`tab-${t.key}`}
                  role="tab"
                  type="button"
                  aria-selected={tab === t.key}
                  aria-controls={`panel-${t.key}`}
                  tabIndex={tab === t.key ? 0 : -1}
                  onClick={() => setTab(t.key)}
                  onKeyDown={(e) => {
                    const i = TABS.findIndex((x) => x.key === tab);
                    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                    if (!step) return;
                    e.preventDefault();
                    const next = TABS[(i + step + TABS.length) % TABS.length];
                    if (next) {
                      setTab(next.key);
                      document.getElementById(`tab-${next.key}`)?.focus();
                    }
                  }}
                  className={cn(
                    '-mb-px min-h-11 border-b-2 px-3 text-sm font-medium',
                    tab === t.key
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div
              role="tabpanel"
              id={`panel-${tab}`}
              aria-labelledby={`tab-${tab}`}
              tabIndex={0}
              className="focus-visible:outline-3"
            >
              {tab === 'template' ? (
                <TemplateTab
                  templates={props.templates}
                  value={values.theme.template}
                  onChange={(t) => update('theme', { ...values.theme, template: t })}
                />
              ) : tab === 'brand' ? (
                <BrandTab
                  identity={values.identity}
                  theme={values.theme}
                  onIdentity={(v) => update('identity', v)}
                  onTheme={(v) => update('theme', v)}
                />
              ) : tab === 'homepage' ? (
                <HomepageTab value={values.homepage} onChange={(v) => update('homepage', v)} />
              ) : tab === 'menu' ? (
                <MenuTab value={values.navigation} onChange={(v) => update('navigation', v)} />
              ) : tab === 'footer' ? (
                <FooterTab value={values.footer} onChange={(v) => update('footer', v)} />
              ) : tab === 'social' ? (
                <SocialTab value={values.social} onChange={(v) => update('social', v)} />
              ) : (
                <GoogleTab value={values.seo} onChange={(v) => update('seo', v)} />
              )}
            </div>
          </div>

          {editable ? (
            <section aria-labelledby="preview-heading" className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="preview-heading" className="mr-auto text-base font-semibold">
                  Preview
                </h2>
                <div role="group" aria-label="Preview size" className="flex gap-1">
                  {WIDTHS.map((w) => (
                    <Button
                      key={w.px}
                      size="sm"
                      variant={width === w.px ? 'default' : 'outline'}
                      aria-pressed={width === w.px}
                      onClick={() => setWidth(w.px)}
                    >
                      {w.label}
                    </Button>
                  ))}
                </div>
                <Button size="sm" variant="ghost" onClick={() => void refreshPreview()}>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  Refresh
                </Button>
                {previewUrl ? (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-sm font-medium underline-offset-4 hover:underline"
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />
                    Open full page
                  </a>
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground">
                Only you see this preview. It shows your changes, including ones not published yet.
              </p>
              <div
                role="region"
                aria-label="Preview, scrollable"
                // A scrolling area must be reachable by keyboard (axe scrollable-region-focusable).
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                tabIndex={0}
                className="h-[70dvh] overflow-auto rounded-xl border bg-muted"
              >
                {previewUrl ? (
                  <iframe
                    key={previewUrl}
                    src={previewUrl}
                    title="Preview of the homepage with your changes"
                    style={{ width: `${width}px` }}
                    className="mx-auto block h-full max-w-none border-0 bg-white"
                  />
                ) : (
                  <p className="p-6 text-sm text-muted-foreground">Loading the preview…</p>
                )}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </EditorEnvContext.Provider>
  );
}

function Banner({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-600 bg-amber-50 p-3 text-sm text-amber-950"
    >
      <p className="min-w-0 flex-1">{children}</p>
      {action ? <span className="flex gap-2">{action}</span> : null}
    </div>
  );
}
