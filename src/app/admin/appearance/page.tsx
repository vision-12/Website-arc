import { requireSection } from '@/features/admin-shell/components/section-placeholder';
import { AppearanceEditor } from '@/features/appearance/components/appearance-editor';
import { loadAppearanceEditor } from '@/features/appearance/queries';
import { can, requireUser } from '@/lib/auth/access';
import { requestTime } from '@/lib/dates/zoned';

export const metadata = { title: 'Website appearance' };

/** Website appearance (spec §5.4, MP §3.3–3.4, ADR-019): template, brand, homepage, menu… */
export default async function AppearancePage() {
  await requireSection('appearance');
  const access = await requireUser();
  const state = await loadAppearanceEditor(access.userId);
  if (!state) {
    return (
      <p className="rounded-lg border p-6">
        The website settings could not be read. Reload the page; if this keeps happening, contact
        Altrastate support.
      </p>
    );
  }
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Website appearance</h1>
      <AppearanceEditor
        key={state.version}
        {...state}
        canManage={can(access, 'appearance.manage')}
        canUpload={can(access, 'media.create')}
        canDescribe={can(access, 'media.edit')}
        renderedAt={requestTime()}
      />
    </>
  );
}
