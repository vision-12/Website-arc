import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { adminClient, createStaffUser } from '../test/support/supabase';
import { loginAs, signIn } from './auth-helpers';
import { expect, expectAxeClean, screenshot, test } from './fixtures';

/**
 * Phase 4 critical flows (spec §8.5): create → autosave → publish → public; schedule → cron;
 * conflict between two editors; trash/restore; slug change → 308; preview banner + noindex;
 * photo descriptions enforced; page tree reorder by keyboard. Heavy flows run once, at desktop
 * width; the editor and a published page are also checked at 360 px.
 */

const token = () => randomUUID().slice(0, 8);

async function seedPage(
  title: string,
  options: { published?: boolean; parentId?: string; navOrder?: number } = {},
) {
  const slug = `e2e-${token()}`;
  const { data, error } = await adminClient()
    .from('pages')
    .insert({
      title,
      slug,
      ...(options.parentId ? { parent_id: options.parentId } : {}),
      ...(options.navOrder !== undefined ? { nav_order: options.navOrder } : {}),
      body: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: `Text of ${title}` }] }],
      },
      body_text: `Text of ${title}`,
      ...(options.published
        ? { status: 'published' as const, publish_at: new Date().toISOString() }
        : {}),
    })
    .select('id, path')
    .single();
  if (error) throw error;
  return data;
}

test.describe('pages: create, autosave, publish (content editor)', () => {
  test('a new page goes from draft to the website', async ({ page, cspViolations }, info) => {
    test.skip(info.project.name !== 'desktop', 'full flow once, at desktop width');
    await loginAs(page, 'content_editor', '/admin/pages');
    const title = `Uniform guide ${token()}`;

    await page.getByRole('button', { name: 'New page' }).click();
    await page.getByLabel('Title').fill(title);
    await page.getByRole('button', { name: 'Create page' }).click();
    await page.waitForURL(/\/admin\/pages\/[0-9a-f-]{36}$/);

    const body = page.getByRole('textbox', { name: 'Page text' });
    await body.click();
    await page.keyboard.type('Pupils wear the school blazer from Monday to Thursday.');
    // Autosave writes the working copy (never the live page) within ten seconds.
    await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({
      timeout: 20_000,
    });
    await expectAxeClean(page);

    await page.getByRole('button', { name: 'Publish to website' }).click();
    await page.getByRole('button', { name: 'Publish now' }).click();
    await expect(page.getByText('Published to the website')).toBeVisible();

    const slug = await page.getByLabel('Web address').inputValue();
    const response = await page.goto(`/${slug}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByText('Pupils wear the school blazer')).toBeVisible();
    await expectAxeClean(page);
    expect(cspViolations).toEqual([]);
  });

  test('the editor and a published page work at 360 px', async ({ page, cspViolations }, info) => {
    test.skip(info.project.name !== 'mobile-360', '360 px check');
    const seeded = await seedPage(`Term dates ${token()}`, { published: true });
    await loginAs(page, 'content_editor', `/admin/pages/${seeded.id}`);
    await page.getByRole('textbox', { name: 'Page text' }).waitFor();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expectAxeClean(page);
    await screenshot(page, 'page-editor-360');
    await page.goto(seeded.path);
    await expectAxeClean(page);
    await screenshot(page, 'cms-page-360');
    expect(cspViolations).toEqual([]);
  });
});

const desktopOnly = (name: string) => test.skip(name !== 'desktop', 'once, at desktop width');

test.describe('pages: lifecycle', () => {
  test('a scheduled page goes live when the publishing job runs', async ({
    page,
    request,
  }, info) => {
    desktopOnly(info.project.name);
    const title = `Open day ${token()}`;
    const seeded = await seedPage(title);
    await loginAs(page, 'content_editor', `/admin/pages/${seeded.id}`);
    await page.getByRole('textbox', { name: 'Page text' }).waitFor();
    await page.getByRole('button', { name: 'Publish to website' }).click();
    await page.getByLabel('At a date and time').check();
    await page.getByRole('button', { name: 'Schedule' }).click();
    await expect(page.getByText('Scheduled', { exact: true }).first()).toBeVisible();

    // Bring the time forward instead of waiting a day, then run the job as Vercel would.
    await adminClient()
      .from('pages')
      .update({ publish_at: new Date(Date.now() - 60_000).toISOString() })
      .eq('id', seeded.id);
    const job = await request.get('/api/cron/publish', {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    expect(job.status()).toBe(200);
    await expect
      .poll(async () => {
        const res = await request.get(seeded.path);
        return res.status() === 200 && (await res.text()).includes(title);
      })
      .toBe(true);
  });

  test('two editors saving the same page get the conflict dialog', async ({ browser }, info) => {
    desktopOnly(info.project.name);
    const seeded = await seedPage(`Fees ${token()}`);
    const a = await browser.newPage();
    const b = await browser.newPage();
    await loginAs(a, 'content_editor', `/admin/pages/${seeded.id}`);
    await loginAs(b, 'content_editor', `/admin/pages/${seeded.id}`);
    await a.getByRole('textbox', { name: 'Page text' }).waitFor();
    await b.getByRole('textbox', { name: 'Page text' }).waitFor();

    await a.getByLabel('Title', { exact: true }).fill('Fees for 2027');
    await a.getByRole('button', { name: 'Save draft' }).click();
    await expect(a.getByText('Draft saved')).toBeVisible();

    await b.getByLabel('Title', { exact: true }).fill('School fees');
    await b.getByRole('button', { name: 'Save draft' }).click();
    const dialog = b.getByRole('dialog', { name: 'Someone else changed this page' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Title');
    await dialog.getByRole('button', { name: 'Keep mine' }).click();
    await expect(b.getByText('Draft saved')).toBeVisible();
    const { data } = await adminClient().from('pages').select('title').eq('id', seeded.id).single();
    expect(data?.title).toBe('School fees');
    await a.close();
    await b.close();
  });

  test('trash and restore', async ({ page }, info) => {
    desktopOnly(info.project.name);
    const title = `Old notice ${token()}`;
    const seeded = await seedPage(title);
    await loginAs(page, 'content_editor', `/admin/pages/${seeded.id}`);
    await page.getByRole('textbox', { name: 'Page text' }).waitFor();
    await page.getByRole('button', { name: 'Move to Trash' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Move to Trash' }).click();
    await page.waitForURL('**/admin/pages');

    await page.goto('/admin/trash');
    const row = page.getByRole('listitem').filter({ hasText: title });
    await expect(row).toBeVisible();
    await expectAxeClean(page);
    await row.getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByText('Restored')).toBeVisible();
    await page.goto('/admin/pages');
    await expect(page.getByRole('link', { name: title })).toBeVisible();
  });

  test('renaming a live page sends its old address to the new one (308)', async ({
    page,
    request,
  }, info) => {
    desktopOnly(info.project.name);
    const seeded = await seedPage(`Sports ${token()}`, { published: true });
    await loginAs(page, 'content_editor', `/admin/pages/${seeded.id}`);
    await page.getByRole('textbox', { name: 'Page text' }).waitFor();
    const newSlug = `athletics-${token()}`;
    await page.getByLabel('Web address').fill(newSlug);
    await page.getByRole('button', { name: 'Publish changes' }).click();
    await expect(page.getByText('Changes published')).toBeVisible();

    // The proxy refreshes its redirect table every REDIRECT_CACHE_SECONDS (1 s in CI).
    await expect
      .poll(async () => {
        const res = await request.get(seeded.path, { maxRedirects: 0 });
        return `${res.status()} ${res.headers()['location'] ?? ''}`;
      })
      .toMatch(new RegExp(`^308 .*/${newSlug}$`));
  });

  test('preview shows unpublished changes with a banner and is never indexed', async ({
    page,
    context,
  }, info) => {
    desktopOnly(info.project.name);
    const seeded = await seedPage(`Clubs ${token()}`, { published: true });
    await loginAs(page, 'content_editor', `/admin/pages/${seeded.id}`);
    const body = page.getByRole('textbox', { name: 'Page text' });
    await body.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Chess club meets on Fridays.');
    const [preview] = await Promise.all([
      context.waitForEvent('page'),
      page.getByRole('button', { name: 'Preview' }).click(),
    ]);
    await preview.waitForLoadState();
    await expect(preview.getByText('Preview with unpublished changes')).toBeVisible();
    await expect(preview.getByText('Chess club meets on Fridays.')).toBeVisible();
    await expect(preview.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    // Visitors still see the published version.
    await page.goto(seeded.path);
    await expect(page.getByText('Chess club meets on Fridays.')).toHaveCount(0);
  });

  test('pages can be reordered with the keyboard', async ({ page }, info) => {
    desktopOnly(info.project.name);
    const first = await seedPage(`Alpha ${token()}`, { navOrder: 900 });
    const betaTitle = `Beta ${token()}`;
    const second = await seedPage(betaTitle, { navOrder: 901 });
    await loginAs(page, 'content_editor', '/admin/pages');
    await page.getByRole('button', { name: `Actions for ${betaTitle}` }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Move up' }).press('Enter');
    await expect(page.getByText('Order changed')).toBeVisible();
    const { data } = await adminClient()
      .from('pages')
      .select('id, nav_order')
      .in('id', [first.id, second.id]);
    const order = Object.fromEntries((data ?? []).map((r) => [r.id, r.nav_order]));
    expect(order[second.id]).toBeLessThan(order[first.id] ?? 0);
  });

  test('read-only staff can open a page but not change it', async ({ page }, info) => {
    desktopOnly(info.project.name);
    const seeded = await seedPage(`Policies ${token()}`);
    await loginAs(page, 'read_only_staff', `/admin/pages/${seeded.id}`);
    await expect(page.getByText('You can review this page but not change its text.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Publish to website' })).toHaveCount(0);
  });
});

test.describe('media library', () => {
  test('uploads are checked, and photos need a description', async ({
    page,
    cspViolations,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'once, at desktop width');
    await loginAs(page, 'content_editor', '/admin/media');
    const name = `playground-${token()}.png`;
    const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#2a7' } })
      .png()
      .toBuffer();
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name, mimeType: 'image/png', buffer: png });
    await expect(page.getByText('Uploaded')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('add a description before using it on a page')).toBeVisible();

    const card = page.getByRole('button', { name: new RegExp(`^${name}`) });
    await expect(card).toContainText('Needs a description');
    await card.click();
    await page
      .getByLabel('Description for people who can’t see the photo')
      .fill('Children on the new climbing frame');
    await page.getByRole('button', { name: 'Save description' }).click();
    await expect(page.getByText('Saved')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card).not.toContainText('Needs a description');
    await expectAxeClean(page);
    await screenshot(page, `media-library-${info.project.name}`);
    expect(cspViolations).toEqual([]);
  });

  test('a renamed program is refused', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'once, at desktop width');
    await loginAs(page, 'content_editor', '/admin/media');
    const exe = Buffer.alloc(512);
    exe.write('MZ', 0, 'latin1');
    exe.write('PE\0\0', 128, 'latin1');
    exe[60] = 128;
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: 'holiday.jpg', mimeType: 'image/jpeg', buffer: exe });
    await expect(
      page.getByText('Not uploaded').or(page.getByText(/isn’t a photo|doesn’t match/)),
    ).toBeVisible({
      timeout: 30_000,
    });
  });
});

test.describe('overview', () => {
  test('editors see what needs attention', async ({ page, cspViolations }, info) => {
    test.skip(info.project.name !== 'desktop', 'once, at desktop width');
    const user = await createStaffUser('school_admin');
    await signIn(page, user);
    await page.waitForURL('**/admin/overview');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pages on the website' })).toBeVisible();
    await expectAxeClean(page);
    await screenshot(page, 'admin-overview-phase4-desktop');
    expect(cspViolations).toEqual([]);
  });
});

test('an address with no page is not found', async ({ page }) => {
  await page.goto(`/no-such-page-${token()}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
});
