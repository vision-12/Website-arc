# ADR-004 — Approval workflow for content (Q4, Q10)

- **Status:** **Accepted** (30 Nov 2026), with the Phase 4 plan ("Go" on P4-A and P4-B).
- **Context:** open questions Q4 (approval workflow default) and Q10 (own-items-only editing); spec §2.3 (transition rules), §4.1 (`submitForReview`, `sendBack`), D4 (working copies); PRD §6.6; MP §5 shared content lifecycle.

## Context

Some schools want every public change checked by the headteacher; most want editors to publish directly. Spec §2.3 already enforces both modes in the database (`private.content_lifecycle_guard`), switched by `site_settings.features.contentApproval`. Two things were open:

1. the default, and whether `publish` alone is ever enough once approval is on (Q4);
2. whether editors may change only the items they created (Q10).

Phase 4 also found a gap the spec didn't cover. With approval on, an editor's changes to a **live** item can't go through `in_review`, because changing the row's status would take the live item off the website while it waits.

## Decision

1. **Approval is off by default.** When it's on, holders of `M.approve` are the only ones who can publish, schedule, hide, archive or change live content of module M. `M.publish` alone isn't enough. This is unchanged from spec §2.3 and is enforced by the trigger, so no action or API call can skip it.
2. **No own-items restriction (Q10).** Anyone with `M.edit` can edit any item of M. The editor's status bar shows who changed it last and which version it's on, and every save is audited with a diff, so changes stay attributable.
3. **Reviewing changes to live items.** The editor's changes stay in the working copy (D4). "Submit changes for review" stamps the working copy (`content_drafts.submitted_at`), and the item stays live. Approvers can read working copies; "Publish changes" applies one through `save_content`, and "Send back" clears the stamp. Any later autosave clears the stamp as well, so an approver never publishes text that changed after it was submitted.
4. **Drafts and new items** use `in_review`, as the spec says. Submitting first applies the working copy to the row, so the reviewer sees the latest text.
5. **Ordering isn't content.** `nav_order` and `sort_order` changes don't count as content changes, so reordering menus never waits for approval. Moving a live page to another parent changes its address, so it still needs approval.

## Consequences

- The overview's "waiting for approval" tile counts both `in_review` rows and stamped working copies.
- "Review requested" and "sent back" emails are queued by Phase 12e's mail work. Until then, approvers see pending items on the overview.
- The setting is switched by `settings.manage` on the Settings screen (Phase 13). Until then it's set when a school is provisioned.
