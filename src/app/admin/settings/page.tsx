import { requireSection } from '@/features/admin-shell/components/section-placeholder';
import { readLiveSettings } from '@/features/appearance/working-copy';
import { SettingsEditor } from '@/features/cms/settings/components/settings-editor';
import { can, requireUser } from '@/lib/auth/access';
import { createClient } from '@/lib/supabase/server';

export const metadata = { title: 'Settings' };

/** School settings (spec §5.4 `/admin/settings`, P5-G). */
export default async function SettingsPage() {
  await requireSection('settings');
  const access = await requireUser();
  const live = await readLiveSettings(await createClient());
  if (!live) {
    return (
      <p className="rounded-lg border p-6">
        The settings could not be read. Reload the page; if this keeps happening, contact Altrastate
        support.
      </p>
    );
  }
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Settings</h1>
      <SettingsEditor
        key={live.version}
        version={live.version}
        settings={live.settings}
        canManage={can(access, 'settings.manage')}
        canEditDetails={can(access, 'appearance.manage')}
      />
    </>
  );
}
