import { getMonthlyAttendance, getAttendanceStatistics, getParticipationRows, buildYearMatrix } from '../../services/attendance.js';
import { heatColor } from '../components/chart.js';
import { Store } from '../../store.js';
import { createVolunteeringPeriodFilter, filterVolunteering, watchVolunteering, volunteeringCount, fillVolunteeringCell } from '../../components/sit-out-volunteers.js';

// ─── Helpers ───

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function getInitialMonth(matches) {
  if (!matches.length) return { year: new Date().getFullYear(), month: new Date().getMonth() + 1 };
  const dates = matches.map(m => m.date).sort();
  const last = dates[dates.length - 1];
  const d = new Date(last + 'T00:00:00');
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function firstWeekday(year, month) {
  // 0=Mon...6=Sun
  const d = new Date(year, month - 1, 1).getDay();
  return (d + 6) % 7;
}

// ─── Calendar Renderer ───

function renderCalendar(el, year, month, monthData) {
  el.innerHTML = '';

  // Weekday headers
  const headerRow = document.createElement('div');
  headerRow.className = 'attendance-calendar';
  WEEKDAYS.forEach(w => {
    const cell = document.createElement('div');
    cell.style.cssText = 'font-size:var(--font-size-xs);font-weight:var(--font-weight-semibold);color:var(--text-secondary);text-align:center;padding:var(--space-xs);';
    cell.textContent = w;
    headerRow.appendChild(cell);
  });
  el.appendChild(headerRow);

  // Calendar grid
  const grid = document.createElement('div');
  grid.className = 'attendance-calendar';

  const totalDays = daysInMonth(year, month);
  const startDay = firstWeekday(year, month);

  // Build lookup: day number → { count, players }
  const lookup = {};
  const rows = Array.isArray(monthData) ? monthData : monthData?.days || [];
  rows.forEach((entry) => {
    const day = entry.day ?? Number(String(entry.date || '').slice(-2));
    if (!day) return;
    lookup[day] = {
      players: entry.players || [],
      count: entry.count ?? entry.playerCount ?? 0,
    };
  });

  // Leading empty cells
  for (let i = 0; i < startDay; i++) {
    const empty = document.createElement('div');
    empty.className = 'attendance-day';
    empty.style.border = 'none';
    empty.style.background = 'transparent';
    grid.appendChild(empty);
  }

  // Day cells
  for (let day = 1; day <= totalDays; day++) {
    const cell = document.createElement('div');
    cell.className = 'attendance-day';
    const info = lookup[day];
    if (info) {
      cell.classList.add('has-tournament');
      cell.style.cursor = 'pointer';
      cell.innerHTML = `
        <span class="attendance-day-number">${day}</span>
        <span class="attendance-day-count">${info.count} 🏸</span>
      `;
      cell.addEventListener('click', () => showDayPlayers(info.players, year, month, day));
    } else {
      cell.innerHTML = `<span class="attendance-day-number">${day}</span>`;
    }
    grid.appendChild(cell);
  }

  el.appendChild(grid);
}

function showDayPlayers(players, year, month, day) {
  if (!players || !players.length) return;

  const overlay = document.createElement('div');
  overlay.className = 'dialog-overlay active';

  const dialog = document.createElement('div');
  dialog.className = 'dialog';
  dialog.style.maxHeight = '60dvh';

  const dateStr = new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  dialog.innerHTML = `
    <div class="dialog-header">
      <h2 style="font-size:var(--font-size-lg);font-weight:var(--font-weight-semibold)">${dateStr}</h2>
      <button class="btn btn-ghost btn-sm dialog-close">✕</button>
    </div>
    <div class="dialog-body">
      <p class="text-secondary text-sm mb-md">${players.length} players attended</p>
      <div style="display:flex;flex-direction:column;gap:var(--space-xs)">
        ${players.map(p => `<div class="leaderboard-item"><span class="leaderboard-name">${p}</span></div>`).join('')}
      </div>
    </div>
  `;

  dialog.querySelector('.dialog-close').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
}

// ─── Stats Table ───

function renderStatsTable(el, allMatches) {
  const stats = getAttendanceStatistics(allMatches).map((row) => ({
    name: row.playerName,
    attended: row.attendanceCount,
    total: row.totalTournaments,
    rate: row.attendancePercentage / 100,
  }));
  el.innerHTML = '';

  if (!stats || !stats.length) {
    el.innerHTML = '<p class="text-secondary text-center mt-lg">No attendance data</p>';
    return;
  }

  const columns = [
    { key: 'rank', label: '#', cls: 'rank-cell' },
    { key: 'name', label: 'Player', cls: 'name-cell' },
    { key: 'attended', label: 'Attended', cls: 'num-cell' },
    { key: 'total', label: 'Total', cls: 'num-cell' },
    { key: 'rate', label: 'Attendance%', cls: 'num-cell' },
    { key: 'volunteering', label: 'Volunteering', cls: 'num-cell' },
  ];
  let allVolunteering = null;
  let volunteeringDays = 0;
  const wrapper = document.createElement('div');
  wrapper.className = 'data-table';
  el.append(createVolunteeringPeriodFilter((days) => {
    volunteeringDays = days;
    render();
  }), wrapper);

  let sortCol = 'attended';
  let sortDir = 'desc';

  function sortedData(volunteering) {
    const rows = stats.map((s, i) => ({ ...s, rank: i + 1, volunteering: volunteeringCount(volunteering, s.name) }));
    rows.sort((a, b) => {
      let av = a[sortCol], bv = b[sortCol];
      if (typeof av === 'string') av = av.toLowerCase();
      if (typeof bv === 'string') bv = bv.toLowerCase();
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    rows.forEach((r, i) => r.rank = i + 1);
    return rows;
  }

  function render() {
    const volunteering = filterVolunteering(allVolunteering, volunteeringDays);
    const rows = sortedData(volunteering);
    const table = document.createElement('table');

    const thead = document.createElement('thead');
    const hRow = document.createElement('tr');
    columns.forEach(col => {
      const th = document.createElement('th');
      th.textContent = col.label;
      th.className = col.cls || '';
      if (col.cls === 'num-cell') th.style.textAlign = 'center';
      if (col.key === sortCol) th.classList.add(sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
      if (col.key !== 'rank') {
        th.addEventListener('click', () => {
          if (sortCol === col.key) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
          else { sortCol = col.key; sortDir = col.key === 'name' ? 'asc' : 'desc'; }
          render();
        });
      }
      hRow.appendChild(th);
    });
    thead.appendChild(hRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    rows.forEach(row => {
      const tr = document.createElement('tr');
      columns.forEach(col => {
        const td = document.createElement('td');
        td.className = col.cls || '';
        if (col.cls === 'num-cell') td.style.textAlign = 'center';
        if (col.key === 'rate') {
          td.textContent = ((row.rate ?? 0) * 100).toFixed(1) + '%';
        } else if (col.key === 'volunteering') {
          fillVolunteeringCell(td, volunteering, row.name);
        } else {
          td.textContent = row[col.key] ?? '';
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrapper.replaceChildren(table);
  }

  watchVolunteering((state) => {
    if (!el.contains(wrapper)) return;
    allVolunteering = state;
    render();
  });
}

// ─── Main Render ───

export function renderAttendance(container, params = {}) {
  container.innerHTML = '';

  let allMatches = getParticipationRows();
  const init = getInitialMonth(allMatches);
  let currentYear = init.year;
  let currentMonth = init.month;

  // Header
  const header = document.createElement('div');
  header.className = 'page-header';
  header.innerHTML = `
    <h1>Attendance</h1>
  `;
  container.appendChild(header);

  const content = document.createElement('div');
  content.className = 'page-content';
  container.appendChild(content);

  const needsFullHistory = !!Store.getSupabaseConfig() && !Store.isParticipationComplete();
  if (!allMatches.length || needsFullHistory) {
    if (Store.getSupabaseConfig()) {
      content.innerHTML = `<div class="empty-state">
        <div class="empty-state-icon">⏳</div>
        <div class="empty-state-text">Loading match history…</div>
        <p class="text-secondary text-sm">This may take a moment</p>
      </div>`;

      import('../../services/backend.js').then(({ ensureParticipationLoaded }) =>
        ensureParticipationLoaded()
      ).then(() => {
        allMatches = getParticipationRows();
        const newInit = getInitialMonth(allMatches);
        currentYear = newInit.year;
        currentMonth = newInit.month;
        content.innerHTML = '';
        buildContent();
      }).catch(() => {
        content.innerHTML = `<div class="empty-state">
          <div class="empty-state-icon">❌</div>
          <div class="empty-state-text">Failed to load match history</div>
        </div>`;
      });
      return;
    }

    content.innerHTML = `<div class="empty-state">
      <div class="empty-state-icon">📅</div>
      <div class="empty-state-text">No attendance data</div>
      <p class="text-secondary text-sm">Play some tournaments first</p>
    </div>`;
    return;
  }

  buildContent();

  function buildContent() {
  content.classList.add('dash-grid');
  const mkPanel = (cls, title) => {
    const p = document.createElement('section');
    p.className = `panel ${cls}`;
    p.innerHTML = `<div class="panel-header"><span class="panel-title">${title}</span></div>`;
    const bodyEl = document.createElement('div');
    bodyEl.className = 'panel-body';
    p.appendChild(bodyEl);
    content.appendChild(p);
    return { p, bodyEl };
  };

  const cal = mkPanel('span-6', 'Calendar');
  const nav = document.createElement('div');
  nav.className = 'flex items-center gap-sm';
  nav.style.marginLeft = 'auto';
  cal.p.querySelector('.panel-header').appendChild(nav);
  const body = cal.bodyEl;

  const stats = mkPanel('span-6 attendance-stats', 'Statistics');
  const statsBody = stats.bodyEl;
  const year = mkPanel('span-12', 'Year overview');
  const yearBody = year.bodyEl;

  function renderNav() {
    nav.innerHTML = `
      <button class="btn btn-ghost btn-sm" data-dir="prev">◀</button>
      <span class="text-medium">${MONTHS[currentMonth - 1]} ${currentYear}</span>
      <button class="btn btn-ghost btn-sm" data-dir="next">▶</button>
    `;
    nav.querySelector('[data-dir="prev"]').addEventListener('click', () => {
      currentMonth--;
      if (currentMonth < 1) { currentMonth = 12; currentYear--; }
      renderContent();
    });
    nav.querySelector('[data-dir="next"]').addEventListener('click', () => {
      currentMonth++;
      if (currentMonth > 12) { currentMonth = 1; currentYear++; }
      renderContent();
    });
  }

  function renderBody() {
    body.innerHTML = '';
    const monthData = getMonthlyAttendance(currentYear, currentMonth);
    renderCalendar(body, currentYear, currentMonth, monthData);
  }

  function renderYear() {
    const m = buildYearMatrix(allMatches, currentYear);
    const max = Math.max(1, ...m.players.flatMap(p => p.months));
    const cell = (v) => v ? `<td style="background:${heatColor(50 + (v / max) * 50)}">${v}</td>` : '<td class="empty">·</td>';
    const yearOpts = (m.years.length ? m.years : [currentYear]).map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('');
    yearBody.innerHTML = `
      <div class="flex items-center gap-sm mb-sm">
        <select id="attendance-year" style="width:auto">${yearOpts}</select>
        <span class="text-xs text-secondary">sessions attended per month · click a month to open it in the calendar</span>
      </div>
      <div class="heatmap-wrap"><table class="heatmap year-matrix">
        <thead><tr><th></th>${MONTHS.map((mo, i) => `<th><button class="linklike" data-month="${i + 1}">${mo.slice(0, 3)}</button></th>`).join('')}<th>Total</th></tr>
        <tr class="text-secondary"><th class="text-xs">Sessions</th>${m.sessions.map(v => `<th class="text-xs">${v || ''}</th>`).join('')}<th class="text-xs">${m.sessions.reduce((a, b) => a + b, 0)}</th></tr></thead>
        <tbody>${m.players.map(p => `<tr><th><a href="#/players?p=${encodeURIComponent(p.name)}">${esc(p.name)}</a></th>${p.months.map(cell).join('')}<td><b>${p.total}</b></td></tr>`).join('')}</tbody>
      </table></div>`;
    yearBody.querySelector('#attendance-year').addEventListener('change', (e) => {
      currentYear = Number(e.target.value);
      renderContent();
    });
    yearBody.querySelectorAll('[data-month]').forEach(btn => btn.addEventListener('click', () => {
      currentMonth = Number(btn.dataset.month);
      renderContent();
    }));
  }

  function renderContent() {
    renderNav();
    renderBody();
    renderYear();
  }

  renderStatsTable(statsBody, allMatches);
  renderContent();
  } // end buildContent
}
