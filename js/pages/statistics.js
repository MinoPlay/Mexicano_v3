import { calculatePlayerStatistics, getMonthsForAttendanceFilter, computeAttendance, getPlayerAttendanceDates, formatRecentResults } from '../services/statistics.js';
import { calculateAllEloRankings, getEloSnapshots, getEloForDate, getEloForMonth, getEloFromEmbeddedMatches, getAvailableAltEloSnapshots, withAltEloProjection, ALT_ELO_TRACKS, altEloKeys } from '../services/elo.js';
import { altEloStats, altEloSinceStart, latestAltEloStats, eloText, eloHeader, appendAltEloDeltas } from '../components/elo.js';
import { Store } from '../store.js';
import { getLatestCompleteTournamentDate } from '../services/tournament.js';
import { drawBarChart } from '../components/chart.js';

// ─── Text measurement helper for column auto-fit ───
let _measureCanvas;
function measureTextWidth(text, font) {
  if (!_measureCanvas) _measureCanvas = document.createElement('canvas');
  const ctx = _measureCanvas.getContext('2d');
  ctx.font = font;
  return ctx.measureText(String(text ?? '')).width;
}

// ─── Helpers ───

function getUniqueDates(matches) {
  const dates = [...new Set(matches.map(m => m.date))];
  dates.sort();
  return dates;
}

function filterByDate(matches, date) {
  return matches.filter(m => m.date === date);
}

function formatDate(dateStr) {
  try {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return dateStr;
  }
}

function formatMonth(yearMonth) {
  try {
    const [y, m] = yearMonth.split('-');
    const d = new Date(parseInt(y), parseInt(m) - 1, 1);
    return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  } catch {
    return yearMonth;
  }
}

function truncateName(name, maxLength = 15) {
  if (name.length > maxLength) {
    return name.substring(0, maxLength) + '...';
  }
  return name;
}

function compareValues(a, b, direction = 'desc') {
  let av = a;
  let bv = b;
  const aNull = av == null;
  const bNull = bv == null;
  if (aNull && bNull) return 0;
  if (aNull) return 1;
  if (bNull) return -1;
  if (typeof av === 'string') av = av.toLowerCase();
  if (typeof bv === 'string') bv = bv.toLowerCase();
  if (av < bv) return direction === 'asc' ? -1 : 1;
  if (av > bv) return direction === 'asc' ? 1 : -1;
  return 0;
}

export function sortStatisticsRows(stats, sortCol = 'average', sortDir = 'desc') {
  const rows = stats.map((s, i) => ({ ...s, rank: i + 1 }));
  rows.sort((a, b) => {
    const primary = compareValues(a[sortCol], b[sortCol], sortDir);
    if (primary !== 0) return primary;
    const winsTieBreak = compareValues(a.wins, b.wins, 'desc');
    if (winsTieBreak !== 0) return winsTieBreak;
    return compareValues(a.name, b.name, 'asc');
  });
  rows.forEach((r, i) => r.rank = i + 1);
  return rows;
}

export function getNextStatisticsSortState(currentCol, currentDir, clickedCol) {
  if (currentCol === clickedCol) {
    return { sortCol: currentCol, sortDir: currentDir === 'asc' ? 'desc' : 'asc' };
  }
  return { sortCol: clickedCol, sortDir: clickedCol === 'name' ? 'asc' : 'desc' };
}

// ─── Column definitions ───

const STAT_COLUMNS = [
  { key: 'rank',      label: '#',    cls: 'rank-cell' },
  { key: 'name',      label: 'NAME', cls: 'name-cell' },
  { key: 'wl',        label: 'W/T',  cls: 'num-cell' },
  { key: 'points',    label: 'PTS',  cls: 'num-cell' },
  { key: 'average',   label: 'AVG',  cls: 'num-cell' },
  { key: 'winRate',   label: 'WIN',  cls: 'num-cell' },
  { key: 'elo',       label: 'ELO',  cls: 'num-cell' },
  { key: 'eloChange', label: 'WLO',  cls: 'num-cell' },
];


// ─── Convert monthly overview to stats rows ───

function overviewToStats(overview, prevOverview = []) {
  // Build a map of previous month's ELO per player
  const prevEloMap = {};
  prevOverview.forEach(p => { prevEloMap[p.name] = p.elo; });

  const stats = overview.map(p => {
    const totalMatches = p.wins + p.losses;
    const elo = p.elo ?? null;
    const prevElo = prevEloMap[p.name] ?? null;
    const eloChange = elo != null && prevElo != null
      ? Math.round((elo - prevElo) * 100) / 100
      : null;
    return {
      rank: 0,
      name: p.name,
      wins: p.wins,
      losses: p.losses,
      points: p.totalPoints,
      wl: totalMatches,
      average: p.average,
      winRate: totalMatches > 0 ? Math.round((p.wins / totalMatches) * 100 * 100) / 100 : 0,
      elo,
      eloChange,
      ...altEloStats(p),
      change: 0,
      tightWins: 0,
      solidWins: 0,
      dominatingWins: 0,
    };
  });

  stats.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    return b.wins - a.wins;
  });

  let currentRank = 1;
  for (let i = 0; i < stats.length; i++) {
    if (i > 0 && stats[i].points === stats[i - 1].points && stats[i].wins === stats[i - 1].wins) {
      stats[i].rank = stats[i - 1].rank;
    } else {
      currentRank = i + 1;
      stats[i].rank = currentRank;
    }
  }

  return stats;
}

// ─── Sortable Table Renderer ───

export function renderSortableTable(container, stats, onPlayerClick, columns = STAT_COLUMNS, defaultSort = 'average') {
  let sortCol = defaultSort;
  let sortDir = defaultSort === 'name' ? 'asc' : 'desc';
  let hasUserSelectedSort = false;
  const defaultSortedRows = sortStatisticsRows(stats, sortCol, sortDir);

  function sortedData() {
    if (!hasUserSelectedSort) return defaultSortedRows;
    return sortStatisticsRows(stats, sortCol, sortDir);
  }

  function render() {
    const rows = sortedData();
    container.innerHTML = '';

    const wrapper = document.createElement('div');
    wrapper.className = 'data-table';
    const table = document.createElement('table');

    // colgroup for resize
    const colgroup = document.createElement('colgroup');
    const colEls = columns.map(() => {
      const col = document.createElement('col');
      colgroup.appendChild(col);
      return col;
    });
    table.appendChild(colgroup);

    // thead
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    columns.forEach((col, colIdx) => {
      const th = document.createElement('th');
      th.textContent = col.key === 'elo' ? eloHeader(col.label) : col.label;
      th.className = col.cls || '';
      th.style.position = 'relative';
      if (col.key === sortCol) {
        th.classList.add(sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
      }
      if (col.key !== 'rank') {
        th.addEventListener('click', () => {
          const next = getNextStatisticsSortState(sortCol, sortDir, col.key);
          sortCol = next.sortCol;
          sortDir = next.sortDir;
          hasUserSelectedSort = true;
          render();
        });
      }

      // Resize handle
      const handle = document.createElement('div');
      handle.className = 'col-resize-handle';
      handle.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        // Auto-fit: measure all cells in this column
        const thStyle = getComputedStyle(th);
        const thFont = `${thStyle.fontWeight} ${thStyle.fontSize} ${thStyle.fontFamily}`;
        const firstTd = tbody.querySelector('tr td:nth-child(' + (colIdx + 1) + ')');
        const tdFont = firstTd ? (() => { const s = getComputedStyle(firstTd); return `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; })() : thFont;

        let maxW = measureTextWidth(th.childNodes[0]?.textContent || col.label, thFont) + 14;
        tbody.querySelectorAll('tr').forEach(tr => {
          const td = tr.children[colIdx];
          if (td) {
            const w = measureTextWidth(td.textContent, tdFont) + 10;
            if (w > maxW) maxW = w;
          }
        });
        colEls[colIdx].style.width = Math.ceil(maxW) + 'px';
      });
      handle.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const startX = e.clientX;
        const startW = colEls[colIdx].offsetWidth || th.offsetWidth;
        function onMove(e) {
          const newW = Math.max(18, startW + e.clientX - startX);
          colEls[colIdx].style.width = newW + 'px';
        }
        function onUp() {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        }
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
      th.appendChild(handle);

      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // tbody
    const tbody = document.createElement('tbody');
    rows.forEach(row => {
      const tr = document.createElement('tr');
      columns.forEach(col => {
        const td = document.createElement('td');
        td.className = col.cls || '';
        
        if (col.key === 'rank') {
          const rank = row[col.key];
          td.textContent = rank;
          if (rank === 1) td.classList.add('rank-class-gold');
          else if (rank === 2) td.classList.add('rank-class-silver');
          else if (rank === 3) td.classList.add('rank-class-bronze');
        } else if (col.key === 'name') {
          td.textContent = row[col.key];
          if (onPlayerClick) {
            td.style.cursor = 'pointer';
            td.addEventListener('click', () => onPlayerClick(row.name));
          }
        } else if (col.key === 'wl') {
          td.textContent = `${row.wins}/${row[col.key]}`;
        } else if (col.key === 'points') {
          td.textContent = Math.round(row[col.key]);
        } else if (col.key === 'average') {
          td.textContent = typeof row[col.key] === 'number' ? row[col.key].toFixed(1) : row[col.key];
        } else if (col.key === 'winRate') {
          const winRate = row[col.key];
          td.textContent = winRate.toFixed(1) + '%';
          if (winRate >= 75) td.classList.add('win-excellent');
          else if (winRate < 35) td.classList.add('win-poor');
          else td.classList.add('win-moderate');
        } else if (col.key === 'elo') {
          td.textContent = eloText(row);
        } else if (col.key === 'eloChange') {
          if (row[col.key] == null) {
            td.textContent = '—';
          } else {
            const val = row[col.key];
            const rounded = Math.round(val * 10) / 10;
            const changeIcon = rounded > 0 ? '▲' : rounded < 0 ? '▼' : '–';
            const changeText = rounded !== 0 ? Math.abs(rounded).toFixed(1) : '';
            td.textContent = changeIcon + changeText;
            if (rounded > 0) td.style.color = 'var(--color-success, #22c55e)';
            else if (rounded < 0) td.style.color = 'var(--color-danger, #ef4444)';
          }
          appendAltEloDeltas(td, row);
        } else {
          td.textContent = row[col.key] ?? '';
        }
        
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrapper.appendChild(table);
    container.appendChild(wrapper);
  }

  render();
}

// ─── Player Profile Dialog ───

export function showPlayerProfile(playerName) {
  const overlay = document.createElement('div');
  overlay.className = 'dialog-overlay active';

  const dialog = document.createElement('div');
  dialog.className = 'dialog';

  // Header
  const header = document.createElement('div');
  header.className = 'dialog-header';
  header.innerHTML = `
    <h2 style="font-size:var(--font-size-lg);font-weight:var(--font-weight-semibold)">${playerName}</h2>
    <button class="btn btn-ghost btn-sm dialog-close">✕</button>
  `;
  dialog.appendChild(header);

  // Tabs
  const tabsEl = document.createElement('div');
  tabsEl.className = 'tabs';
  const tabItems = ['Overview', 'Head-to-Head', 'Partners'];
  let activeTab = 'Overview';
  let summaryData = null;

  function renderTabs() {
    tabsEl.innerHTML = '';
    tabItems.forEach(name => {
      const t = document.createElement('button');
      t.className = 'tab' + (activeTab === name ? ' active' : '');
      t.textContent = name;
      t.addEventListener('click', () => { activeTab = name; renderTabs(); renderBody(); });
      tabsEl.appendChild(t);
    });
  }

  dialog.appendChild(tabsEl);

  // Body
  const body = document.createElement('div');
  body.className = 'dialog-body';
  dialog.appendChild(body);

  function renderBody() {
    body.innerHTML = '';
    if (!summaryData) return;
    if (activeTab === 'Overview') {
      renderOverview(body, summaryData);
    } else if (activeTab === 'Head-to-Head') {
      renderH2H(body, summaryData.opponents);
    } else {
      renderPartners(body, summaryData.partners);
    }
  }

  function renderOverview(el, s) {
    const grid = document.createElement('div');
    grid.className = 'home-quick-stats';
    const totalGames = s.totalWins + s.totalLosses;
    const winRate = totalGames > 0 ? s.totalWins / totalGames : 0;
    const avgPoints = totalGames > 0 ? s.totalPoints / totalGames : 0;
    const stats = [
      { label: 'Tournaments', value: s.totalTournaments },
      { label: 'Total Games', value: totalGames },
      { label: 'Wins', value: s.totalWins },
      { label: 'Losses', value: s.totalLosses },
      { label: 'Win Rate', value: (winRate * 100).toFixed(1) + '%' },
      { label: 'Avg Points', value: avgPoints.toFixed(1) },
      { label: 'Tight Wins', value: s.tightWins ?? 0 },
      { label: 'Solid Wins', value: s.solidWins ?? 0 },
      { label: 'Dominant Wins', value: s.dominatingWins ?? 0 },
      { label: 'Total Points', value: s.totalPoints ?? 0 },
      { label: '🥇 1st Place', value: s.firstPlaceFinishes ?? 0 },
      { label: '🥈 2nd Place', value: s.secondPlaceFinishes ?? 0 },
      { label: '🥉 3rd Place', value: s.thirdPlaceFinishes ?? 0 },
    ];
    stats.forEach(({ label, value }) => {
      const card = document.createElement('div');
      card.className = 'quick-stat-card';
      card.innerHTML = `<div class="stat-value">${value}</div><div class="stat-label">${label}</div>`;
      grid.appendChild(card);
    });
    el.appendChild(grid);
  }

  let h2hSort = { col: 'gamesPlayed', dir: 'desc' };
  let partnerSort = { col: 'gamesPlayed', dir: 'desc' };

  function nextProfileSort(current, key) {
    if (current.col === key) return { col: key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
    return { col: key, dir: key.endsWith('Name') ? 'asc' : 'desc' };
  }

  function buildProfileTable(data, columns, sortState, onSort) {
    const wrapper = document.createElement('div');
    wrapper.className = 'data-table';
    const t = document.createElement('table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    columns.forEach(col => {
      const th = document.createElement('th');
      th.className = col.cls || '';
      th.textContent = col.key === 'elo' ? eloHeader(col.label) : col.label;
      if (col.sortable === false) { hr.appendChild(th); return; }
      if (sortState.col === col.key) th.classList.add(sortState.dir === 'asc' ? 'sort-asc' : 'sort-desc');
      th.addEventListener('click', () => onSort(col.key));
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    t.appendChild(thead);
    const tb = document.createElement('tbody');
    data.forEach(row => {
      const tr = document.createElement('tr');
      columns.forEach(col => {
        const td = document.createElement('td');
        td.className = col.cls || '';
        if (col.render) {
          td.innerHTML = col.render(row);
        } else {
          td.textContent = col.fmt ? col.fmt(row[col.key]) : (row[col.key] ?? '');
        }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    wrapper.appendChild(t);
    return wrapper;
  }


  function renderH2H(el, opps) {
    if (!opps || opps.length === 0) { el.innerHTML = '<p class="text-secondary">No data</p>'; return; }
    const sorted = [...opps].sort((a, b) => {
      const av = a[h2hSort.col], bv = b[h2hSort.col];
      if (typeof av === 'string') return h2hSort.dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      return h2hSort.dir === 'asc' ? av - bv : bv - av;
    });
    const cols = [
      { key: 'opponentName', label: 'Opponent', cls: '' },
      { key: 'gamesPlayed', label: 'Games', cls: 'num-cell' },
      { key: 'wins', label: 'W', cls: 'num-cell' },
      { key: 'losses', label: 'L', cls: 'num-cell' },
      { key: 'winRate', label: 'Win%', cls: 'num-cell', fmt: v => (v ?? 0).toFixed(1) + '%' },
      { key: 'recentResults', label: 'Last 3', cls: 'recent-cell', sortable: false, render: row => formatRecentResults(row.recentResults) },
    ];
    el.appendChild(buildProfileTable(sorted, cols, h2hSort, key => {
      h2hSort = nextProfileSort(h2hSort, key);
      renderBody();
    }));
  }

  function renderPartners(el, parts) {
    if (!parts || parts.length === 0) { el.innerHTML = '<p class="text-secondary">No data</p>'; return; }
    const sorted = [...parts].sort((a, b) => {
      const av = a[partnerSort.col], bv = b[partnerSort.col];
      if (typeof av === 'string') return partnerSort.dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      return partnerSort.dir === 'asc' ? av - bv : bv - av;
    });
    const cols = [
      { key: 'partnerName', label: 'Partner', cls: '' },
      { key: 'gamesPlayed', label: 'Games', cls: 'num-cell' },
      { key: 'wins', label: 'W', cls: 'num-cell' },
      { key: 'losses', label: 'L', cls: 'num-cell' },
      { key: 'averagePointsPerGame', label: 'Avg Pts', cls: 'num-cell', fmt: v => (v ?? 0).toFixed(1) },
      { key: 'recentResults', label: 'Last 3', cls: 'recent-cell', sortable: false, render: row => formatRecentResults(row.recentResults) },
    ];
    el.appendChild(buildProfileTable(sorted, cols, partnerSort, key => {
      partnerSort = nextProfileSort(partnerSort, key);
      renderBody();
    }));
  }

  // Close handlers
  header.querySelector('.dialog-close').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  // Show spinner immediately, then fetch summary
  renderTabs();
  body.innerHTML = '<p class="text-center mt-lg">⏳ Loading…</p>';

  overlay.appendChild(dialog);
  document.body.appendChild(overlay);

  import('../services/backend.js').then(({ readPlayerSummary }) =>
    readPlayerSummary(playerName)
  ).then(data => {
    summaryData = data;
    renderBody();
  }).catch(() => {
    body.innerHTML = '<p class="text-secondary text-center mt-lg">Failed to load summary.</p>';
  });
}

// ─── Shared ELO helpers (used by both statistics page and tournament leaderboard) ───

export function attachEloFromSummary(stats, mode, targetDate) {
  const summary = Store.getPlayersSummary();
  if (summary.length === 0) return;
  const summaryMap = {};
  for (const p of summary) summaryMap[p.name] = p;
  for (const stat of stats) {
    const p = summaryMap[stat.name];
    if (!p) continue;
    stat.elo = p.elo;
    if (!targetDate || !p.eloDate || p.eloDate === targetDate) {
      Object.assign(stat, mode === 'alltime' ? altEloSinceStart(p) : altEloStats(p));
    }
    if (mode === 'alltime') {
      stat.eloChange = Math.round((p.elo - 1000) * 100) / 100;
    } else {
      stat.eloChange = Math.round(((p.elo ?? 1000) - (p.previousElo ?? 1000)) * 100) / 100;
    }
  }
}

export function attachEloFromSnapshots(stats, eloMap, scoreOnly = false) {
  for (const stat of stats) {
    const data = eloMap[stat.name];
    if (scoreOnly) {
      Object.assign(stat, { ...altEloStats(data), ...altEloStats(stat) });
      continue;
    }
    if (data) {
      stat.elo = data.elo;
      stat.eloChange = data.eloChange;
      Object.assign(stat, altEloStats(data));
    } else {
      stat.elo = null;
      stat.eloChange = null;
    }
  }
}

export async function attachEloFromPlayerHistoryFiles(stats, targetDate, scoreOnly = false) {
  const summary = Store.getPlayersSummary();
  if (!summary.length) return;

  const playerIdMap = {};
  for (const p of summary) {
    if (p.id && p.name) playerIdMap[p.name] = p.id;
  }

  const playerIds = stats.map(s => playerIdMap[s.name]).filter(Boolean);
  if (!playerIds.length) return;

  try {
    const { pullEloHistoryForPlayerIds, getCachedEloHistoryForPlayerIds } = await import('../services/backend.js');
    await pullEloHistoryForPlayerIds(playerIds);
    const files = getCachedEloHistoryForPlayerIds(playerIds);

    const eloAtDate = {};
    for (const file of files) {
      if (!file.playerName || !Array.isArray(file.points)) continue;
      const point = file.points.find(p => p.date === targetDate);
      if (point) {
        eloAtDate[file.playerName] = { elo: point.elo, eloChange: point.delta ?? null, ...altEloStats(point) };
      }
    }

    for (const stat of stats) {
      const data = eloAtDate[stat.name];
      if (data && !scoreOnly) {
        stat.elo = data.elo;
        stat.eloChange = data.eloChange;
      }
      if (data) Object.assign(stat, { ...altEloStats(data), ...altEloStats(stat) });
    }
  } catch { /* no-op: fallback handles it */ }
}

export function attachEloFromEmbeddedMatchData(stats, matches, targetDate) {
  const { players: embeddedPlayers } = getEloFromEmbeddedMatches(matches, targetDate);
  for (const stat of stats) {
    if (stat.elo != null) continue;
    const rounds = embeddedPlayers[stat.name];
    if (rounds && rounds.length > 0) {
      stat.elo = rounds[rounds.length - 1].elo;
    }
  }
}

export async function renderDayStatsInto(container, matches, targetDate, isLatest, onPlayerClick = null) {
  const stats = calculatePlayerStatistics(matches);
  container.innerHTML = '';
  if (!stats.length) {
    container.innerHTML = '<p class="text-secondary text-center mt-lg">No data for this filter</p>';
    return;
  }

  if (isLatest) {
    attachEloFromSummary(stats, 'latest', targetDate);
  }

  const needsElo = stats.some(s => s.elo == null);
  const needsAltElo = ALT_ELO_TRACKS.map(track => altEloKeys(track).elo)
    .some(key => Store.getPlayersSummary().some(p => p[key] != null) && stats.some(s => s[key] == null));
  if (needsElo || needsAltElo) {
    if (Store.isMatchesFullyLoaded()) {
      const freshMatches = Store.getMatches();
      if (freshMatches.length > 0) {
        const { snapshots } = getEloSnapshots(freshMatches);
        const eloMap = withAltEloProjection(getEloForDate(snapshots, targetDate), freshMatches, getEloForDate, targetDate);
        attachEloFromSnapshots(stats, eloMap, !needsElo);
      }
    } else {
      container.innerHTML = '<p class="text-center mt-lg">🎾 Loading…</p>';
      await attachEloFromPlayerHistoryFiles(stats, targetDate, !needsElo);
      if (stats.some(s => s.elo == null)) {
        attachEloFromEmbeddedMatchData(stats, matches, targetDate);
      }
    }
  }

  renderSortableTable(container, stats, onPlayerClick);
}

// ─── Main Render ───

export function renderStatistics(container, params = {}) {
  container.innerHTML = '';

  // Header
  const header = document.createElement('div');
  header.className = 'page-header';
  header.innerHTML = '<h1>Statistics</h1>';
  container.appendChild(header);

  const content = document.createElement('div');
  content.className = 'page-content';
  content.style.paddingLeft = '0';
  content.style.paddingRight = '0';
  container.appendChild(content);

  const allMatches = Store.getMatches();
  const overviewMonths = Store.getMonthlyOverviewMonths();
  const hasSummaryData = overviewMonths.length > 0;
  const storedDates = Store.getTournamentDates();
  const tournamentDates = storedDates.length > 0 ? [...storedDates].sort() : getUniqueDates(allMatches);

  // Derive months from local match dates when no overview months synced
  const localMonths = !hasSummaryData
    ? [...new Set(allMatches.map(m => m.date?.slice(0, 7)).filter(Boolean))].sort()
    : [];
  // Prefer all months derived from tournament_dates so the dropdown always shows
  // every available month even before their overviews are fetched from GitHub.
  const allTournamentMonths = [...new Set(tournamentDates.map(d => d.slice(0, 7)))].sort();
  const availableMonths = allTournamentMonths.length > 0
    ? allTournamentMonths
    : overviewMonths.length > 0 ? overviewMonths : localMonths;

  if (!allMatches.length && !hasSummaryData && tournamentDates.length === 0) {
    content.innerHTML = `<div class="empty-state">
      <div class="empty-state-icon">📊</div>
      <div class="empty-state-text">No statistics yet</div>
      <p class="text-secondary text-sm">Play some tournaments to see stats</p>
    </div>`;
    return;
  }

  const dates = tournamentDates;
  const latestDate = getLatestCompleteTournamentDate();

  const LS_KEY = 'stats_active_filter';
  const savedFilter = localStorage.getItem(LS_KEY);
  let activeFilter = savedFilter || 'latest';

  // ─── Tabs ───
  const tabsEl = document.createElement('div');
  tabsEl.className = 'tabs';
  tabsEl.style.padding = '0 var(--space-md)';
  tabsEl.style.marginBottom = 'var(--space-md)';
  content.appendChild(tabsEl);

  const statsPanel = document.createElement('div');
  const attendancePanel = document.createElement('div');
  attendancePanel.style.padding = '0 var(--space-md)';
  content.appendChild(statsPanel);
  content.appendChild(attendancePanel);

  // Filter bar
  const filterBar = document.createElement('div');
  filterBar.className = 'stats-filter-bar';
  filterBar.style.padding = '0 var(--space-md) var(--space-xs)';
  statsPanel.appendChild(filterBar);

  // Table container
  const tableContainer = document.createElement('div');
  tableContainer.className = 'mt-md';
  tableContainer.style.padding = '0 2px';
  statsPanel.appendChild(tableContainer);

  const attendanceCtl = renderAttendanceSection(attendancePanel);

  const TABS = [
    { label: 'Statistics', panel: statsPanel },
    { label: 'Attendance', panel: attendancePanel },
  ];
  const TAB_LS = 'stats_active_tab';
  let activeStatsTab = localStorage.getItem(TAB_LS) || 'Statistics';
  if (!TABS.some(t => t.label === activeStatsTab)) activeStatsTab = 'Statistics';

  function renderStatsTabs() {
    tabsEl.innerHTML = '';
    TABS.forEach(({ label, panel }) => {
      const t = document.createElement('button');
      t.className = 'tab' + (activeStatsTab === label ? ' active' : '');
      t.style.flex = '1';
      t.style.justifyContent = 'center';
      t.textContent = label;
      t.addEventListener('click', () => {
        activeStatsTab = label;
        localStorage.setItem(TAB_LS, label);
        renderStatsTabs();
      });
      tabsEl.appendChild(t);
      panel.style.display = activeStatsTab === label ? '' : 'none';
    });
    if (activeStatsTab === 'Attendance') attendanceCtl.redrawChart();
  }
  renderStatsTabs();

  function renderFilterBar() {
    filterBar.innerHTML = '';

    const filters = [
      { id: 'all', label: 'All Time' },
      { id: 'latest', label: 'Latest' },
    ];

    filters.forEach(f => {
      const chip = document.createElement('button');
      chip.className = 'chip' + (activeFilter === f.id ? ' selected' : '');
      chip.textContent = f.label;
      chip.addEventListener('click', () => { activeFilter = f.id; localStorage.setItem(LS_KEY, activeFilter); renderFilterBar(); renderTable(); });
      filterBar.appendChild(chip);
    });

    // Month picker (from overviews or local match dates)
    if (availableMonths.length > 1) {
      const monthSelect = document.createElement('select');
      monthSelect.style.cssText = 'flex:1;min-width:0;padding:var(--space-xs) var(--space-sm);font-size:var(--font-size-xs);border-radius:var(--radius-full);';
      const defaultOpt = document.createElement('option');
      defaultOpt.value = '';
      defaultOpt.textContent = 'Pick month…';
      defaultOpt.disabled = true;
      defaultOpt.selected = !/^\d{4}-\d{2}$/.test(activeFilter);
      monthSelect.appendChild(defaultOpt);
      [...availableMonths].reverse().forEach(ym => {
        const opt = document.createElement('option');
        opt.value = ym;
        opt.textContent = formatMonth(ym);
        if (activeFilter === ym) opt.selected = true;
        monthSelect.appendChild(opt);
      });
      monthSelect.addEventListener('change', () => { activeFilter = monthSelect.value; localStorage.setItem(LS_KEY, activeFilter); renderFilterBar(); renderTable(); });
      filterBar.appendChild(monthSelect);
    }

    // Per-tournament date selector
    if (dates.length > 1) {
      const select = document.createElement('select');
      select.style.cssText = 'flex:1;min-width:0;padding:var(--space-xs) var(--space-sm);font-size:var(--font-size-xs);border-radius:var(--radius-full);';
      const defaultOpt = document.createElement('option');
      defaultOpt.value = '';
      defaultOpt.textContent = 'Pick date…';
      defaultOpt.disabled = true;
      defaultOpt.selected = !dates.includes(activeFilter);
      select.appendChild(defaultOpt);
      [...dates].reverse().forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = formatDate(d);
        if (activeFilter === d) opt.selected = true;
        select.appendChild(opt);
      });
      select.addEventListener('change', () => { activeFilter = select.value; localStorage.setItem(LS_KEY, activeFilter); renderFilterBar(); renderTable(); });
      filterBar.appendChild(select);
    }
  }

  async function renderTable() {
    // "All Time" — use players.json (players_summary); fall back to local match calculation only
    if (activeFilter === 'all') {
      const summary = Store.getPlayersSummary();
      if (summary.length > 0 && summary[0].wins != null) {
        const stats = summary.map((p, i) => {
          const totalMatches = (p.wins || 0) + (p.losses || 0);
          return {
            rank: i + 1,
            name: p.name,
            wins: p.wins || 0,
            losses: p.losses || 0,
            points: p.points || 0,
            wl: totalMatches,
            average: p.average || 0,
            winRate: totalMatches > 0 ? Math.round((p.wins / totalMatches) * 100 * 100) / 100 : 0,
            elo: p.elo,
            ...altEloSinceStart(p),
            eloChange: Math.round(((p.elo ?? 1000) - 1000) * 100) / 100,
            change: 0,
            tightWins: 0,
            solidWins: 0,
            dominatingWins: 0,
          };
        });
        tableContainer.innerHTML = '';
        if (!stats.length) {
          tableContainer.innerHTML = '<p class="text-secondary text-center mt-lg">No data for this filter</p>';
          return;
        }
        renderSortableTable(tableContainer, stats, name => showPlayerProfile(name));
        return;
      }
      // Fallback: no players.json data — calculate from local matches
      const stats = calculatePlayerStatistics(allMatches);
      tableContainer.innerHTML = '';
      if (!stats.length) {
        tableContainer.innerHTML = '<p class="text-secondary text-center mt-lg">No data for this filter</p>';
        return;
      }
      const { rankings } = calculateAllEloRankings(allMatches);
      const altSnapshots = Store.isMatchesFullyLoaded() ? getAvailableAltEloSnapshots(allMatches) : null;
      const eloMap = {};
      rankings.forEach(r => {
        eloMap[r.name] = { elo: r.elo, eloChange: Math.round((r.elo - 1000) * 100) / 100,
          ...latestAltEloStats(altSnapshots, r.name) };
      });
      attachEloFromSnapshots(stats, eloMap);
      renderSortableTable(tableContainer, stats, name => showPlayerProfile(name));
      return;
    }

    // Monthly overview — lazy-fetch this month if needed
    if (/^\d{4}-\d{2}$/.test(activeFilter)) {
      // Derive previous month string for ELO delta
      const [y, mo] = activeFilter.split('-').map(Number);
      const prevMonth = mo === 1
        ? `${y - 1}-12`
        : `${y}-${String(mo - 1).padStart(2, '0')}`;
      if (Store.getSupabaseConfig()) {
        tableContainer.innerHTML = '<p class="text-center mt-lg">⏳ Loading…</p>';
        try {
          const { pullMonthlyOverview } = await import('../services/backend.js');
          await Promise.all([
            pullMonthlyOverview(activeFilter),
            pullMonthlyOverview(prevMonth),
          ]);
        } catch { /* continue with cached data */ }
      }
      const overview = Store.getMonthlyOverview(activeFilter);
      let stats;
      if (overview.length > 0) {
        const prevOverview = Store.getMonthlyOverview(prevMonth);
        stats = overviewToStats(overview, prevOverview);
      } else {
        // Fall back to computing stats from local matches for this month
        const monthMatches = allMatches.filter(m => m.date?.startsWith(activeFilter));
        stats = calculatePlayerStatistics(monthMatches);
        // Attach ELO from snapshots for the fallback path
        const availableMatches = Store.getMatches();
        if (availableMatches.length > 0) {
          const { snapshots } = getEloSnapshots(availableMatches);
          const eloMap = withAltEloProjection(getEloForMonth(snapshots, activeFilter),
            Store.isMatchesFullyLoaded() ? availableMatches : null, getEloForMonth, activeFilter);
          attachEloFromSnapshots(stats, eloMap);
        }
      }
      tableContainer.innerHTML = '';
      if (!stats.length) {
        tableContainer.innerHTML = '<p class="text-secondary text-center mt-lg">No data for this month</p>';
        return;
      }
      renderSortableTable(tableContainer, stats, name => showPlayerProfile(name));
      return;
    }

    // Per-date: "latest" or specific date — load on demand
    const targetDate = activeFilter === 'latest' ? latestDate : activeFilter;
    if (!targetDate) {
      tableContainer.innerHTML = '<p class="text-secondary text-center mt-lg">No data available</p>';
      return;
    }

    const isLatest = activeFilter === 'latest';

    // Check locally cached matches first
    let dayMatches = allMatches.filter(m => m.date === targetDate);
    if (dayMatches.length > 0) {
      await renderDayStatsInto(tableContainer, dayMatches, targetDate, isLatest, name => showPlayerProfile(name));
      return;
    }

    // Try loading from GitHub
    if (Store.getSupabaseConfig()) {
      tableContainer.innerHTML = '<p class="text-center mt-lg">⏳ Loading…</p>';
      import('../services/backend.js').then(({ ensureDayMatchesLoaded }) =>
        ensureDayMatchesLoaded(targetDate)
      ).then(async matches => {
        if (matches.length > 0) {
          await renderDayStatsInto(tableContainer, matches, targetDate, isLatest, name => showPlayerProfile(name));
        } else {
          tableContainer.innerHTML = '<p class="text-secondary text-center mt-lg">No data for this date</p>';
        }
      }).catch(() => {
        tableContainer.innerHTML = '<p class="text-secondary text-center mt-lg">Failed to load data</p>';
      });
    } else {
      tableContainer.innerHTML = '<p class="text-secondary text-center mt-lg">No data for this filter</p>';
    }
  }

  renderFilterBar();
  renderTable();
}

// ─── Attendance Bar Chart + Table ───
function renderAttendanceSection(panel) {
  const ATT_LS = 'stats_attendance_filter';
  const PREFS_LS = 'stats-attendance-prefs';
  let attFilter = localStorage.getItem(ATT_LS) || '30';
  let lastResult = [];
  let lastRaw = {};
  let lastToday = new Date();

  function loadAttPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_LS) || '{}'); } catch { return {}; }
  }
  function saveAttPrefs(p) {
    try { localStorage.setItem(PREFS_LS, JSON.stringify(p)); } catch { /* ignore */ }
  }

  const attFilterBar = document.createElement('div');
  attFilterBar.className = 'stats-filter-bar';
  attFilterBar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;padding:var(--space-sm) 0;justify-content:center;';
  panel.appendChild(attFilterBar);

  const FILTERS = [
    { id: 'latest', label: 'Current' },
    { id: '30', label: '30' },
    { id: '60', label: '60' },
    { id: '90', label: '90' },
    { id: '120', label: '120' },
  ];

  // Chart expanded by default, table collapsed by default.
  function buildCollapsible(title, storageKey, defaultCollapsed, onToggle) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'margin-bottom:var(--space-lg);';

    const header = document.createElement('div');
    header.className = 'elo-section-header elo-section-header--collapsible';
    header.style.cssText = 'cursor:pointer;user-select:none;';
    const chevron = document.createElement('span');
    chevron.className = 'elo-section-chevron';
    const titleEl = document.createElement('span');
    titleEl.className = 'elo-section-title';
    titleEl.textContent = title;
    const titleRow = document.createElement('div');
    titleRow.style.cssText = 'display:flex;align-items:center;gap:6px;';
    titleRow.appendChild(chevron);
    titleRow.appendChild(titleEl);
    header.appendChild(titleRow);
    wrap.appendChild(header);

    const body = document.createElement('div');
    body.className = 'elo-section-body';
    wrap.appendChild(body);

    const stored = loadAttPrefs()[storageKey + '-collapsed'];
    let collapsed = typeof stored === 'boolean' ? stored : defaultCollapsed;
    function apply() {
      chevron.textContent = collapsed ? '▶' : '▼';
      chevron.style.color = collapsed ? 'var(--color-primary)' : '';
      body.style.display = collapsed ? 'none' : '';
    }
    apply();
    header.addEventListener('click', () => {
      collapsed = !collapsed;
      apply();
      const p = loadAttPrefs();
      p[storageKey + '-collapsed'] = collapsed;
      saveAttPrefs(p);
      if (onToggle) onToggle(collapsed);
    });
    return { wrap, body, isCollapsed: () => collapsed };
  }

  const chartC = buildCollapsible('Attendance', 'attendance-chart', false, collapsed => {
    if (!collapsed) renderChart(lastResult);
  });
  const tableC = buildCollapsible('Attendance Table', 'attendance-table', true);

  const chartBox = document.createElement('div');
  chartBox.className = 'chart-container-bleed';
  const canvas = document.createElement('canvas');
  canvas.className = 'chart-canvas';
  canvas.style.width = '100%';
  canvas.style.height = '240px';
  chartBox.appendChild(canvas);
  chartC.body.appendChild(chartBox);

  const tableBox = document.createElement('div');
  tableBox.className = 'data-table';
  tableC.body.appendChild(tableBox);

  panel.appendChild(chartC.wrap);
  panel.appendChild(tableC.wrap);

  function renderChips() {
    attFilterBar.innerHTML = '';
    for (const f of FILTERS) {
      const chip = document.createElement('button');
      chip.className = 'chip' + (f.id === attFilter ? ' selected' : '');
      chip.textContent = f.label;
      chip.addEventListener('click', () => {
        attFilter = f.id;
        localStorage.setItem(ATT_LS, attFilter);
        renderChips();
        loadAndRender();
      });
      attFilterBar.appendChild(chip);
    }
  }

  function renderChart(result) {
    const items = result.map(r => ({ label: r.name, value: r.attendance, color: 'hsl(210, 75%, 52%)' }));
    drawBarChart(canvas, items);
  }

  function renderTableRows(result) {
    tableBox.innerHTML = '';
    if (!result.length) {
      tableBox.innerHTML = '<p class="text-secondary text-center mt-md">No attendance data</p>';
      return;
    }
    const table = document.createElement('table');
    table.innerHTML = '<thead><tr><th>Name</th><th>Attendance</th></tr></thead>';
    const tbody = document.createElement('tbody');
    for (const r of result) {
      const tr = document.createElement('tr');
      tr.style.cursor = 'pointer';
      const tdName = document.createElement('td');
      tdName.textContent = r.name;
      const tdAtt = document.createElement('td');
      tdAtt.textContent = String(r.attendance);
      tr.appendChild(tdName);
      tr.appendChild(tdAtt);
      tr.addEventListener('click', () => showAttendanceDates(r.name));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tableBox.appendChild(table);
  }

  function showAttendanceDates(name) {
    const dates = getPlayerAttendanceDates(lastRaw, name, attFilter, lastToday, Store.getManualAttendance());

    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay active';
    const dialog = document.createElement('div');
    dialog.className = 'dialog';
    dialog.style.maxHeight = '60dvh';

    const rows = dates.map(d => {
      const [yyyy, mm, dd] = d.split('-');
      return `<div class="leaderboard-item" style="flex-direction:column;align-items:center;text-align:center;gap:2px;padding:var(--space-xs)">
        <span class="text-secondary text-xs">${yyyy}</span>
        <span class="leaderboard-name">${mm}-${dd}</span>
      </div>`;
    }).join('');

    dialog.innerHTML = `
      <div class="dialog-header">
        <h2 style="font-size:var(--font-size-lg);font-weight:var(--font-weight-semibold)">${name}</h2>
        <button class="btn btn-ghost btn-sm dialog-close">✕</button>
      </div>
      <div class="dialog-body">
        <p class="text-secondary text-sm mb-md">${dates.length} ${dates.length === 1 ? 'day' : 'days'} attended</p>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:var(--space-xs)">
          ${rows || '<p class="text-secondary text-center">No dates</p>'}
        </div>
      </div>
    `;

    dialog.querySelector('.dialog-close').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
  }

  async function loadAndRender() {
    const today = new Date();
    const months = getMonthsForAttendanceFilter(attFilter, today);
    const raw = {};
    let pull = null;
    try {
      ({ pullMonthlyOverviewRaw: pull } = await import('../services/backend.js'));
    } catch { pull = null; }
    const arrays = await Promise.all(months.map(ym =>
      pull ? pull(ym).catch(() => null) : null));
    months.forEach((ym, i) => {
      if (Array.isArray(arrays[i])) raw[ym] = arrays[i];
    });
    lastRaw = raw;
    lastToday = today;
    lastResult = computeAttendance(raw, attFilter, today, Store.getManualAttendance());
    renderChart(lastResult);
    renderTableRows(lastResult);
  }

  renderChips();
  loadAndRender();

  return { redrawChart: () => { if (!chartC.isCollapsed()) renderChart(lastResult); } };
}
