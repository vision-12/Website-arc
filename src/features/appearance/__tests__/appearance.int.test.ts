import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SiteSettings } from '@/features/cms/settings/schema';
import { adminClient, createStaffUser, signedInClient } from '../../../../test/support/supabase';
import { actAs, expiredTags, signInAs } from '../../../../test/support/actions';

vi.mock('@/lib/supabase/server', async (orig) =>
  (await import('../../../../test/support/actions')).serverMock(orig),
);
vi.mock('next/cache', async () => (await import('../../../../test/support/actions')).cacheMock());

const appearance = await import('../actions');
const settingsActions = await import('@/features/cms/settings/actions');

type Action = (raw: unknown) => Promise<{
  ok: boolean;
  error?: { code: string; fieldErrors?: Record<string, string[]> };
  data?: unknown;
}>;

/**
 * Phase 5 actions (spec §8.4, ADR-019): every action refuses a signed-out caller, staff without the
 * permission and invalid input; publishing is all-or-nothing with one version check and an audit
 * entry; the settings tabs keep the version check too.
 */
/** The error of a failed action, or undefined. */
const err = (r: { ok: boolean }) => (r as Awaited<ReturnType<Action>>).error;

const admin = adminClient();
let original: unknown;
let version = 0;

async function live() {
  const { data, error } = await admin
    .from('site_settings')
    .select('data, version')
    .eq('id', 1)
    .single();
  if (error) throw error;
  return data as unknown as { data: SiteSettings; version: number };
}

beforeAll(async () => {
  const now = await live();
  original = now.data;
  version = now.version;
});

afterAll(async () => {
  await admin
    .from('site_settings')
    .update({ data: original as never })
    .eq('id', 1);
  await admin.from('content_drafts').delete().eq('entity_type', 'appearance');
});

const MATRIX: Record<string, { action: Action; valid: () => unknown; invalid: unknown }> = {
  autosaveAppearance: {
    action: appearance.autosaveAppearance,
    valid: () => ({ baseVersion: version, data: {} }),
    invalid: { baseVersion: 0, data: {} },
  },
  publishAppearance: {
    action: appearance.publishAppearance,
    valid: () => ({
      version,
      sections: {
        seo: {
          defaultTitleTemplate: '%s',
          defaultDescription: '',
          ogImageMediaId: null,
          indexable: false,
        },
      },
    }),
    invalid: { version, sections: {} },
  },
  discardAppearance: {
    action: appearance.discardAppearance,
    valid: () => ({}),
    invalid: { extra: true },
  },
  createPreviewToken: {
    action: appearance.createPreviewToken,
    valid: () => ({ template: 'modern-academic', draft: true }),
    invalid: { template: 'not-a-template' },
  },
  updateSchoolDetails: {
    action: settingsActions.updateSchoolDetails,
    valid: () => ({
      version,
      value: {
        name: 'Matrix School',
        shortName: 'Matrix',
        schoolType: 'secondary',
        curricula: ['UNEB'],
      },
    }),
    invalid: { version, value: { name: 'X' } },
  },
  updateContact: {
    action: settingsActions.updateContact,
    valid: () => ({
      version,
      value: {
        phones: [],
        emails: [],
        address: '',
        hours: [],
        geo: null,
        mapZoom: 15,
        enquirySubjects: ['General enquiry'],
        phoneRequired: false,
      },
    }),
    invalid: { version, value: { phones: [{ label: 'Office', number: '0700' }] } },
  },
  updateLocale: {
    action: settingsActions.updateLocale,
    valid: () => ({ version, value: { timezone: 'Africa/Kampala', dateFormat: 'd MMM yyyy' } }),
    invalid: { version, value: { timezone: 'Mars/Olympus', dateFormat: 'd MMM yyyy' } },
  },
  updateFeatures: {
    action: settingsActions.updateFeatures,
    valid: () => ({
      version,
      value: {
        admissionsTracking: false,
        contentApproval: false,
        mfaRequiredForAdmins: false,
        showAltrastateCredit: true,
      },
    }),
    invalid: { version, value: { contentApproval: 'yes' } },
  },
};

describe('action matrix (spec §8.4)', () => {
  it('lists every exported appearance and settings action', () => {
    expect(Object.keys(MATRIX).sort()).toEqual(
      [...Object.keys(appearance), ...Object.keys(settingsActions)].sort(),
    );
  });

  it.each(Object.entries(MATRIX))(
    '%s refuses a signed-out caller',
    async (_name, { action, valid }) => {
      actAs(null);
      expect((await action(valid())).error?.code).toBe('UNAUTHENTICATED');
    },
  );

  it.each(Object.entries(MATRIX))(
    '%s refuses staff without the permission',
    async (_name, { action, valid }) => {
      actAs(await signedInClient(await createStaffUser('read_only_staff')));
      expect((await action(valid())).error?.code).toBe('FORBIDDEN');
    },
  );

  it.each(Object.entries(MATRIX))(
    '%s refuses invalid input before anything else',
    async (_name, { action, invalid }) => {
      actAs(null);
      expect((await action(invalid)).error?.code).toBe('VALIDATION');
    },
  );
});

describe('publishing appearance (ADR-019)', () => {
  it('keeps edits in a private working copy, then publishes them together', async () => {
    const { user } = await signInAs('school_admin');
    const start = await live();
    const theme = { ...start.data.theme, template: 'heritage-prestige' };

    const saved = await appearance.autosaveAppearance({
      baseVersion: start.version,
      data: { theme },
      force: true,
    });
    expect(saved.ok).toBe(true);
    expect((await live()).data.theme.template).toBe(start.data.theme.template); // nothing public yet

    const r = await appearance.publishAppearance({ version: start.version, sections: { theme } });
    expect(r).toMatchObject({ ok: true, data: { version: start.version + 1 } });
    expect((await live()).data.theme.template).toBe('heritage-prestige');
    expect(expiredTags).toContain('site-settings');

    const { count } = await admin
      .from('content_drafts')
      .select('*', { count: 'exact', head: true })
      .eq('entity_type', 'appearance')
      .eq('updated_by', user.id);
    expect(count).toBe(0);
    const { data: log } = await admin
      .from('activity_logs')
      .select('metadata')
      .eq('action', 'settings.published')
      .eq('actor_id', user.id)
      .single();
    expect((log?.metadata as { sections: string[] }).sections).toEqual(['theme']);
  });

  it('refuses a stale version (CONFLICT) and an unreadable colour (VALIDATION on the field)', async () => {
    await signInAs('school_admin');
    const now = await live();
    const stale = await appearance.publishAppearance({
      version: now.version - 1,
      sections: { theme: now.data.theme },
    });
    expect(err(stale)?.code).toBe('CONFLICT');
    const pale = await appearance.publishAppearance({
      version: now.version,
      sections: { theme: { ...now.data.theme, primary: '#ffee88' } },
    });
    expect(err(pale)?.code).toBe('VALIDATION');
    expect(Object.keys(err(pale)?.fieldErrors ?? {})).toContain('sections.theme.primary');
  });
});

describe('settings tabs (P5-G)', () => {
  it('saves contact details with the version check, and audits the change', async () => {
    const { user } = await signInAs('school_admin');
    const now = await live();
    const contact = { ...now.data.contact, address: 'Plot 1, Integration Road' };
    expect((await settingsActions.updateContact({ version: now.version, value: contact })).ok).toBe(
      true,
    );
    expect((await live()).data.contact.address).toBe('Plot 1, Integration Road');
    expect(
      err(await settingsActions.updateContact({ version: now.version, value: contact }))?.code,
    ).toBe('CONFLICT');
    const { count } = await admin
      .from('activity_logs')
      .select('*', { count: 'exact', head: true })
      .eq('action', 'settings.update')
      .eq('actor_id', user.id);
    expect(count).toBe(1);
  });

  it('turns the Altrastate credit off (Q17: settings.manage)', async () => {
    await signInAs('school_admin');
    const now = await live();
    const r = await settingsActions.updateFeatures({
      version: now.version,
      value: { ...now.data.features, showAltrastateCredit: false },
    });
    expect(r.ok).toBe(true);
    expect((await live()).data.attribution.showAltrastateCredit).toBe(false);
  });
});
