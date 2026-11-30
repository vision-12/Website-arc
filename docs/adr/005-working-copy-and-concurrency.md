# ADR-005 — Working copies, autosave and optimistic concurrency (D3, D4)

- **Status:** **Accepted** (30 Nov 2026), with the Phase 4 plan.
- **Context:** spec D3 (optimistic concurrency), D4 (autosave to a working copy), §4.1 (generic content actions); MP §5 (autosave every 10 s, conflict handling, preview).

## Decision

1. **One working copy per item** in `content_drafts`, keyed by module and item id and shared by everyone who edits the item. Autosave (every 10 s, debounced) writes only there, through `autosave_content()`. That function throttles each editor to one write every 4 s and reports whether someone else wrote in the last two minutes, so the editor can show "Also being edited by …". Autosave writes no audit entry and revalidates nothing.
2. **One generic RPC applies changes.** `save_content(table, id, version, patch, op, publish_at)` is security invoker, so RLS and the lifecycle trigger stay the authority. In one statement it:
   - applies a patch, which may contain only the registered editable columns;
   - changes the status (save, publish, schedule, unpublish, archive, submit, send back, trash, restore);
   - checks the version.

   In the same transaction it rebuilds `media_usages` from the stored row and deletes the working copy. A missing photo description or an unchecked upload rolls the whole save back.

3. **Concurrency.** The update says `where id = $1 and version = $2`. Zero rows means `CONFLICT` if someone saved first, or `FORBIDDEN` if RLS refused. Before showing the conflict dialog, the editor reloads the row. If none of the fields it is changing differ from what it loaded (for example, someone only reordered the menu or published the page), it retries with the new version without asking. Otherwise the dialog offers to keep the other person's version or overwrite it with yours.
4. **Content registry.** `private.content_entities` lists each publishable table, its permission module, its editable columns and where its media ids live (columns or jsonpath into Tiptap JSON). `save_content`, `publish_due` and the purge clean-up trigger read it. Later modules register themselves with `private.register_content_entity(...)` instead of adding RPCs.
5. **Addresses.** Redirects are written only when an item that has been live moves from one live address to another. A restored item whose address is taken gets a numbered slug (`-2`) and no redirect. A row that goes live at an address removes any redirect from that address.

## Consequences

- News, events, gallery, staff and resources (Phases 6–11) get autosave, conflicts, scheduling and Trash by registering their table and reusing `createContentActions`.
- An editor's unsaved changes survive a closed tab and are never public.
- Reordering bumps sibling versions. The automatic retry in point 3 keeps that from surfacing as a conflict.
