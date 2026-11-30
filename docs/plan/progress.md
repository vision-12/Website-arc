# Progress

| Phase | Status | Notes |
|---|---|---|
| 0 — Technical spec | **Approved 23 Nov 2026**; open questions on provisional defaults (`00-decisions.md`) | |
| 1 — Foundation & design system | **Done**, merged (PR #1) | P1-A resolved better than planned: nonce CSP **and** prerendered shells (ADR-000). Evidence in `evidence/phase-01/` |
| 2 — Database, auth, RBAC & security | **Done**, merged (PR #4) | Plan approved (P2-A … P2-E). 15 migrations; pgTAP 132 assertions (red → green, mutation-checked); invite-only sign-in with TOTP MFA; audited privileged-auth jobs. DoD and plan changes: `phase-02.md` §10. Evidence in `evidence/phase-02/` |
| 3 — Public shell & template engine | **Done**, merged (PR #5) | Plan approved (P3-A … P3-G); design checkpoint approved (Q8). Four templates, preview links, demo gallery; switching proven to change only `theme.template` (checksum test). Q27 decided: JavaScript budget = framework + 20 KB of ours (ADR-017). ADR-016. Evidence in `evidence/phase-03/`; outcome in `phase-03.md` §11 |
| 4 — CMS core | **Built**, in review | Plan approved (P4-A … P4-H). Pages (tree, editor, autosave, conflicts, schedule, preview, Trash), media library (checked uploads, required descriptions, replace in place), overview tiles, CMS pages at their paths, redirects, publish cron. ADR-004 (approval), ADR-005 (working copy & concurrency). pgTAP 189 assertions (57 new, red → green, mutation-checked). Fixes the Phase 2 sub-page path cascade. Evidence in `evidence/phase-04/`; outcome in `phase-04.md` §9 |
