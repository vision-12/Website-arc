# Phase 4 — CMS core (plan)

**Status:** **Built**, in review (30 Nov 2026). Approved with "Go" on P4-A … P4-H. Outcome, Definition of Done evidence and changes against this plan: §9.
**Inputs:**
- MP §5 (shared content lifecycle), §5.9 (Pages & CMS), §5.10 (Admin dashboard), §11 (admin UX) and §12 (Phase 4 prompt)
- Spec D2–D4, D12, §1.1, §1.3, §1.4, §2.3, §3.1, §3.4, §4.0–4.2, §4.8 (`/api/cron/publish`, `/api/draft`), §5.1 (CMS page route), §5.4 (`/admin/overview`, `/admin/pages`, `/admin/media`, `/admin/trash`)
- ADR-000 (CSP, prerendered shells), ADR-016 (templates; the editor reuses the static renderer's extension list), ADR-017 (public JS budget)
- Provisional decisions Q4, Q10 and Q24, which must be confirmed in this phase

**Depends on:** Phase 3, merged in PR #5.

## 1. Goal

Staff can run the website's pages without a developer:
- an admin **overview** with real tiles, and a sidebar that shows only what the user may use (already built in Phase 2; extended with Trash)
- a **pages** module: tree, editor, autosave, conflict handling, preview, publish / schedule / hide / trash / restore / purge
- a **Tiptap editor** whose extension list is the one the public static renderer already uses, so what an editor can make is exactly what the public site can show
- a **media library**: direct-to-Storage uploads, server-side checks and image processing, alt text required before use, usage tracking, replace in place
- **Trash** for every content type that exists so far
- a **scheduled-publish cron**
- **public CMS pages** at their tree paths, rendered by the active template's page frame, with slug-change redirects and draft-mode preview

`createContentActions` is built generically here. News, events and the other modules (Phases 6–11) reuse it unchanged.

## 2. Decisions needed

| ID | Decision | Recommendation |
|---|---|---|
| **P4-A** | **Approval workflow (Q4).** | **Confirm the provisional default:** off by default (a `features.contentApproval` switch in Settings, which arrives in Phase 13; until then it is a seed value). When on, only holders of `M.approve` can publish; editors "Submit for review". The lifecycle trigger already enforces this (Phase 2). Recorded as ADR-004. |
| **P4-B** | **Own-items-only editing (Q10).** | **Confirm: no restriction.** Anyone with `M.edit` edits any item. The last editor and the version are shown in the status bar, and every save is audited, so changes stay attributable. |
| **P4-C** | **Media documents (Q24).** | **Confirm: PDF only** in the media library. Office documents stay behind `content.allowOfficeDocs` for the resource centre (Phase 11). PDFs are checked by magic bytes and rejected if they contain JavaScript or launch actions. |
| **P4-D** | **Where images are processed.** Spec §4.2 calls for `sharp` on confirm (rotate, strip EXIF/GPS, metadata, LQIP + blurhash). | **Server-side with `sharp` in the confirm action**, after a browser-side resize to a 2,560 px long edge. The function fetches the object from Storage (not through the request body, so the 4.5 MB limit doesn't apply), re-encodes it, and writes it back. Files over 20 MB are refused before upload. *Alternative:* browser-only processing — rejected, because EXIF stripping is a privacy control and can't be trusted to the client. |
| **P4-E** | **New dependencies.** | Admin-only and lazy-loaded where possible: `@tiptap/react` + `@tiptap/extension-{link,image,table,text-align}` (same 3.33.x as today), `sharp`, `file-type`, `blurhash`, `browser-image-compression`, `heic-to` (loaded only when a HEIC file is picked), `@dnd-kit/core` + `@dnd-kit/sortable` (pages tree). None reach public routes, so ADR-017's 20 KB budget is untouched (E2E keeps measuring it). |
| **P4-F** | **Page tree reordering.** | **Keyboard buttons first, drag second:** every row has "Move up / down / in / out" buttons (WCAG 2.5.7 needs a non-drag path), and dnd-kit adds drag on fine pointers. Both call the same `pages.move` action. |
| **P4-G** | **Scheduler.** Spec §4.8 uses Vercel Cron every 5 minutes (Pro plan, Q1). Vercel now recommends **Schedules** for new scheduled work; existing `crons` keep working. | **`/api/cron/publish` guarded by `CRON_SECRET`, declared under `schedules` in `vercel.json`**, every 5 minutes. The handler doesn't care which one calls it, so switching back to `crons` is a one-line change. Plus a safety net: the public loaders treat `scheduled` rows whose `publish_at` has passed as live, so a missed run never delays a page by more than the cache lifetime. |
| **P4-H** | **Dashboard tiles for modules that don't exist yet** (news, events, applications, enquiries, resources). | **Show only tiles whose data exists**: scheduled items in the next 48 h, items in review, pages, media missing alt text, recent activity (with `activity.view`), and the "retention not configured" warning. Each later phase adds its tiles to a small tile registry, so the overview never shows a fake zero. |

## 3. Database (one migration, `20261130000100_cms_core.sql`)

Phase 2 already created `pages`, `media_assets`, `media_usages`, `content_drafts`, `redirects` and the lifecycle trigger. Phase 4 adds only:
- `public.save_page(...)` — **security invoker**, one transaction: applies the working copy to the row with `where id = $1 and version = $2` (zero rows → `CONFLICT`), deletes the working copy, rebuilds `media_usages` for the page. RLS and the lifecycle trigger still decide everything.
- `public.move_page(id, version, parent_id, nav_order)` — invoker; depth ≤ 3 and no cycles (the existing path trigger rewrites the subtree and writes redirects).
- `public.publish_due()` — definer, `search_path = ''`, called only by the cron route through the admin client: scheduled → published where `publish_at <= now()` across all LC tables registered in a `private.lc_tables` list (pages now; later modules append to it). Returns the affected `(table, id, path)` for revalidation.
- `public.trash_items(since)` — invoker view-like function listing trashed rows across LC tables plus media, for `/admin/trash`.
- Index for the overview: `(status, publish_at)` partial on scheduled rows.

**pgTAP first** (`33_cms_core.sql`, shown failing before the migration): `save_page` conflict on a stale version; a content editor cannot apply a working copy to a published page when approval is on; `move_page` refuses depth 4 and cycles; moving a published page writes redirects for the whole subtree; `publish_due` is not executable by `anon`/`authenticated`; a working copy is invisible to other users without `M.edit` and to anon; `media_usages` rejects an image without alt text; trashing used media raises `MEDIA_IN_USE`.

## 4. Application code

```
src/features/content/            generic, reused by Phases 6–11
  lifecycle.ts                   createContentActions(module, table, schema) — spec §4.1
  conflict.ts                    CONFLICT detection + "latest" bulk semantics
  usages.ts                      walk Tiptap JSON → media ids (+ cover/og fields)
  components/
    editor-shell.tsx             status bar (save state, version, last editor), action bar by permission
    rich-text-editor.tsx         Tiptap v3, immediatelyRender:false, shared extension list
    autosave.ts                  10 s debounce, offline banner, retry with backoff
    conflict-dialog.tsx          "Someone else saved this page" → compare, keep theirs / overwrite with mine
    publish-dialog.tsx           now / schedule (school time zone, stored UTC)
src/features/pages/              schema, queries, actions (create/save/publish/…/move), components/tree.tsx
src/features/media/              schema, queries, actions (requestUpload/confirmUpload/update/replace/trash/restore),
                                 validate.ts (magic bytes, SVG sanitise-or-reject, PDF JS check), process.ts (sharp)
                                 components/{library,uploader,picker,details-drawer}.tsx
src/features/trash/              queries + restore/purge (delegates to each module's actions)
src/features/overview/           tile registry + tiles
src/app/admin/{overview,pages,pages/[id],media,trash}/
src/app/(public)/[...path]/page.tsx   CMS page via the template's PageFrame; 404 for reserved segments
src/app/api/cron/publish/route.ts     CRON_SECRET; revalidateTag(tag, 'max') per affected path
src/app/api/draft/{route,disable/route}.ts   HMAC preview token bound to the user → draftMode
src/proxy.ts                          redirect map lookup (cached, tag `redirects`)
```

Rules carried from CLAUDE.md: every action through `defineAction` (Zod → `requirePermission` → write with the user client → audit → `updateTag`); the editor's form `action` is the Server Action itself; submit buttons wait for hydration; no form inside a streaming `<Suspense>`; no `dangerouslySetInnerHTML`; images in the editor are media ids, never base64 or URLs; the public route keeps a dynamic hole.

## 5. Tests

- **pgTAP:** §3 above (red → green).
- **Unit:** extension allow-list parity (editor list === renderer list); usages walker; upload validation fixtures (polyglot, renamed .exe, EXIF-GPS JPEG stripped, PDF with JavaScript, SVG with script); conflict mapper; slug/path rules incl. reserved segments; schedule time-zone conversion (Africa/Kampala ↔ UTC); tile registry by permission.
- **Integration (local stack):** `createContentActions` for pages end to end — create → autosave → save → publish → hide → trash → restore → purge, with audit rows asserted and no PII in them; stale-version save returns `CONFLICT`; `publish_due` publishes and returns paths.
- **E2E + axe** (360 px and 1280 px): create → autosave → publish → visible publicly; schedule → call the cron route → published; conflict dialog with two browser contexts; trash/restore; slug change → old URL 308s to the new one; preview banner + `noindex` in draft mode; media upload with alt-text enforcement; page tree reorder by keyboard only; role-based sidebar (Content Editor sees Pages and Media, not Users).

## 6. Order of work

1. ADR-004 (approval), ADR-005 (working copy & concurrency), pgTAP red, migration, pgTAP green.
2. `createContentActions` + pages actions + integration tests.
3. Media pipeline + library + picker.
4. Editor, autosave, conflict dialog, pages admin screens.
5. Public CMS route, redirects in proxy, draft mode, cron.
6. Overview tiles, Trash.
7. E2E, screenshots, admin guide (`docs/admin-guide/pages.md`, `media-library.md`, `trash.md`), `progress.md`, PR.

## 7. Definition of Done evidence (MP §12)

Reported item by item in §9 when built, with output in `docs/plan/evidence/phase-04/`. **Note:** this session's container has no Docker, so the local Supabase stack (pgTAP, integration, E2E) can't run here. Typecheck, lint, unit tests and build run here; the database, integration and E2E jobs run in CI on the PR (the Phase 2 CI job), and their output is copied into the evidence folder.

## 8. Out of scope

Homepage section editor and Appearance screen (Phase 5) · news/events/other module UIs (6–11) · approval emails ("review requested", "sent back") — the actions enqueue them, but sending is Phase 12e/14 · the Settings screen that toggles `contentApproval` and the retention cron (Phase 13) · per-school Schedules provisioning (Phase 15).

## 9. Outcome (30 Nov 2026)

### Definition of Done (MP §12), item by item

Evidence is in `docs/plan/evidence/phase-04/verification.txt`. This session had no Docker, so the database work was checked first with `scripts/db-local` (PostgreSQL 16 plus a stand-in for Supabase's auth, storage and vault). That covered pgTAP, plpgsql_check, the advisors and type generation. CI's real Supabase stack then ran everything on the pull request.

| Item | Result | Evidence |
|---|---|---|
| Migrations applied cleanly to a fresh DB | ✅ one migration, `20261130000100_cms_core.sql`; migrations and seed apply on a fresh database | `verification.txt`; CI `supabase start` |
| RLS + pgTAP | ✅ `33_cms_core.sql`: 57 assertions, written first and shown failing. Full suite: 21 files, 189 assertions. Five deliberate mutations each turned a test red | `verification.txt` |
| Zod schemas shared client/server | ✅ `PageFields`, `PageSeo`, the media upload schemas and `TiptapDoc` validate in the browser before a request and again in the action. Rich text is also checked against the editor schema (`normalizeDoc`) | unit tests |
| Every action calls `requirePermission` | ✅ all pages, media and trash actions go through `defineAction`. Publishing accepts `.publish` or `.approve`, and the trigger enforces the exact rule. `check:actions` passes | `npm run check:actions` |
| Unit + integration tests | ✅ unit: 42 files, 269 tests, 93% statements. Integration (`content-lifecycle.int.test.ts`) covers the lifecycle as a signed-in editor, conflicts, alt-text refusal, the media ticket and the cron route | `verification.txt`; CI |
| Playwright E2E incl. axe | `e2e/cms.spec.ts`: create → autosave → publish → public; schedule → cron; two-editor conflict; Trash/restore; rename → 308; preview banner + noindex; keyboard reorder; read-only staff; uploads (described photo, refused program); overview; not-found. Sidebar expectations updated for Trash | CI |
| Typecheck, lint, build | ✅ every page route ◐; `/api/cron/publish` is ƒ | `verification.txt` |
| Audit entries | ✅ every mutation writes an entry: `pages.create/update/publish/unpublish/submit_review/send_back/trash/restore/purge/move/duplicate/discard_changes`, `media.upload/update/replace/trash/restore/purge`. Scheduled publishing is logged as `source = 'cron'` (pgTAP) | pgTAP, integration |
| Admin guide | ✅ `pages.md`, `media-library.md`, `trash.md` | `docs/admin-guide/` |
| `progress.md` updated; no TODOs without an issue link | ✅ | |
| Plan decisions | P4-A, P4-B → ADR-004; P4-C → PDF only; working copies and concurrency → ADR-005 | `00-decisions.md` |

### Changes against this plan

- **A Phase 2 bug fixed.** The trigger that moves sub-pages with their parent was declared `after update of path`. That only fires when `path` is in the UPDATE's SET list, and `path` is set by a BEFORE trigger, so sub-pages kept their old addresses whenever a parent was renamed or moved. It now fires on the actual change. pgTAP covers it.
- **One generic RPC instead of `save_page`.** `save_content(table, …)` plus a content registry (`private.content_entities`) serves every later module, as ADR-005 explains. `publish_due` returns JSON rather than a table: plpgsql_check can't verify table results from dynamic SQL, and CI fails on its warnings.
- **Approving changes to live pages (ADR-004).** The spec's `in_review` status would take a live page off the website while it waits, so a live page's changes are stamped for review in the working copy instead (`content_drafts.submitted_at`).
- **Media confirmation is ticket-gated.** A new upload starts "unchecked" whatever the client sends. Only `confirm_media_asset`, called with a server-minted ticket (spec D5), can record the checks. Staff with upload rights therefore can't skip EXIF stripping by calling the database directly.
- **SVG is refused** in the media library, because it can carry script. Logos are uploaded as PNG. Phase 5 can revisit this with a sanitiser if schools need vector logos.
- **No `browser-image-compression`.** Its web worker loads from a CDN, which the CSP blocks. Resizing uses the browser's own `createImageBitmap` and canvas. HEIC uses `heic-to/csp`, a build with no WebAssembly or eval, loaded only when a HEIC file is picked.
- **Preview** is a signed-in route, `/preview/page/[id]`, not Next draft mode. No bypass cookie touches public URLs, and private data never meets public cache paths.
- **Not found.** The CMS route reads its parameters outside `<Suspense>`. The first visit to an unknown address gets the not-found page with `noindex` (status 200, because the App Shell has already streamed). The cached entry Next stores then answers with a real 404.
- **Redirects** are answered by the proxy from a per-instance copy of the table (60 s, stale-while-revalidate, `REDIRECT_CACHE_SECONDS`). A database lookup on every public request would cost visitors on slow connections.
- **Scheduler:** `vercel.json` `schedules` with a path target (GET + `CRON_SECRET`), as planned (P4-G). Vercel's guidance prefers a private function target. Switching once a deployment can verify `experimentalTriggers` for Next.js routes is a one-line follow-up (Phase 14/15).
- **Tiptap's injected styles are off** (`injectCSS: false`, which the nonce CSP would block). ProseMirror's base rules ship in the editor stylesheet.
- **Not built yet:** embeds in rich text (YouTube/Vimeo/Maps), which arrive with video in Phase 9; "review requested" and "sent back" emails (Phase 12e); the Settings switch for `contentApproval` (Phase 13). The send-back note is kept in the audit entry until then.
- **Known consideration for Phase 14:** each distinct unknown address creates one cached not-found entry. The WAF and rate limits (Phase 14) should cap request floods to random URLs.

