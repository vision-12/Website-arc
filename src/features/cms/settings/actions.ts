'use server';
import 'server-only';
import { updateTag } from 'next/cache';
import { defineAction } from '@/lib/actions/define';
import { ActionFailure } from '@/lib/actions/errors';
import { logActivity } from '@/lib/audit/log';
import { CacheTags } from '@/lib/cache/tags';
import { asJson } from '@/lib/supabase/json';
import { createClient, type TypedClient } from '@/lib/supabase/server';
import { readLiveSettings } from '@/features/appearance/working-copy';
import {
  UpdateContactInput,
  UpdateFeaturesInput,
  UpdateLocaleInput,
  UpdateSchoolDetailsInput,
} from './settings-forms';

/**
 * Settings screen actions (spec §4.3, P5-G). These are not previewed: each tab saves straight to the
 * website through update_site_settings, which re-checks the permission and the version.
 */

async function save(
  supabase: TypedClient,
  section: string,
  value: object,
  version: number,
): Promise<number> {
  const { data, error } = await supabase.rpc('update_site_settings', {
    p_section: section,
    p_value: asJson(value),
    p_version: version,
  });
  if (error) throw error;
  return data;
}

async function live(supabase: TypedClient, version: number) {
  const current = await readLiveSettings(supabase);
  if (!current) throw new ActionFailure('NOT_FOUND');
  if (current.version !== version) throw new ActionFailure('CONFLICT');
  return current.settings;
}

function done(label: string) {
  updateTag(CacheTags.siteSettings);
  return label;
}

/** School details: name, short name, motto and so on. The logo stays (it is set on Appearance). */
export const updateSchoolDetails = defineAction({
  input: UpdateSchoolDetailsInput,
  // The database files `identity` under appearance (update_site_settings).
  permission: 'appearance.manage',
  handler: async ({ version, value }) => {
    const supabase = await createClient();
    const settings = await live(supabase, version);
    const identity = { ...settings.identity, ...value };
    const next = await save(supabase, 'identity', identity, version);
    await logActivity(supabase, {
      action: 'settings.update',
      entityType: 'site_settings',
      summary: done('Changed the school details'),
      before: settings.identity,
      after: identity,
    });
    return { version: next };
  },
});

export const updateContact = defineAction({
  input: UpdateContactInput,
  permission: 'settings.manage',
  handler: async ({ version, value }) => {
    const supabase = await createClient();
    const settings = await live(supabase, version);
    const next = await save(supabase, 'contact', value, version);
    await logActivity(supabase, {
      action: 'settings.update',
      entityType: 'site_settings',
      summary: done('Changed the contact details'),
      before: settings.contact,
      after: value,
    });
    return { version: next };
  },
});

export const updateLocale = defineAction({
  input: UpdateLocaleInput,
  permission: 'settings.manage',
  handler: async ({ version, value }) => {
    const supabase = await createClient();
    const settings = await live(supabase, version);
    const next = await save(supabase, 'locale', value, version);
    await logActivity(supabase, {
      action: 'settings.update',
      entityType: 'site_settings',
      summary: done('Changed the time zone and date format'),
      before: settings.locale,
      after: value,
    });
    return { version: next };
  },
});

/** Features, including the "Website by Altrastate" credit (Q17: settings.manage). */
export const updateFeatures = defineAction({
  input: UpdateFeaturesInput,
  permission: 'settings.manage',
  handler: async ({ version, value: { showAltrastateCredit, ...features } }) => {
    const supabase = await createClient();
    const settings = await live(supabase, version);
    let next = await save(supabase, 'features', features, version);
    if (settings.attribution.showAltrastateCredit !== showAltrastateCredit) {
      next = await save(supabase, 'attribution', { showAltrastateCredit }, next);
    }
    await logActivity(supabase, {
      action: 'settings.update',
      entityType: 'site_settings',
      summary: done('Changed the website features'),
      before: {
        ...settings.features,
        showAltrastateCredit: settings.attribution.showAltrastateCredit,
      },
      after: { ...features, showAltrastateCredit },
    });
    return { version: next };
  },
});
