import type { Metadata } from 'next';
import { PageHeader } from '@/components/shared/page-header';
import { requireSection } from '@/features/admin-shell/components/section-placeholder';
import { MediaLibrary } from '@/features/media/components/media-library';
import { countMissingAlt, listMedia } from '@/features/media/queries';
import { can, getAccess } from '@/lib/auth/access';
import { t } from '@/lib/i18n/t';

export const metadata: Metadata = { title: t('admin.sections.media') };

/** Media library (spec §5.4): photos and PDFs for every page, with required descriptions. */
export default async function MediaPage() {
  await requireSection('media');
  const access = await getAccess();
  const [initial, missingAltCount] = await Promise.all([listMedia({ page: 1 }), countMissingAlt()]);
  return (
    <>
      <PageHeader
        title={t('admin.sections.media')}
        description="Photos and PDFs for the website. Every photo needs a description before it can go on a page."
      />
      <MediaLibrary
        initial={{ items: initial.items, total: initial.total, pages: initial.pages }}
        missingAltCount={missingAltCount}
        can={{
          create: can(access, 'media.create'),
          edit: can(access, 'media.edit'),
          delete: can(access, 'media.delete'),
        }}
      />
    </>
  );
}
