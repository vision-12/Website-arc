# ADR-019 — Appearance: working copy, one publish, logos without SVG

- **Status:** **Accepted** (12 Dec 2026). Phase 5 plan approved with P5-A and P5-C as recommended.
- **Context:** MP §3.2–3.4 (site settings, templates, homepage builder), §11 (admin UX), spec §4.3 (appearance actions) and §6.4 (preview), ADR-005 (working copies), ADR-018 (media uploads).

## Decision

### Changes are previewed privately and published together

- Every edit on the Appearance screen autosaves into the editor's **own working copy** (`content_drafts`, entity type `appearance`, one row per person, the ADR-005 pattern). Nothing reaches visitors while someone builds a homepage.
- The working copy holds only the changed sections (`identity` logo/favicon, `theme`, `navigation`, `homepage`, `footer`, `social`, `seo`) and the settings `version` it started from.
- The preview iframe shows the saved settings with the working copy merged in. The signed preview link (ADR-016) says "use my working copy"; the route reads it as the signed-in user, so there is no 4 KB limit and nothing sensitive is in the URL.
- **Publish changes** calls `publish_appearance(sections, version)`: one transaction, one version check, the per-section permission rules of `update_site_settings`, one audit entry listing the sections changed, then `updateTag('site-settings')`. If another person published in between, the editor gets the usual conflict message and keeps their copy (ADR-005).
- **Discard changes** deletes the copy. School details, contact, locale and features (the Settings screen) are not previewed and save directly, tab by tab, with the same version check.
- Images used by settings (logo, favicon, sharing image, hero slides, introduction and testimonial photos) are recorded in `media_usages` under `site_settings`, so they can't be trashed while in use and need a description.

### Logos may be drawn as SVG, but SVG is never stored

- The logo and favicon pickers accept SVG. The browser draws it into a canvas (an `<img>` never runs an SVG's scripts) and uploads a PNG at twice the largest size used; the normal checked-upload step (ADR-018) then re-encodes it with `sharp`.
- The media bucket keeps refusing `image/svg+xml`, and no SVG sanitiser or jsdom is needed on the server.

## Consequences

- One more `content_drafts` entity type; its rows are guarded by `appearance.manage` rather than an `.edit` permission.
- A school that wants a crisp vector logo gets a high-resolution PNG instead; at the sizes used (header ≤ 96 px tall, favicon ≤ 512 px) the difference is not visible.
- Two administrators can prepare different appearance changes at the same time; the second to publish must reload and re-apply, as with pages.
