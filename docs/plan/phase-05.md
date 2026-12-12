# Phase 5 — Homepage & institutional pages (plan)

**Status:** **Done** (12 Dec 2026). Plan approved 12 Dec 2026 (P5-A … P5-G as recommended; Q17 confirmed). Outcome and changes against this plan: §8.
**Inputs:**
- MP §3.1–3.4 (customisation layers, `site_settings` contract, template engine, homepage section registry), §11 (admin UX) and §12 (Phase 5 prompt, Definition of Done)
- Spec §4.3 (appearance & settings actions), §5.1 (`/`, `/about`, `/legal`), §5.4 (`/admin/appearance`, `/admin/settings`), §6.2–6.4 (theme pipeline, section registry, template preview), §7.2 step 7 (system pages)
- Open question Q17 (Altrastate credit toggle, `00-decisions.md`), which is confirmed in this phase
- Promises made in earlier phases: drag-and-drop for the page tree (P4-J), SVG logos (P4-G), the appearance UI for preview tokens (P3-D), homepage JSON-LD and hero video (Phase 3 §9)

**Depends on:** Phase 4, merged in PR #6. The site is live at https://website-arc.vercel.app on Vercel Hobby.

## 1. Goal

A school administrator, with no technical help, can:
1. choose one of the four templates and see the real homepage in it before saving
2. upload the school's logo and favicon, pick colours (anything unreadable is refused with a suggested shade) and fonts
3. build the homepage: add sections, drag them into order (or use the keyboard), hide or show them, and edit each one in a side panel
4. edit the menu, the footer, social links and how the site looks on Google
5. preview all of it, then **Publish changes** in one step
6. fill in the About pages and the Privacy and Terms pages, which already exist as drafts

Switching templates through the screen changes nothing but the template (the Phase 3 checksum test, now driven through the UI). E2E tests prove each of these.

## 2. What already exists and is reused

| Built in | What | Phase 5 use |
|---|---|---|
| Phase 2 | `site_settings` (one row, `version`), `update_site_settings(section, value, version)` (definer, permission per section, version check), `appearance.*` and `settings.*` permissions | Every save goes through it. No new settings table. |
| Phase 3 | Four templates, `section-settings.ts` (per-type Zod for all 12 section types), the section registry and fallbacks, `/theme.css?v=`, `buildThemeVars`, `lib/colour/{contrast,oklch,suggest}.ts`, signed preview tokens and `/preview/template/[key]` (frameable by the admin only) | The editor validates with the same schemas; the preview iframe uses the existing route; the contrast check uses the existing helpers. |
| Phase 4 | Media library and picker (descriptions required, usage tracking), `content_drafts` working copies with autosave and conflict handling, Pages module, `SaveStateIndicator`, toasts, confirm dialogs | The homepage and theme editors keep a working copy the same way pages do; images come from the picker; About and Legal are ordinary pages. |

## 3. Decisions needed

| # | Question | Recommendation |
|---|---|---|
| **P5-A** | **Do changes go live as you edit, or on "Publish"?** | **On "Publish changes".** Every edit on the Appearance screen autosaves into the editor's own working copy (`content_drafts`, entity `appearance`, the Phase 4 pattern), so nothing is lost and nobody sees half-finished work. The preview shows the working copy. **Publish changes** writes all changed sections in one transaction with one version check; if someone else published meanwhile, the editor gets the usual conflict message and keeps their copy. **Discard changes** throws the copy away. *Alternative:* save each tab straight to the live site — simpler, but a half-built homepage would be public. |
| **P5-B** | **Drag and drop.** | **dnd-kit** (MP §3.4) for the homepage sections, menu items, and the Website pages tree promised in P4-J. Keyboard reordering is built in (Space to pick up, arrows, Space to drop) and the existing Move buttons stay for touch and old tablets. Its JavaScript loads on admin screens only, so the public budget (ADR-017) is untouched. |
| **P5-C** | **SVG logos** (left open in P4-G). | **Accept SVG for the logo and favicon only, and convert it to PNG on the server** with `sharp` (2× the largest size used). The SVG itself is never stored or served, so no script can ride along, and we avoid a sanitiser plus jsdom on the server. PNG/JPG/WebP logos are accepted as they are. The favicon is cut to the sizes browsers ask for. |
| **P5-D** | **Hero video slides.** | **Defer to Phase 9 (Gallery)**, where video storage and the click-to-play facade are built anyway. Image slides (1–5, autoplay pausable, WCAG 2.2.2) are in this phase. Video on a school's data bundle is also a cost the school should opt into. |
| **P5-E** | **Colour contrast.** | **Refuse, as MP §3.2 says.** A colour that fails AA is not saved; the message says why in plain words ("White text on this green is hard to read") and offers the nearest shade that passes, with a **Use this shade** button. |
| **P5-F** | **About and Legal pages.** | **A data migration creates the missing system pages as drafts** (About › School Overview, History, Vision and Mission, Core Values, Leadership; Legal › Privacy Policy, Terms of Use), idempotent, so this live project gets them too. Privacy and Terms are **templates with clearly marked gaps for the school's lawyer**, and Privacy lists the processors and where they store data (Supabase, Ireland; Vercel; Resend), as MP §8 requires. Nothing is published automatically. The footer links to them once published. |
| **P5-G** | **How much of `/admin/settings` lands now?** | **School details, Contact, Locale and Features** (the website needs a real name, phone, email, address and opening hours to be usable), plus **Altrastate credit on/off**. Admissions, Retention & privacy, Redirects and Email stay with the phases that build those features (12, 13, 14). |
| **Q17** | **Who may hide the "Website by Altrastate" credit?** | **Confirm the provisional default:** anyone with `settings.manage` (Super Administrator, School Administrator), on the Features tab. |

## 4. Scope

### 4.1 `/admin/appearance` (tabs, split view with the live preview at 360 / 768 / 1280 px)
- **Template:** four cards with a picture and a one-line description; selecting one updates the preview. A note says what switching keeps (everything) and changes (the look only).
- **Brand:** logo, favicon (picker + upload, SVG converted per P5-C), primary / secondary / accent colours with the live contrast check (P5-E), heading and body fonts from the allow-list (each shown in its own face), corner style, spacing.
- **Homepage:** the section list (drag, keyboard or Move buttons; eye icon to hide; "Add section" listing only types not at their limit); a side panel per section built from its Zod schema: text fields, the media picker for images, the Tiptap editor for rich text, page/link pickers for buttons. Sections whose data is empty (e.g. "Latest news" with no news yet) say so: "Nothing to show yet — this appears once you publish news."
- **Menu:** top-level items (max 10) and one level of children; each item is a page from the tree, a site section (News, Events…) or a web address; drag to reorder; hide without deleting.
- **Footer:** columns of links, the short "about us" text, and whether to show contact details.
- **Social:** links for the allow-listed networks (Facebook, X, Instagram, YouTube, LinkedIn, TikTok, WhatsApp), validated per network.
- **Google:** title pattern, default description (160 chars, live counter), sharing image, and **Show this website on Google** (off until go-live).
- One save-state indicator for the whole screen; **Preview** opens the full page in a new tab; **Publish changes** and **Discard changes** as in P5-A; leaving with unsaved edits warns.

### 4.2 `/admin/settings` (tabs per P5-G)
School details (name, short name, motto, founded, school type, curricula), Contact (phones, emails, address, opening hours, map pin), Locale (time zone, date format), Features (approval workflow, admissions tracking, MFA for all admins, Altrastate credit). Each tab saves on its own button with the version check (these are not previewed), and every save is audited.

### 4.3 Public site
- Homepage renders the published sections; the hero slideshow is pausable and the first image gets `priority`.
- **Homepage JSON-LD** (`School`/`EducationalOrganization`) built from settings with a serialiser that escapes user text (no `dangerouslySetInnerHTML` on raw content).
- Header uses the logo and menu; footer uses the footer config, social links and the published legal pages.
- Favicon and Apple touch icon from the uploaded favicon (`/icon` route, cached by settings version).

### 4.4 Database (one migration, test-first)
- `media_usages` rows for images referenced from settings (logo, favicon, sharing image, hero slides, leadership photo), so an image used on the homepage can't be trashed. Rebuilt by `update_site_settings`.
- `publish_appearance(p_sections jsonb, p_version int)`: applies several sections atomically with one version check and the per-section permission rules; audited once with the list of sections changed.
- The system-page data migration (P5-F).
- pgTAP first: permissions per section, atomic publish and conflict, media usages from settings, system pages created once and never duplicated.

## 5. Steps

1. **Plan approval, decisions recorded** (`00-decisions.md`, ADR-019 for the publish model and SVG conversion).
2. **pgTAP red → migration green** (§4.4).
3. **Settings actions and schemas:** `saveAppearanceDraft`, `publishAppearance`, `discardAppearanceDraft`, `updateSettingsSection` (settings tabs), `uploadLogo` (SVG → PNG); contrast validation on the server; preview-token overrides from the working copy (spec §4.3, > 4 KB via `content_drafts`).
4. **Appearance screen:** shell, tabs, preview iframe, Template and Brand tabs.
5. **Homepage builder:** dnd-kit list and the per-type side panels (12 types; hero without video).
6. **Menu, Footer, Social, Google tabs**; dnd-kit for the Website pages tree.
7. **Settings screen** (§4.2).
8. **Public site:** header/footer/favicon wiring, JSON-LD, hero pause control.
9. **Tests:** unit (contrast, schemas, JSON-LD escaping, SVG conversion), integration (action matrix rows for every new action, publish conflict, audit), E2E (§6), axe + CSP on every screen, screenshots at 360 and 1280 px.
10. **Docs:** admin guide `appearance.md`, `homepage.md`, `menu-and-footer.md`, `school-settings.md`; update `website-templates.md`; runbook; progress; outcome section.

## 6. Definition of Done (MP §12)

- [ ] One migration, applied cleanly to a fresh database and to the live project
- [ ] pgTAP: red first, then green; advisors clean
- [ ] Zod schemas shared by the browser and the actions (section settings, theme, menu, footer, social, SEO, settings tabs)
- [ ] Every new action calls `requirePermission` and has rows in the action matrix
- [ ] Unit and integration tests pass
- [ ] E2E incl. axe and the CSP guard: *change template, colours and logo, see the preview, publish, see the public site change*; *build a homepage by dragging sections and by keyboard*; *an unreadable colour is refused with a suggestion*; *two admins publishing appearance get the conflict message*; *switching template changes nothing else* (checksum through the UI); *About and Privacy drafts exist and can be published*; screenshots at 360 and 1280 px
- [ ] Typecheck, lint, build clean; the public JavaScript budget still holds (ADR-017)
- [ ] Audit entries for every publish and settings save
- [ ] Admin-guide pages written
- [ ] `progress.md` updated; no TODOs without an issue link

## 7. Out of scope (and where it goes)

- Hero **video** slides → Phase 9 (P5-D).
- Admissions, Retention & privacy, Redirects (+ CSV import) and Email settings tabs → Phases 12–14 (P5-G).
- Content of the Academics and Admissions system pages → Phases 7 and 12, which build those sections.
- Custom domain, Resend sender domain, sign-in setup on the hosted project → go-live (Phase 15) and the current setup walkthrough.

## 8. Outcome (12 Dec 2026)

### Definition of Done (MP §12), item by item

Evidence lives in `docs/plan/evidence/phase-05/`.

| Item | Result | Evidence |
|---|---|---|
| One migration, applied to a fresh DB | ✅ `20261212000100_appearance.sql`; `supabase db reset` applies all 18 cleanly. **The live project gets it after your approval** (see the PR) | `verification.txt` |
| pgTAP red first, then green; advisors clean | ✅ 27 files, 233 assertions; `39_appearance.sql` (22) was run red first; db lint and advisors clean | `pgtap-red.txt`, `verification.txt` |
| Zod shared by browser and actions | ✅ section settings, theme with the contrast rule, menu, footer, social, SEO and the settings tabs are checked in the browser and again in the actions | unit and integration tests |
| Every action calls `requirePermission`, matrix rows | ✅ `check:actions`; the new matrix covers all 8 appearance and settings actions (signed out, no permission, invalid input) and fails if an action has no row | `verification.txt` |
| Unit + integration | ✅ unit 295 (92.9 % statements); integration 136, including publish-together, conflict, audit, settings version checks and the credit toggle | `verification.txt` |
| E2E incl. axe and CSP; screenshots 360/1280 | ✅ full suite 150 passed, 0 failed, 46 skipped by design. Phase 5 journeys: template + colours (refused, suggested shade) + SVG logo → preview → publish → public site; homepage built by keyboard; appearance conflict; template switch checksum through the UI; settings and publishing the privacy page; both screens at 360 px | `verification.txt`, `screenshots/` |
| Typecheck, lint, build; JS budget | ✅ new admin routes ◐; the public budget test passes (dnd-kit loads on admin screens only) | `verification.txt` |
| Audit entries | ✅ `settings.published` (sections listed) for every publish; `settings.update` (before/after) for every settings save; the database's `settings.updated` row as before | integration tests |
| Admin-guide pages | ✅ `appearance.md`, `homepage.md`, `menu-and-footer.md`, `school-settings.md`; `website-templates.md` gains the how-to | |
| `progress.md`; no TODOs without an issue link | ✅ | |

### Changes against this plan

- **SVG logos are drawn into PNG in the browser**, not on the server (P5-C, ADR-019). The bucket keeps refusing SVG and the uploaded PNG is still re-encoded by `sharp`; this avoided an SVG bucket type and a server-side SVG renderer.
- **Admin CSP:** admin pages may frame the site itself (the Appearance preview). Signing in ends with a Server Action redirect that Next.js follows without a reload, so the first admin page keeps the sign-in page's CSP: the staff sign-in routes now get the admin-only allowances too (`frame-src 'self'`, and `'wasm-unsafe-eval'` for HEIC, which had the same latent problem since Phase 4).
- **JSON-LD without raw HTML:** React writes a script element's text as-is, so the escaped JSON is ordinary children and `dangerouslySetInnerHTML` stays banned.
- **Only changed sections are published**, so a colleague's later publish of another tab isn't undone.
- **Footer legal links** appear automatically once the privacy or terms page is published, in all four templates.
- **"Head teacher's message"** can't be added until the Staff directory exists (it needs a staff profile); the other module-fed sections can be added now and show once their module exists.
- **Demo data:** the three testimonial portraits gained descriptions, which the new "used in" tracking for settings requires.

### Known issues

- **Cache warnings (pre-existing):** the production server logs "Unexpected cache miss after cache warming phase during prerendering" when content is published while pages re-render. The same warnings occur on `main` as merged after Phase 4; every test passes. To be investigated separately.
- **Preview placement:** the preview sits beside the editor on screens 1,536 px and wider, and below it elsewhere.

