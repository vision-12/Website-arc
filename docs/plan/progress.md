# Progress

| Phase | Status | Notes |
|---|---|---|
| 0 — Technical spec | **Approved 23 Nov 2026**; open questions on provisional defaults (`00-decisions.md`) | |
| 1 — Foundation & design system | **Done**, merged (PR #1) | P1-A resolved better than planned: nonce CSP **and** prerendered shells (ADR-000). Evidence in `evidence/phase-01/` |
| 2 — Database, auth, RBAC & security | **Done**, merged (PR #4) | Plan approved (P2-A … P2-E). 15 migrations; pgTAP 132 assertions (red → green, mutation-checked); invite-only sign-in with TOTP MFA; audited privileged-auth jobs. DoD and plan changes: `phase-02.md` §10. Evidence in `evidence/phase-02/` |
| 3 — Public shell & template engine | **Done**, merged (PR #5) | Plan approved (P3-A … P3-G); design checkpoint approved (Q8). Four templates, preview links, demo gallery; switching proven to change only `theme.template` (checksum test). Q27 decided: JavaScript budget = framework + 20 KB of ours (ADR-017). ADR-016. Evidence in `evidence/phase-03/`; outcome in `phase-03.md` §11 |
| 4 — CMS core | **Done**, merged (PR #6) | Plan approved (P4-A … P4-L); Q4, Q10, Q24 confirmed. Pages, Tiptap editor, media library (required descriptions, checked uploads), per-person autosave, optimistic concurrency, preview, scheduling job, Trash, dashboard. One migration; pgTAP 201; unit 282; integration 107. ADR-005, ADR-018. Evidence in `evidence/phase-04/`; outcome in `phase-04.md` §13 |
| 5 — Homepage & institutional pages | **Done**, in review | Plan approved 12 Dec 2026 (P5-A … P5-G); Q17 confirmed. Appearance screen (template, brand with contrast refusal, homepage builder, menu, footer, social, Google; publish together, ADR-019), Settings screen, About and Legal system pages, JSON-LD, drag-and-drop. One migration; pgTAP 233; unit 295; integration 136; E2E 150. Evidence in `evidence/phase-05/`; outcome in `phase-05.md` §8 |
