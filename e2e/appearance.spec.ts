import type { Page } from '@playwright/test';
import { adminClient } from '../test/support/supabase';
import { changedTables, snapshotDatabase } from '../test/support/db-snapshot';
import { loginAs } from './auth-helpers';
import { toast, visitor } from './cms-helpers';
import { expect, expectAxeClean, screenshot, test } from './fixtures';

/**
 * Phase 5: the Appearance and Settings screens (plan §6). These change site-wide settings, so they run
 * in their own Playwright project after every other test (playwright.config.ts), one at a time, and
 * put the settings back afterwards.
 */
test.describe.configure({ mode: 'serial' });

let original: { data: unknown } | null = null;
let privacyStatus: string | null = null;

test.beforeAll(async () => {
  const admin = adminClient();
  const { data } = await admin.from('site_settings').select('data').eq('id', 1).single();
  original = data;
  const { data: privacy } = await admin
    .from('pages')
    .select('status')
    .eq('system_key', 'legal_privacy')
    .single();
  privacyStatus = privacy?.status ?? null;
});

test.afterAll(async () => {
  const admin = adminClient();
  if (original)
    await admin
      .from('site_settings')
      .update({ data: original.data as never })
      .eq('id', 1);
  await admin.from('content_drafts').delete().eq('entity_type', 'appearance');
  if (privacyStatus === 'draft') {
    await admin
      .from('pages')
      .update({ status: 'draft', publish_at: null, published_at: null })
      .eq('system_key', 'legal_privacy');
  }
});

/** The preview frame is the public site, checked by its own tests after its entrance settles. */
const PREVIEW = { exclude: ['iframe[title="Preview of the homepage with your changes"]'] };

const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: 'All changes saved' }).first()).toBeVisible({
    timeout: 20_000,
  });

async function openAppearance(page: Page) {
  await loginAs(page, 'school_admin', '/admin/appearance');
  await expect(page.getByRole('heading', { name: 'Website appearance', level: 1 })).toBeVisible();
}

test('change the template, colours and logo, see the preview, publish, and the site changes', async ({
  page,
  browser,
  cspViolations,
}, info) => {
  test.skip(info.project.name !== 'appearance');
  test.setTimeout(150_000);
  await openAppearance(page);

  // Template: the preview shows the candidate before anything is published.
  await page.locator('label').filter({ hasText: 'Heritage & Prestige' }).click();
  await expect(page.getByRole('radio', { name: /Heritage & Prestige/ })).toBeChecked();
  await saved(page);
  const preview = page.frameLocator('iframe[title="Preview of the homepage with your changes"]');
  await expect(preview.getByText(/Preview of Heritage & Prestige/)).toBeVisible({
    timeout: 20_000,
  });

  // Colours: an unreadable colour is refused with a suggested shade (P5-E).
  await page.getByRole('tab', { name: 'Logo & colours' }).click();
  const main = page.getByRole('textbox', { name: 'Main colour', exact: true });
  await main.fill('#ffee88');
  await expect(
    page.getByRole('alert').filter({ hasText: 'hard to read on a white background' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Use this shade' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'hard to read' })).toHaveCount(0);
  await expect(main).not.toHaveValue('#ffee88');

  // Logo: an SVG becomes a PNG on this device before upload (P5-C), and needs a description.
  await page.getByRole('button', { name: 'Choose logo' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose a photo' });
  await picker.getByLabel('Choose files').setInputFiles({
    name: 'crest.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" rx="40" fill="#1f3a5f"/><text x="100" y="120" font-size="64" text-anchor="middle" fill="#fff">S</text></svg>',
    ),
  });
  const describe = page.getByRole('dialog', { name: 'Describe this photo first' });
  await expect(describe).toBeVisible({ timeout: 30_000 });
  await describe
    .getByLabel('Photo description (for blind visitors and Google)')
    .fill('The school crest');
  await describe.getByRole('button', { name: 'Save and insert' }).click();
  await expect(page.getByText('Description: The school crest')).toBeVisible();
  await saved(page);
  await expectAxeClean(page, PREVIEW);
  await screenshot(page, 'appearance-brand-desktop');

  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(toast(page, 'Published to the website')).toBeVisible({ timeout: 20_000 });

  const guest = await visitor(browser);
  await guest.goto('/');
  await expect(guest.locator('[data-template="heritage-prestige"]')).toBeVisible();
  // Beside the school's name the logo is decorative (empty alt), so find it in the header.
  const logo = guest.getByRole('banner').locator('img').first();
  await expect(logo).toBeVisible();
  expect(await logo.getAttribute('src')).not.toMatch(/\.svg/);
  await screenshot(guest, 'public-home-after-publish');
  await guest.close();
  expect(cspViolations).toEqual([]);
});

test('build the homepage: add a section, move it by keyboard, publish', async ({
  page,
  browser,
  cspViolations,
}, info) => {
  test.skip(info.project.name !== 'appearance');
  test.setTimeout(120_000);
  const admin = adminClient();
  // Start from a homepage without quick facts.
  const { data } = await admin.from('site_settings').select('data').eq('id', 1).single();
  const settings = data?.data as { homepage: Array<{ type: string }> };
  settings.homepage = settings.homepage.filter((s) => s.type !== 'quickInfo');
  await admin
    .from('site_settings')
    .update({ data: settings as never })
    .eq('id', 1);

  await openAppearance(page);
  await page.getByRole('tab', { name: 'Homepage' }).click();
  await page.getByLabel('Add a section').selectOption({ label: 'Quick facts' });
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Quick facts' });
  await panel.getByRole('textbox', { name: 'Label' }).fill('Term one begins');
  await panel.getByRole('textbox', { name: 'Value' }).fill('2 February');
  await page.keyboard.press('Escape');
  await saved(page);

  // Keyboard reordering (P5-B): Space to pick up, arrows, Space to drop.
  const handle = page.getByRole('button', { name: 'Move Quick facts', exact: true });
  const rows = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: /^Move .+ up$/ }) });
  const before = await rows.count();
  await handle.focus();
  await page.keyboard.press('Space');
  // The drag library measures positions between steps; give each step a moment, as a person would.
  for (let i = 0; i < before - 1; i++) {
    await page.waitForTimeout(150);
    await page.keyboard.press('ArrowUp');
  }
  await page.waitForTimeout(150);
  await page.keyboard.press('Space');
  await expect(rows.first()).toContainText('Quick facts');
  await saved(page);
  await expectAxeClean(page, PREVIEW);
  await screenshot(page, 'appearance-homepage-desktop');

  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(toast(page, 'Published to the website')).toBeVisible({ timeout: 20_000 });
  const guest = await visitor(browser);
  await guest.goto('/');
  await expect(guest.getByText('Term one begins')).toBeVisible();
  await guest.close();
  expect(cspViolations).toEqual([]);
});

test('two administrators publishing appearance: the second gets the conflict message', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'appearance');
  test.setTimeout(120_000);
  await openAppearance(page);
  const other = await browser.newPage();
  await openAppearance(other);

  await page.getByRole('tab', { name: 'Google' }).click();
  await page
    .getByRole('textbox', { name: 'Description' })
    .fill('First administrator’s description');
  await saved(page);
  await other.getByRole('tab', { name: 'Google' }).click();
  await other
    .getByRole('textbox', { name: 'Description' })
    .fill('Second administrator’s description');
  await saved(other);

  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(toast(page, 'Published to the website')).toBeVisible({ timeout: 20_000 });
  await other.getByRole('button', { name: 'Publish changes' }).click();
  await expect(other.getByRole('alertdialog')).toContainText(
    'Someone else edited this — reload to see their changes.',
  );
  const { data } = await adminClient().from('site_settings').select('data').eq('id', 1).single();
  expect((data?.data as { seo: { defaultDescription: string } }).seo.defaultDescription).toBe(
    'First administrator’s description',
  );
  await other.close();
});

test('switching template through the screen changes nothing but the settings', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'appearance');
  test.setTimeout(120_000);
  await openAppearance(page);
  const before = await snapshotDatabase();
  await page.locator('label').filter({ hasText: 'Contemporary Community' }).click();
  await saved(page);
  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(toast(page, 'Published to the website')).toBeVisible({ timeout: 20_000 });
  const changed = changedTables(before, await snapshotDatabase());
  expect(
    changed.filter((t) => !['public.activity_logs', 'public.site_settings'].includes(t)),
  ).toEqual([]);
});

test('settings and the built-in pages: school name, then the privacy policy goes live', async ({
  page,
  browser,
  cspViolations,
}, info) => {
  test.skip(info.project.name !== 'appearance');
  test.setTimeout(120_000);
  await loginAs(page, 'school_admin', '/admin/settings');
  await page.getByRole('textbox', { name: 'School name' }).fill('Demo School of the Test');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(toast(page, 'Saved')).toBeVisible({ timeout: 20_000 });
  await expectAxeClean(page, PREVIEW);
  await screenshot(page, 'settings-desktop');

  // The privacy policy exists as a draft built-in page (P5-F); publishing it adds the footer link.
  await page.goto('/admin/pages');
  await page.getByRole('link', { name: 'Privacy policy' }).click();
  await page.getByRole('button', { name: 'Publish to website' }).click();
  await expect(toast(page, 'Published to the website')).toBeVisible({ timeout: 20_000 });

  const guest = await visitor(browser);
  await guest.goto('/');
  await expect(guest).toHaveTitle(/Demo School of the Test/);
  await guest.getByRole('contentinfo').getByRole('link', { name: 'Privacy policy' }).click();
  await expect(guest.getByRole('heading', { name: 'Privacy policy', level: 1 })).toBeVisible();
  await screenshot(guest, 'public-privacy-policy');
  await guest.close();
  expect(cspViolations).toEqual([]);
});

test('the screens at phone width', async ({ page }, info) => {
  test.skip(info.project.name !== 'appearance-mobile');
  await openAppearance(page);
  await expectAxeClean(page, PREVIEW);
  await screenshot(page, 'appearance-360');
  await page.goto('/admin/settings');
  await page.getByRole('heading', { name: 'Settings', level: 1 }).waitFor();
  await expectAxeClean(page, PREVIEW);
  await screenshot(page, 'settings-360');
});
