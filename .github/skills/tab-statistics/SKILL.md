---
name: tab-statistics
description: >
  Reference skill for the Statistics tab (route /statistics) of the Mexicano PWA, including the
  desktop stats, attendance, and pair-matrix panels. Covers purpose, rules, key files, data flow.
  Use when working on the statistics page.
---

# Statistics tab

## Purpose

This reference describes the desktop variant. The current UI at the site root keeps its existing renderer and navigation.
The Statistics tab is the `/statistics` route for player performance, attendance, and pair analysis. It is now a desktop dashboard grid, not a Statistics/Attendance tabbed page.

`renderStatistics(container, params = {})` in `js/desktop/pages/statistics.js` renders three panels: Player statistics (`span-7`), Attendance (`span-5`), and Pair matrix (`span-12`). Clicking a player name in the statistics table navigates to `#/players?p=<name>`; the old profile modal is no longer used from the table.

## Rules / Logic

All Time, Monthly, and Per-Date Elo rows show the enabled ratings (`eloText`, `appendAltEloDeltas`). Keep existing sort behavior. Score-based and Team changes use their own baselines; the legacy embedded-match fallback is Classic only. Which ratings appear is chosen in Settings → Elo Ratings (default Classic only; see `elo-rating-system.md`).
The page builds one `dash-grid` under `.page-content`.

Player statistics panel:

- Filter state is stored in `localStorage` under `stats_active_filter`; default is `latest`.
- Filters are All Time, Latest, month (`YYYY-MM`), and date (`YYYY-MM-DD`).
- All Time prefers `Store.getPlayersSummary()` and falls back to `calculatePlayerStatistics(Store.getMatches())` plus `calculateAllEloRankings`.
- Month filters lazy-load current and previous monthly overview with `pullMonthlyOverview()` so ELO delta can be computed by `overviewToStats(overview, prevOverview)`.
- Date/latest filters use locally cached day matches when available, otherwise `ensureDayMatchesLoaded(targetDate)`.
- `renderDayStatsInto(container, matches, targetDate, isLatest, onPlayerClick)` is shared with Tournament detail and renders rich day stats.
- `renderSortableTable()` renders columns from `STAT_COLUMNS` and handles sortable/resizable headers. Default sort is `average` descending.

Attendance panel:

- `renderAttendanceSection(panel)` is embedded inside Statistics.
- Attendance filter is stored as `stats_attendance_filter`; values are `latest`, `30`, `60`, `90`, and `120`.
- Collapse prefs live under `stats-attendance-prefs`. The chart section is expanded by default and the Attendance Table section is collapsed by default.
- It loads raw participation for needed months with `pullMonthlyOverviewRaw`, then calls `computeAttendance(raw, attFilter, today, Store.getManualAttendance())`.
- `drawBarChart()` renders the chart. Table row clicks open an attendance-date dialog using `getPlayerAttendanceDates()`.

Pair matrix panel:

- `renderPairHeatmap(heatPanel)` from `js/desktop/components/pair-heatmap.js` renders partner/opponent win-rate heatmaps.
- The heatmap picks the most active players with `pickActivePlayers(buildPlayerRows(matches), size)`.
- It needs full match history. If Supabase is configured and `Store.isMatchesFullyLoaded()` is false, it shows a "Load full history" button that calls `pullForRoute('#/__full__')`.
- Heatmap player names link to `#/players?p=<name>`.

`showPlayerProfile(playerName)` still exists in `js/desktop/pages/statistics.js` for older/local callers, but the current Statistics table passes `openPlayerInHub`, not the modal.

## Key Files & Symbols
- `js/desktop/pages/statistics.js` — exports `renderStatistics`, `renderSortableTable`, `sortStatisticsRows`, `getNextStatisticsSortState`, `showPlayerProfile`, `attachEloFromSummary`, `attachEloFromSnapshots`, `attachEloFromPlayerHistoryFiles`, `attachEloFromEmbeddedMatchData`, and `renderDayStatsInto`; local `STAT_COLUMNS`, `overviewToStats`, `renderAttendanceSection`, and `openPlayerInHub`.
- `js/desktop/components/pair-heatmap.js` — `renderPairHeatmap` and `pickActivePlayers`.
- `js/desktop/components/chart.js` — `drawBarChart` and `heatColor` support Attendance and heatmaps.
- `js/services/player-insights.js` — `buildPlayerRows` and `buildPairMatrix` support the heatmap.
- `js/services/statistics.js` — `calculatePlayerStatistics`, `getMonthsForAttendanceFilter`, `computeAttendance`, `getPlayerAttendanceDates`, `formatRecentResults`, and `buildPlayerProfile` (profile dialog data computed from Supabase matches).
- `js/services/elo.js` — ELO fallback helpers.
- `js/services/backend.js` — `pullMonthlyOverview`, `pullMonthlyOverviewRaw`, `ensureDayMatchesLoaded`, `readPlayerSummary`, and full-history `pullForRoute`.
- `js/store.js` — matches, players summary, monthly overviews, tournament dates, manual attendance, full-match state, and Supabase config.
- `js/desktop/ui.js` — registers `/statistics`.
- `desktop/css/desktop.css` — `dash-grid`, `span-7`, `span-5`, `span-12`, `panel`, and heatmap layout.

## Data
The Statistics page uses:

Route load (`pullForRoute('#/statistics')`): `tournament_index` + latest completed day's matches, player summary (`player_totals_summary` table + `player_current_elo` view, precomputed by DB triggers; falls back to `player_totals` + `get_current_elo` if not migrated) and manual attendance. Month filters load that month on demand via `pullMonthlyOverview(ym)`; a single day via `ensureDayMatchesLoaded(date)`; Attendance sub-tab months via `pullMonthlyOverviewRaw` (`player_attendance`), fetched in parallel. Full match history is never loaded. See `.github/features/route-data-loading.md`.
Raw match rows are stored in `Store.getMatches()` and use flattened player/team fields such as `date`, `team1Player1Name`, `team1Player2Name`, `team2Player1Name`, `team2Player2Name`, `scoreTeam1`, and `scoreTeam2`. Raw match filters compute day/latest/all-time fallback stats with `calculatePlayerStatistics`.

`STAT_COLUMNS` are rank, name, W/T, points, average, win rate, ELO, and WLO/ELO change. Player clicks are route navigations to the Players hub.

All-time canonical data comes from `players.json`, exposed through `Store.getPlayersSummary()` as camelCase rows like `{ name, elo, previousElo, eloDate, wins, losses, points, average, tournaments }` (`eloDate` = tournament date of the player's latest ELO row; the Tournament page uses it for the per-match ELO indicators).

Player-profile data for `showPlayerProfile` is computed client-side: `readPlayerSummary(name)` loads full Supabase match history if needed (`pullAllMatches`) and returns `buildPlayerProfile(name, Store.getMatches())` (no pre-generated summaries). The dialog is always populated; a load error shows "Failed to load summary."

## Sub-tabs / Sections
There are no top-level sub-tabs. Sections are:

- Player statistics — filter bar and sortable/resizable player stats table.
- Attendance — filter chips, collapsible chart, collapsible table, and attendance-date dialog.
- Pair matrix — partner/opponent heatmap with mode chips, Top N selector, full-history loader, and player profile links.
- Legacy player profile dialog — code remains for callers of `showPlayerProfile`, with Overview, Head-to-Head, and Partners internal tabs, but it is not opened by the current Statistics table.

## Related Feature Docs
- `.github/features/statistics.md` — Statistics data sources, filters, attendance behavior, and profile-table expectations.
- `.github/features/player-ranking.md` — related player/tournament ranking rules.
- `.github/features/desktop-ui.md` — dashboard grid and pair-matrix desktop layout.

## Update Protocol
Update this skill whenever `js/desktop/pages/statistics.js` panels, filters, stat columns, attendance, pair heatmap integration, player navigation, data shape, or routing changes, or when the linked feature MDs change.
