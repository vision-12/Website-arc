import type { Metadata } from 'next';
import { forbidden, notFound } from 'next/navigation';
import { z } from 'zod';
import { requireSection } from '@/features/admin-shell/components/section-placeholder';
import { getSiteSettings } from '@/features/cms/settings/queries';
import { PageEditor } from '@/features/pages/components/page-editor';
import { getPageForEditor } from '@/features/pages/queries';
import { getAccess } from '@/lib/auth/access';

export const metadata: Metadata = { title: 'Edit page' };

/** The page editor (spec §5.4 /admin/pages/[id]); pages.view to open, pages.edit to change. */
export default async function EditPagePage({ params }: { params: Promise<{ id: string }> }) {
  await requireSection('pages');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const access = await getAccess();
  if (!access) forbidden();
  const [data, { settings }] = await Promise.all([getPageForEditor(id, access), getSiteSettings()]);
  if (!data) notFound();
  return <PageEditor key={data.page.id} data={data} timezone={settings.locale.timezone} />;
}
