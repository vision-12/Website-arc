import { forbidden } from 'next/navigation';
import { PageHeader } from '@/components/shared/page-header';
import { getSiteSettings } from '@/features/cms/settings/queries';
import { OverviewTiles } from '@/features/overview/components/overview-tiles';
import { loadOverview } from '@/features/overview/tiles';
import { getAccess } from '@/lib/auth/access';
import { t } from '@/lib/i18n/t';

export const metadata = { title: 'Overview' };

/** The admin dashboard (MP §5.10): what needs attention, then counts and recent changes. */
export default async function OverviewPage() {
  const access = await getAccess();
  if (!access) forbidden();
  const firstName = access.fullName.split(' ')[0];
  const [{ tiles, activity }, { settings }] = await Promise.all([
    loadOverview(access),
    getSiteSettings(),
  ]);
  return (
    <>
      <PageHeader
        title={t('admin.overview.heading')}
        {...(firstName ? { description: `Welcome, ${firstName}.` } : {})}
      />
      <OverviewTiles tiles={tiles} activity={activity} timezone={settings.locale.timezone} />
    </>
  );
}
