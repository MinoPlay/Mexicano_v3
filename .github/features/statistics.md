# Statistics Page — Data Sources

The Statistics page (`/statistics`) shows player performance tables filtered by time period.
Each filter uses a pre-computed or once-per-hydration projection.

---

## Filter → Data Source Mapping

All Time, Monthly, and Per-Date tables show the enabled Elo ratings (Settings → Elo Ratings) without changing sorting. Use each rating's own baseline; embedded legacy match ratings supply only Classic.

| Filter | Source file | Store key | Notes |
|--------|------------|-----------|-------|
| **All Time** | `players.json` | `players_summary` | Authoritative all-time stats; generated after every tournament |
| **Monthly** (pick month) | Supabase hydration projection | `monthly_YYYY-MM` | Built once from canonical matches; ELO calculated at runtime |
| **Latest** / **per-date** | `YYYY/YYYY-MM/YYYY-MM-DD.json` | in-memory `allMatches` | Computed on the fly from raw match data for that day |

---

## All Time — Canonical Source

**`players.json` is the only source for All Time stats.** It is always used directly.

- **Never** aggregates monthly `players_overview.json` files for All Time
- `players.json` is updated automatically after every `completeTournament()` and via the Settings → "Generate players.json" button
- Contains: `[{ Name, ELO, PreviousELO, Wins, Losses, TotalPoints, Average, Tournaments }]`
- Stored in `Store` as `players_summary` (camelCase: `{ name, elo, previousElo, eloDate, wins, losses, points, average, tournaments }`; `eloDate` = tournament date of the player's latest ELO row, used by the tournament Matches-tab ELO indicators)

**Fallback** (local-only / no GitHub backend): if `players.json` is not loaded, stats are computed on the fly from `allMatches` in localStorage. This only occurs when there is no GitHub backend configured.

---

## Monthly — Supabase hydration projection

Each monthly projection contains stats only for players who were active during that month:
- Contains: `[{ name, totalPoints, wins, losses, average, elo }]`
- Built once when canonical Supabase rows hydrate the browser cache
- Month selection reads the cache and never reloads the full dataset
- ELO is calculated at runtime from all Supabase matches during hydration (no stored ELO table)
- ELO delta shown as change vs. the previous month's ELO

---

## Per-Date — Match Day Files

When a specific date is selected from the "Pick date…" dropdown:
- Reads `YYYY/YYYY-MM/YYYY-MM-DD.json` (lazy-fetched if not cached)
- Stats computed from raw match data for that single day

---

## Filter Persistence

Active filter is saved to `localStorage` under key `stats_active_filter`.
Restored on page load. Falls back to `'latest'` if not set.

---



- Default sorting for all statistics filters (**All Time**, **Latest**, **Monthly**, and specific **date**) is:
  1. `AVG` descending
  2. `Wins` descending (tie-break)
  3. `Name` ascending (final tie-break)

---

## File References

- **Page logic**: `js/pages/statistics.js` — `renderTable()` function
- **Data fetch**: `js/services/backend.js` — `pullCoreData()`, `pullMonthlyOverview()`
- **Store**: `js/store.js` — `getPlayersSummary()`, `getMonthlyOverview(yearMonth)`

---

## Sub-Feature: Attendance Bar Chart + Table

### Overview
The Statistics page is organized into two top-level **tabs** (reusing the `.tabs`/`.tab` component;
`margin-bottom` separates the tab bar from the stats filter chips below):
1. **Statistics** — the stats filter bar + player table.
2. **Attendance** — the attendance filter row (Latest/30/60/90/120) plus two collapsible
   sections: **Attendance** bar chart (expanded by default) and **Attendance Table**
   (collapsed by default).

The attendance filter row drives both the chart and the table. The chart is redrawn when the
Attendance tab becomes active and the chart section is expanded (canvas has no size while
`display:none`). Both share one filter row (separate from the existing stats filter bar).

Active tab persisted at `localStorage` key `stats_active_tab` (falls back to `Statistics`).

### Filters
| Filter label | Semantic |
|---|---|
| **Latest** | Current month only (`YYYY-MM` of `new Date()`) |
| **30** | Last 30 days ending today (cutoff = today − 30 days) |
| **60** | Last 60 days |
| **90** | Last 90 days |
| **120** | Last 120 days |

Filter value persisted at `localStorage` key `stats_attendance_filter` (plain `localStorage.setItem/getItem`, same pattern as `stats_active_filter`).

### Data Source
- Canonical source: hydrated Supabase matches plus manual attendance.
- Compatibility cache: `monthly_raw_YYYY-MM`, built once during hydration as
  `[{Name, ELO:[{Date}]}]`.
- `pullMonthlyOverviewRaw(yearMonth)` reads that cache and does not perform a network request
  after hydration.
- Attendance counts distinct participation dates and never depends on legacy GitHub files.

### Month Enumeration Logic (`getMonthsForAttendanceFilter`)
```
"latest"  → [ currentYearMonth ]
"30"      → all YYYY-MM from month(today-30d) to currentYearMonth inclusive
"60"      → all YYYY-MM from month(today-60d) to currentYearMonth inclusive
"90"      → all YYYY-MM from month(today-90d) to currentYearMonth inclusive
"120"     → all YYYY-MM from month(today-120d) to currentYearMonth inclusive
```
Months enumerated by decrementing from current month until cutoff month is reached.

### Attendance Computation (`computeAttendance`)
- Input: raw `players_overview.json` arrays keyed by YYYY-MM, filter string, today as `Date`
- For each player in each month's file, count ELO-array entries whose `Date` string falls within the window
- Combine (sum) counts per player `Name` across all months
- Exclude players with final attendance === 0
- Sort: attendance descending, then name ascending (tie-break)

### New Pure Functions (add to `js/services/statistics.js`)
| Function | Signature |
|---|---|
| `getMonthsForAttendanceFilter(filter, today)` | `(string, Date) → string[]` YYYY-MM array |
| `computeAttendance(monthlyRawByMonth, filter, today)` | `(Object, string, Date) → {name,attendance}[]` |

`monthlyRawByMonth` shape: `{ [yearMonth: string]: Array<{Name:string, ELO:Array<{Date:string,ELO:number}>|number, ...}> }`

### Tabs — localStorage Key
- **Key**: `stats_active_tab`
- **Value**: one of `Statistics` | `Attendance`; falls back to `Statistics`.

### Collapsible Sections — localStorage Keys
Stored in a single prefs blob (same pattern as `elo-charts-prefs`):
- **Key**: `stats-attendance-prefs`
- **Fields**: `{ 'attendance-chart-collapsed': boolean, 'attendance-table-collapsed': boolean }`
- Defaults (no stored value): chart **expanded**, table **collapsed**.
- Collapse toggled via chevron (▼/▶), written on each toggle.

### DOM Structure (inside `content`)
```
content
  tabsEl (.tabs)        ← Statistics | Attendance (margin-bottom below tabs)
  statsPanel            ← tab 1
    filterBar             (existing stats filters)
    tableContainer        (existing stats table)
  attendancePanel       ← tab 2
    attendanceFilterBar   (chip buttons: Latest / 30 / 60 / 90 / 120)
    chartWrap (collapsible 'attendance-chart', expanded by default)
      header + chevron "Attendance"
      canvas.chart-canvas   (bar chart, vanilla Canvas, height ~240px)
    tableWrap (collapsible 'attendance-table', collapsed by default)
      header + chevron "Attendance Table"
      data-table > table    (thead: Name | Attendance; tbody rows)
```
Only the active tab's panel is shown (`display`); the other is `display:none`.

#### Attendance Table — Row Click → Dates Dialog
Clicking a row in the **Attendance Table** opens a dialog listing the exact dates that player
attended within the currently selected filter window (Latest/30/60/90/120). Dates come from
`getPlayerAttendanceDates(monthlyRawByMonth, name, filter, today, manualEntries)` (pure,
`js/services/statistics.js`):
- Collects unique `ELO[].Date` strings for the player across the filter's months, applying the
  same day cutoff as `computeAttendance` (excludes dates before `today − N days`).
- Merges manual (no-tournament) attendance entries where the player is listed.
- Dedupes and sorts **descending** (newest first).
- Returns `[]` when the player has no attendance in the window.
Dialog shows the count ("N days attended") and the dates as a **4-column grid**; each cell shows the year (`yyyy`) on the first line and `mm-dd` on the second.

### Charting
No external library. Build a vanilla Canvas bar chart following the same Canvas patterns as `drawLineChart` in `js/components/chart.js`:
- DPR scaling, padding, grid lines
- X axis: player names (rotated labels if needed)
- Y axis: attendance count (integer ticks)
- One bar per player, color from `generateChartColors(count)` (exported from `js/components/chart.js`)

### "Current date" source
No global clock helper in codebase. Use `new Date()` directly (same as `pullCoreData` in github.js:983).

---

## Sub-Feature: Sortable Column Headers in Player Profile Tables

### Scope
Player profile modal dialog (opened by clicking player name in Statistics page) displays two tabs with data tables:
- **Head-to-Head**: opponent match records
- **Partners**: partnership statistics

**Feature**: Make column headers clickable to sort table data (ascending/descending toggle).

### Current Behavior
Both tables render in static sort order (by `gamesPlayed` descending only). Column headers are plain `<th>` elements with no click handlers or sort indicators.

### Files Involved
- **Render logic**: `showPlayerProfile` in `js/pages/statistics.js`
- **Data source**: `readPlayerSummary(name)` in `js/services/backend.js` → loads full Supabase match history if `Store.isMatchesFullyLoaded()` is false, then `buildPlayerProfile(name, matches)` in `js/services/statistics.js` (= `generatePlayerSummary` + `calculateOpponentStats` / `calculatePartnershipStats` rows with `recentResults`, last up to 3 played games newest first by date then round). Always populated; no "Generate Summaries" step (GitHub-era, removed).

### Data Columns

#### Head-to-Head Table
| Column | Key | Data Type | Source |
|--------|-----|-----------|--------|
| Opponent | `opponentName` | string | opponent name |
| Games | `gamesPlayed` | number | total games vs. this opponent |
| W | `wins` | number | wins against this opponent |
| L | `losses` | number | losses against this opponent |
| Win% | `winRate` | number | `Math.round((wins / gamesPlayed) * 100 * 100) / 100` (0–100) |
| Last 3 | `recentResults` | string[] | last up to 3 games as `W`/`L` badges (green/red); non-sortable; `—` when empty |

#### Partners Table
| Column | Key | Data Type | Source |
|--------|-----|-----------|--------|
| Partner | `partnerName` | string | partner name |
| Games | `gamesPlayed` | number | total games with this partner |
| W | `wins` | number | wins with this partner |
| L | `losses` | number | losses with this partner |
| Avg Pts | `averagePointsPerGame` | number | `Math.round((totalPoints / gamesPlayed) * 100) / 100` |
| Last 3 | `recentResults` | string[] | last up to 3 games as `W`/`L` badges (green/red); non-sortable; `—` when empty |

### Acceptance Criteria

#### Head-to-Head Table Sorting

**Input**: Player profile for "Alice" with opponent data
```
Opponent: "Bob",    Games: 8,  W: 5, L: 3, Win%: 62.5
Opponent: "Charlie", Games: 12, W: 7, L: 5, Win%: 58.3
Opponent: "Diana",   Games: 6,  W: 3, L: 3, Win%: 50.0
```

**When user clicks "Opponent" header (first time)**
- **Expected**: Table sorted ascending by opponent name (A→Z)
  - Row 1: Bob, 8, 5, 3, 62.5%
  - Row 2: Charlie, 12, 7, 5, 58.3%
  - Row 3: Diana, 6, 3, 3, 50.0%
- **Visual**: Header shows "▲ Opponent" or similar ascending indicator

**When user clicks "Opponent" header (second time)**
- **Expected**: Table sorted descending by opponent name (Z→A)
  - Row 1: Diana, 6, 3, 3, 50.0%
  - Row 2: Charlie, 12, 7, 5, 58.3%
  - Row 3: Bob, 8, 5, 3, 62.5%
- **Visual**: Header shows "▼ Opponent"

**When user clicks "Games" header (first time)**
- **Expected**: Table sorted ascending by gamesPlayed (0→∞)
  - Row 1: Diana, 6, 3, 3, 50.0%
  - Row 2: Bob, 8, 5, 3, 62.5%
  - Row 3: Charlie, 12, 7, 5, 58.3%
- **Visual**: "Games" header shows ascending indicator; "Opponent" indicator cleared

**When user clicks "Win%" header (first time)**
- **Expected**: Table sorted ascending by winRate (0→100%)
  - Row 1: Diana, 6, 3, 3, 50.0%
  - Row 2: Charlie, 12, 7, 5, 58.3%
  - Row 3: Bob, 8, 5, 3, 62.5%
- **Visual**: "Win%" header shows ascending indicator

**When user clicks "Win%" header (second time)**
- **Expected**: Table sorted descending by winRate (100%→0%)
  - Row 1: Bob, 8, 5, 3, 62.5%
  - Row 2: Charlie, 12, 7, 5, 58.3%
  - Row 3: Diana, 6, 3, 3, 50.0%
- **Visual**: "Win%" header shows descending indicator

#### Partners Table Sorting

**Input**: Player profile for "Alice" with partnership data
```
Partner: "Eve",   Games: 10, W: 8, L: 2, Avg Pts: 14.3
Partner: "Frank", Games: 5,  W: 3, L: 2, Avg Pts: 12.8
Partner: "Grace", Games: 7,  W: 4, L: 3, Avg Pts: 13.5
```

**When user clicks "Partner" header (first time)**
- **Expected**: Table sorted ascending by partner name (A→Z)
  - Row 1: Eve, 10, 8, 2, 14.3
  - Row 2: Frank, 5, 3, 2, 12.8
  - Row 3: Grace, 7, 4, 3, 13.5
- **Visual**: Header shows ascending indicator

**When user clicks "Games" header (first time)**
- **Expected**: Table sorted ascending by gamesPlayed (0→∞)
  - Row 1: Frank, 5, 3, 2, 12.8
  - Row 2: Grace, 7, 4, 3, 13.5
  - Row 3: Eve, 10, 8, 2, 14.3
- **Visual**: "Games" header shows ascending indicator

**When user clicks "Avg Pts" header (first time)**
- **Expected**: Table sorted ascending by averagePointsPerGame (0→∞)
  - Row 1: Frank, 5, 3, 2, 12.8
  - Row 2: Grace, 7, 4, 3, 13.5
  - Row 3: Eve, 10, 8, 2, 14.3
- **Visual**: "Avg Pts" header shows ascending indicator

**When user clicks "Avg Pts" header (second time)**
- **Expected**: Table sorted descending by averagePointsPerGame (∞→0)
  - Row 1: Eve, 10, 8, 2, 14.3
  - Row 2: Grace, 7, 4, 3, 13.5
  - Row 3: Frank, 5, 3, 2, 12.8
- **Visual**: "Avg Pts" header shows descending indicator

#### Default Sort Behavior

**When player profile dialog first opens**
- **Expected**: Both tables use **current default** (Games descending; no indicator visible)
  - Or after implementation: sort state may reset to column 1 (Opponent/Partner) ascending with visual indicator

**When user navigates between tabs (Overview → Head-to-Head → Partners → back)**
- **Expected**: Sort state persists during session (no reset on tab switch)
- **Expected**: Sort state does NOT persist across profile re-open (fresh load = default sort)
