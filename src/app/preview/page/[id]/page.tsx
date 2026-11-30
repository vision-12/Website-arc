import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { getSiteSettings } from '@/features/cms/settings/queries';
import { getPageForPreview } from '@/features/pages/queries';
import { getTemplate } from '@/features/templates/registry';
import { getImageRefs } from '@/features/templates/shared/loaders/media';
import { renderPageBody } from '@/features/templates/shared/loaders/page-body';
import { resolveShell } from '@/features/templates/shared/shell';
import { TemplatePage } from '@/features/templates/shared/template-page';
import { themeStyle } from '@/features/templates/shared/theme-style';
import { Picture } from '@/features/templates/shared/ui/picture';
import { RichText } from '@/features/templates/shared/ui/rich-text';
import { can, getAccess } from '@/lib/auth/access';
import { currentYear } from '@/lib/dates/current-year';
import { t } from '@/lib/i18n/t';

type Params = Promise<{ id: string }>;

export const metadata: Metadata = { title: 'Page preview' };

/** Cache Components needs one known value; real ids render on request (signed in, never cached). */
export function generateStaticParams() {
  return [{ id: '00000000-0000-4000-8000-000000000000' }];
}

/**
 * A page as it will look on the website, with unpublished changes (spec §4.1 Preview, §8.5 "preview
 * banner + noindex"). Signed-in only (proxy.ts), never indexed (preview layout), never cached.
 */
export default function PagePreview({ params }: { params: Params }) {
  return (
    <Suspense fallback={null}>
      <Preview params={params} />
    </Suspense>
  );
}

async function Preview({ params }: { params: Params }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const access = await getAccess();
  if (!access) redirect(`/login?next=${encodeURIComponent(`/preview/page/${id}`)}`);
  if (!can(access, 'pages.view')) notFound();
  const page = await getPageForPreview(id);
  if (!page) notFound();

  const { settings } = await getSiteSettings();
  const template = getTemplate(settings.theme.template);
  const [shell, body, cover] = await Promise.all([
    resolveShell(settings, await currentYear()),
    renderPageBody(page.body, page.layout),
    page.coverMediaId ? getImageRefs([page.coverMediaId]) : Promise.resolve(null),
  ]);
  const coverImage = page.coverMediaId && cover ? cover[page.coverMediaId] : undefined;
  const { PageFrame } = template;

  return (
    <>
      <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-neutral-900 px-4 py-2 text-center text-sm text-white">
        <span>
          {page.status === 'published'
            ? page.withChanges
              ? 'Preview with unpublished changes. Visitors still see the published version.'
              : 'Preview of a published page.'
            : 'Preview. This page is not on the website yet.'}
        </span>
        <Link
          href={`/admin/pages/${page.id}` as Route}
          className="font-semibold underline underline-offset-4"
        >
          Back to the editor
        </Link>
      </p>
      <TemplatePage template={template} shell={shell} style={themeStyle(settings.theme)}>
        <PageFrame
          layout={page.layout === 'with_sidebar' ? 'default' : page.layout}
          title={page.title}
          breadcrumbs={[{ label: t('site.home'), href: '/' }, { label: page.title }]}
        >
          {coverImage ? (
            <Picture
              image={coverImage}
              sizes="(min-width: 1024px) 960px, 100vw"
              className="mb-8 h-auto w-full rounded-tpl-lg"
            />
          ) : null}
          <RichText {...(page.layout === 'wide' ? {} : { className: 'max-w-3xl' })}>
            {body}
          </RichText>
        </PageFrame>
      </TemplatePage>
    </>
  );
}
