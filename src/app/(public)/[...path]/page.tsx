import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getSiteSettings } from '@/features/cms/settings/queries';
import { getTemplate } from '@/features/templates/registry';
import { getImageRefs } from '@/features/templates/shared/loaders/media';
import { renderPageBody } from '@/features/templates/shared/loaders/page-body';
import { getPublishedPage } from '@/features/templates/shared/loaders/pages';
import { Picture } from '@/features/templates/shared/ui/picture';
import { RichText } from '@/features/templates/shared/ui/rich-text';
import { SectionNav } from '@/features/templates/shared/ui/section-nav';
import type { ImageRef } from '@/features/templates/types';
import { SLUG_PATTERN } from '@/lib/text/slug';

type Params = Promise<{ path: string[] }>;

/** A real page path, or null for anything that can't be one (no lookup for junk URLs). */
function toPath(segments: readonly string[]): string | null {
  if (segments.length === 0 || segments.length > 3) return null;
  return segments.every((s) => SLUG_PATTERN.test(s) && s.length <= 120)
    ? `/${segments.join('/')}`
    : null;
}

/**
 * Cache Components needs one known value; it renders "not found". Real pages are rendered on first
 * visit and cached by tag (ISR), so publishing never waits for a build.
 */
export function generateStaticParams() {
  return [{ path: ['cms-page'] }];
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const path = toPath((await params).path);
  const page = path ? await getPublishedPage(path) : null;
  if (!page) return {};
  const imageId = page.seo.ogImageMediaId ?? page.coverMediaId;
  const image = imageId ? (await getImageRefs([imageId]))[imageId] : undefined;
  const title = page.seo.title || page.title;
  const description = page.seo.description || page.excerpt || undefined;
  return {
    title,
    ...(description ? { description } : {}),
    alternates: { canonical: page.path },
    ...(page.seo.noindex ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title,
      ...(description ? { description } : {}),
      type: 'website',
      url: page.path,
      ...(image
        ? { images: [{ url: image.src, width: image.width, height: image.height, alt: image.alt }] }
        : {}),
    },
  };
}

/**
 * Website pages built in the CMS (spec §5.1), at their tree path, in the school's template.
 * Params are read outside <Suspense> on purpose: an unknown address is decided before anything is
 * streamed, so it gets a real 404 status (not a soft 404), and each page's first render becomes
 * its cached (ISR) copy. Everything read here is cached by tag.
 */
export default async function CmsPage({ params }: { params: Params }) {
  const path = toPath((await params).path);
  const page = path ? await getPublishedPage(path) : null;
  if (!page) notFound();

  const { settings } = await getSiteSettings();
  const { PageFrame } = getTemplate(settings.theme.template);
  const [body, cover] = await Promise.all([
    renderPageBody(page.body, page.layout),
    page.coverMediaId
      ? getImageRefs([page.coverMediaId])
      : Promise.resolve<Record<string, ImageRef>>({}),
  ]);
  const coverImage = page.coverMediaId ? cover[page.coverMediaId] : undefined;
  const showSidebar = page.layout === 'with_sidebar' && page.sectionLinks.length > 1;

  return (
    <PageFrame
      layout={
        showSidebar ? 'with_sidebar' : page.layout === 'with_sidebar' ? 'default' : page.layout
      }
      title={page.title}
      breadcrumbs={page.breadcrumbs}
      {...(showSidebar ? { sidebar: <SectionNav links={page.sectionLinks} /> } : {})}
    >
      {coverImage ? (
        <Picture
          image={coverImage}
          sizes="(min-width: 1024px) 960px, 100vw"
          priority
          className="mb-8 h-auto w-full rounded-tpl-lg"
        />
      ) : null}
      <RichText {...(page.layout === 'wide' ? {} : { className: 'max-w-3xl' })}>{body}</RichText>
    </PageFrame>
  );
}
