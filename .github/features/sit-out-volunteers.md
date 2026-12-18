# Sit-out Volunteers

Track which player volunteered to give up their Doodle registration for which session, separately from ordinary cancellations and from actual attendance.

## Doodle actions
- Clicking an unselected, editable, playable cell registers the player (unchanged behavior).
- Clicking a registered, editable cell opens a menu (`.doodle-cell-menu`) with **Cancel registration** (`data-action="cancel"`) and **Volunteered to sit out** (`data-action="sit-out"`). Both remove availability in the staged view; only volunteering records a sit-out.
- A sit-out cell shows `🙋` with class `sit-out`. Clicking an editable sit-out cell offers **Undo sit-out** (`data-action="undo-sit-out"`), which restores availability and removes the sit-out.
- Actions are staged in the edit session; the existing Save/Cancel bar persists or discards them. Pending styling applies to sit-out changes too.
- Permissions follow availability editing: members edit only themselves; desktop admins edit any player in Overall availability. Past dates stay read-only; only Tue/Thu are playable.

## Data
- Table `public.doodle_sit_out_volunteers (player_id uuid, session_date date, created_at)`, primary key `(player_id, session_date)`, readable with active access, no direct writes.
- Store: `Store.getSitOutVolunteers()` → `[{ playerId, name, date }]` (all history; loaded by `loadSitOutVolunteers()` in `js/services/supabase.js`, also hydrated by the full snapshot and the Doodle month load).
- Save: `pushDoodleNow(yearMonth, changes, sitOuts)` sends `sit_outs: [{ name, date, volunteered }]` deltas with `save_doodle`. The Edge Function calls `public.save_doodle_changes(...)`, which writes availability, changelog, sit-outs and audit in one transaction.
- Server validation: members may only touch their own player; sit-out dates must be Tue/Thu in the saved month and not in the past; a volunteered date must not remain registered; a date with a recorded sit-out cannot be registered again without an undo in the same save.

## Attendance overview
- The attendance Statistics table (site-root Attendance → Statistics and the desktop Statistics panel) has a **Volunteering** column: each player's all-time sit-out count (`fillVolunteeringCell` in `js/components/sit-out-volunteers.js`). Attended, Total, Attendance%, and Volunteering have centered headings and values, including `0`, and remain sortable.
- Clicking a non-zero count opens a dialog "<name> volunteered to sit out" listing the dates (e.g. `4 Mar 2025`), oldest first.
- The **Volunteering period** dropdown defaults to **All-time** and also offers **Last 30 days** and **Last 60 days**. Recent periods use local calendar days, including today and excluding future session dates. The period applies to counts, Volunteering sorting, and dialog dates only. Changing it keeps the current sort and does not reload the history.
- While loading the cell shows `…`; on load failure `—`. Attendance columns are unaffected. Players who volunteered but never attended have no row.

## Historical backfill
- `supabase/scripts/backfill-doodle-sit-out-volunteers-2026.sql`: 57 player/date pairs from 2026, `*`/`†` annotations stripped, full names translated to `players.name` values (e.g. Mindaugas Kuciauskas = Mino, Peter Møgeltoft = Peter, Enrique Marina Herranz = Kikke). Run in the Supabase SQL Editor after the migration. Aborts with the unmatched names if any name is not an exact (case-insensitive) roster match. Idempotent: reruns insert zero rows.

## Acceptance pairs
- Alice registered `2026-11-12`, chooses Volunteered to sit out, Save => `sit_outs: [{ name: 'Alice', date: '2026-11-12', volunteered: true }]`, availability removed, cell shows `🙋` after save.
- Alice registered `2026-11-12`, chooses Cancel registration, Save => `sit_outs: []`, availability removed.
- Alice has a saved sit-out on `2026-11-19`, chooses Undo sit-out, Save => `sit_outs: [{ name: 'Alice', date: '2026-11-19', volunteered: false }]`, `2026-11-19` registered again.
- Records A ×2 (2025-03-04, 2026-09-15), E ×1 => Volunteering column A `2`, E `1`, others `0`; clicking A's count lists `4 Mar 2025`, `15 Sep 2026`.
- On local `2026-12-18`, Last 60 days includes sessions from `2026-10-20` through `2026-12-18`; Last 30 days includes `2026-11-19` through `2026-12-18`. Dates outside the range do not count or appear in the dialog.
- Backfill on a roster with all names => 57 rows; Peter 11; rerun inserts 0. Missing roster name => exception, 0 rows.
