import type { Metadata } from 'next';
import { PageHeader } from '@/components/shared/page-header';
import { requireSection } from '@/features/admin-shell/components/section-placeholder';
import { PagesTree } from '@/features/pages/components/pages-tree';
import { listPages } from '@/features/pages/queries';
import { can, getAccess } from '@/lib/auth/access';
import { t } from '@/lib/i18n/t';

export const metadata: Metadata = { title: t('admin.sections.pages') };

/** Website pages (spec §5.4): the page tree with status, order and nesting. */
export default async function PagesPage() {
  await requireSection('pages');
  const [access, pages] = await Promise.all([getAccess(), listPages()]);
  return (
    <>
      <PageHeader
        title={t('admin.sections.pages')}
        description="The pages of the website, in the order they appear. Drag them, or use each page’s menu, to reorder or nest them."
      />
      <PagesTree
        pages={pages}
        can={{
          create: can(access, 'pages.create'),
          edit: can(access, 'pages.edit'),
          delete: can(access, 'pages.delete'),
        }}
      />
    </>
  );
}
