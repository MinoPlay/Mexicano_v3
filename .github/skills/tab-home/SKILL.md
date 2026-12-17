---
name: tab-home
description: >
  Reference skill for the Home dashboard (route /) of the Mexicano PWA. Covers purpose,
  rules, key files, data flow, and dashboard sections. Use when working on the home page.
---

# Home tab

## Purpose

This reference describes the desktop variant. The current UI at the site root keeps its existing renderer and navigation.
The Home tab is the desktop dashboard for route `/`. It is available to all users and summarizes the current state in a `dash-grid`: KPI row, active tournament, latest tournament, current month, and their ELO movers.

The page is implemented by `renderHome(container, params)` in `js/desktop/pages/home.js` and registered in `js/desktop/ui.js` as `'/'`. Player names in dashboard tables link to the Players hub with `#/players?p=<name>`.

## Rules / Logic

Both Home tables show the enabled ratings and their deltas. Desktop movers are ordered by the first enabled rating's change and list the other enabled ratings beside it. Score-based and Team month deltas use the rating before the month's first tournament. Which ratings appear is chosen in Settings → Elo Ratings (default Classic only; see `elo-rating-system.md`).
- Routing is registered in `js/desktop/ui.js`: route `'/'` maps to `renderHome`.
- `renderHome(container, params)` is the exported page renderer. `params` is not used.
- The page reads the active tournament with `getActiveTournament()`, then suppresses it if `Store.getTournamentsIndex()` already marks the same `tournamentDate` as complete. This prevents stale `active_tournament` localStorage data from appearing as live.
- Latest tournament selection uses `getLatestCompleteTournamentDate()`. That function prefers complete entries from the tournaments index and falls back to locally cached match dates, excluding an in-progress active tournament date.
- Latest tournament stats are built from `Store.getMatches().filter(m => m.date === latestDate)` and `calculatePlayerStatistics(dayMatches)`.
- Latest tournament ELO is attached by `attachEloToStats(stats)`. It prefers `Store.getPlayersSummary()` (`elo` and `previousElo`) and falls back to `getEloSnapshots(Store.getMatches())` plus `getEloForDate(snapshots, latestDate)`.
- Current month is calculated from the browser date as `YYYY-MM`; previous month is derived with `getPrevYearMonth(yearMonth)`.
- Current-month stats are resolved by `resolveCurrentMonthStats()`. Primary source is `Store.getMonthlyOverview(currentYearMonth)`, converted by `overviewToStats(overview, prevOverview)`. Fallback source is local matches whose `date` starts with the current `YYYY-MM`.
- `overviewToStats()` maps monthly overview rows to table stats and computes table `eloChange` from current and previous monthly overviews. Monthly movers use the current row's month-start `previousElo`, falling back to the previous overview when available.
- Both tables have independent client-side sort state:
  - latest tournament: `sortCol`, `sortDir`, initially `average` / `desc`. The rendered column key is `avg`, so the first render keeps the `calculatePlayerStatistics()` order until the user clicks a sortable header;
  - current month: `sortCol2`, `sortDir2`, initially `avg` / `desc`.
- Sortable columns are `name`, `wl`, `pts`, `avg`, `win`, `elo`, and `change`. Clicking the active sort column toggles direction; clicking a new column sorts names ascending and other columns descending.
- Current-month sorting has an additional tie-breaker: wins descending, then name ascending.
- With Supabase configured, `pullForRoute('#/')` (`loadHomeRoute`) fetches players ∥
  `tournament_index` ∥ active tournament ∥ `player_monthly_summary` (previous + current month,
  precomputed by DB triggers), then the latest completed tournament's matches ∥ its
  `player_tournament_elo` rows. No ELO replay (`get_player_elo`) and no month match downloads.
  If the summary tables are missing, it falls back to month + latest-day matches ∥
  `get_player_elo`. Never the full match history. See `.github/features/route-data-loading.md`.
- Home-specific matches (latest day only) and player summary are stored in `Cache` as `home_matches` and
  `home_players_summary`; the loaded days are merged into `Store.getMatches()`.
- Missing latest-day matches can still be loaded through `ensureDayMatchesLoaded(latestDate)`.
  Months with no summary rows (e.g. a month without tournaments yet) are retried through `pullMonthlyOverview()`.
- The title `#home-title` renders `🎾 Mexicano v<APP_VERSION>` and is clickable. After confirmation, it clears the in-memory `matches`, `matches_fully_loaded` and `active_tournament` cache entries, then reloads the page (which re-pulls everything from Supabase).
- The title also contains `#app-refresh-btn` (refresh icon `↻`). Its click stops propagation (so the clear-cache handler does not fire) and calls `refreshApp()` from `js/version.js`, which clears all caches and reloads.
- Tournament attendance confirmation is shown only when `shouldShowConfirmationPopup(activeTournament, currentUser)` returns true and no `#tournament-confirm-overlay` exists. Confirmation calls `confirmAttendanceAndPush(currentUser)` (which persists to Supabase), removes the overlay, and best-effort sends a Telegram alert.
- `renderKpis()` fills `#home-kpis` with latest winner, latest player count, month average leader, tournaments this month, and active players this month. Async callbacks (month overview refresh) bail out when a newer render has replaced `#home-kpis`, so stale closures cannot overwrite the KPIs.
- `renderMovers()` fills `#home-movers` and `#home-month-movers` with compact latest-tournament and current-month ELO delta bar lists. The monthly list refreshes with the month overview; unknown month-start ratings are omitted. Local match fallback replays month ELO only when full history is available.
- `renderNotificationBell()` mounts asynchronously into `#home-header-right`.
- `State`, `calculateAllEloRankings`, and `getMembers` are imported in `home.js` but are not used by the current implementation.

## Key Files & Symbols
- `js/pages/home.js` — mobile Home renderer. The modernized layout uses `.home-content`, `.home-live-card`, and `.home-summary-card` while retaining the latest/current-month behavior and notification slot. Home removes the nested page-container inset so data surfaces use the full mobile shell width.
- `js/desktop/pages/home.js` — exports `renderHome`, `shouldShowConfirmationPopup`, and `buildConfirmationAlertMessage`; local helpers include `getCurrentYearMonth`, `getPrevYearMonth`, `formatMonth`, `overviewToStats`, `formatDate`, `renderKpis`, `renderMovers`, `renderTable`, and `renderCurrentMonthTable`.
- `js/desktop/ui.js` — registers route `'/'` to `renderHome`.
- `js/cache.js` — stores `home_matches` and `home_players_summary`.
- `js/store.js` — supplies matches, active tournament, current user, Supabase config, monthly overview, tournaments index, and cache mutation helpers used by refresh flows.
- `js/services/tournament.js` — `getActiveTournament`, `getLatestCompleteTournamentDate`, and `confirmAttendanceAndPush`.
- `js/services/statistics.js` — `calculatePlayerStatistics`.
- `js/services/elo.js` — fallback ELO helpers `getEloSnapshots` and `getEloForDate`.
- `js/services/backend.js` — Home route hydration, `ensureDayMatchesLoaded`, and `pullMonthlyOverview`.
- `js/services/telegram.js` — `sendTournamentConfirmationAlert`.
- `js/components/notification-bell.js` — `renderNotificationBell`.
- `js/desktop/components/nav.js` — desktop `renderNav()` creates the left `nav.side-nav` shell used around this page.
- `desktop/css/desktop.css` — desktop layout classes used here, including `dash-grid`, `span-6`, `span-12`, `panel`, `kpi-row`, and `kpi`.
- `css/pages.css` — draws the court illustration, header lights, and hats using `home-latest-header`, `home-header`, and `christmas-hat` in both Home renderers. These hooks are decorative and only styled when the Christmas theme is enabled.

## Data
- Store/localStorage keys read directly or through helpers:
  - `matches` — array of match objects. Home uses `date`, player-name fields (`team1Player1Name`, `team1Player2Name`, `team2Player1Name`, `team2Player2Name`), and scores (`scoreTeam1`, `scoreTeam2`).
  - `active_tournament` — active tournament object. Home uses `tournamentDate`, `isCompleted`, and `players`.
  - `current_user` — current player name used for attendance confirmation.
  - `supabase_config` — enables route-scoped Supabase hydration.
  - cached `home_players_summary` — Home-only player rows with `name`, `elo`, and `previousElo`.
  - cached `monthly_YYYY-MM` — monthly overview rows (`name, wins, losses, totalPoints, average, elo, previousElo`), read from `player_monthly_summary` on Home (or derived from matches + ELO elsewhere).
  - cached `tournaments_index` — entries with at least `date` and `isComplete`.
  - `confirmed` flag on each `active_tournament` player — hydrated from Supabase and used to suppress the confirmation popup.
- Monthly overview rows contain `{ name, totalPoints, wins, losses, average, elo, previousElo }`, where `previousElo` is the rating before the player's first tournament in the month.
- `overviewToStats()` converts monthly rows to table rows: `{ name, wins, losses, points, average, winRate, elo, eloChange, monthlyEloChange }`.
- `calculatePlayerStatistics()` returns table-compatible rows from raw matches, including `{ rank, name, wins, losses, points, wl, average, winRate, ... }`.
- `ensureDayMatchesLoaded(date)` reuses or fetches the date-scoped Supabase tournament hydration
  and returns only that day's matches.

## Sub-tabs / Sections
Home has no sub-tabs. It has these dashboard sections:

- Page header — title/version, refresh button, preview deploy id, and notification bell slot.
- Mobile cards — active tournament and both summary tables use full-width elevated surfaces; `.home-content` owns the vertical rhythm without nested horizontal padding.
- Mobile summary tables keep an 8px right inset on the final ELO-change column while their cards retain the full shell width.
- KPI row — `renderKpis()` summary cards.
- Active Tournament — live tournament card linking to `#/tournament/<date>`.
- Latest Tournament — sortable table for latest completed day; player names link to `#/players?p=<name>`.
- Current Month — sortable current-month overview table; player names link to `#/players?p=<name>`.
- ELO movers — latest-tournament and current-month gain/loss lists with links to ELO Charts, each directly below its corresponding table.
- Attendance confirmation popup — modal confirmation for a registered current user in an active tournament.

## Related Feature Docs
- `.github/features/home-current-month.md` — Home current-month table behavior and route-scoped loading.
- `.github/features/player-ranking.md` — related ranking expectations for match-derived player stats.
- `.github/features/desktop-ui.md` — desktop dashboard and shell layout changes.
- `.github/features/christmas-theme.md` — seasonal palette and Home's Latest Tournament styling.

## Update Protocol
Update this skill whenever either Home renderer's render logic, data shape, sorting, sections, player links, or route hydration changes, or when the linked feature MDs change.
