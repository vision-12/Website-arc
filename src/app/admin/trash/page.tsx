import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import { PageHeader } from '@/components/shared/page-header';
import { requireSection } from '@/features/admin-shell/components/section-placeholder';
import { getSiteSettings } from '@/features/cms/settings/queries';
import { TrashList } from '@/features/trash/components/trash-list';
import { listTrash } from '@/features/trash/queries';
import { can, getAccess } from '@/lib/auth/access';
import { t } from '@/lib/i18n/t';

export const metadata: Metadata = { title: t('admin.sections.trash') };

export default async function TrashPage() {
  await requireSection('trash');
  const access = await getAccess();
  if (!access) forbidden();
  const [{ items, days }, { settings }] = await Promise.all([listTrash(access), getSiteSettings()]);
  return (
    <>
      <PageHeader
        title={t('admin.sections.trash')}
        description={`Removed pages and files stay here for ${days} days. Restore puts them back exactly as they were.`}
      />
      <TrashList
        items={items}
        days={days}
        canPurge={can(access, 'trash.purge')}
        timezone={settings.locale.timezone}
      />
    </>
  );
}
