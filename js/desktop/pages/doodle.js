import {
  getDoodle as readDoodle, saveDoodle, deleteDoodle, getChangelog, getAllDatesInMonth,
  getSitOutDates, doodleCellActions, applyDoodleAction, diffSitOuts, applySitOutChanges,
} from '../../services/doodle.js';
import { buildMonthParticipation } from '../../services/attendance.js';
import { Store } from '../../store.js';
import { State } from '../../state.js';
import { showToast } from '../../components/toast.js';
import { calculateAllEloRankings } from '../../services/elo.js';
import { pushDoodleNow, cancelPendingSync, pullDoodleMonth, clearSessionTTL, pullMonthlyOverview } from '../../services/backend.js';
import { sendDoodleAlert } from '../../services/telegram.js';
import { openDoodleCellMenu, closeDoodleCellMenu } from '../../components/doodle-cell-menu.js';

const getDoodle = (year, month) => readDoodle(year, month, { allowAdminEdit: true });

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ─── Edit Session Management ───

class DoodleEditSession {
  constructor(yearMonth, currentUser) {
    this.yearMonth = yearMonth;
    this.currentUser = currentUser;
    this.currentEdits = {}; // playerName → Set of selected dates
    this.originalState = {}; // playerName → Set of original selected dates (snapshot)
    this.sitOutEdits = {}; // playerName → Set of staged sit-out dates
    this.originalSitOuts = {}; // playerName → Set of saved sit-out dates (snapshot)
    this.listeners = new Set();
    this.isSaving = false; // Prevent concurrent saves
    this._captureCurrentState();
  }

  _captureCurrentState() {
    const doodleData = getDoodle(parseInt(this.yearMonth.slice(0, 4)), parseInt(this.yearMonth.slice(5, 7)));
    if (doodleData) {
      doodleData.forEach(entry => {
        const selected = new Set();
        Object.entries(entry.selected).forEach(([date, isSelected]) => {
          if (isSelected) selected.add(date);
        });
        this.originalState[entry.name] = selected;
        this.currentEdits[entry.name] = new Set(selected); // clone
      });
    }
    this.originalSitOuts = getSitOutDates(this.yearMonth);
    this.sitOutEdits = {};
  }

  isDirty() {
    return [...Object.keys(this.currentEdits), ...Object.keys(this.sitOutEdits)]
      .some(player => this.hasChanges(player));
  }

  hasChanges(playerName) {
    const editedSet = this.getEffectiveSelection(playerName);
    const originalSet = this.originalState[playerName] || new Set();
    return editedSet.size !== originalSet.size
      || [...editedSet].some(date => !originalSet.has(date))
      || this.sitOutChanges(playerName).length > 0;
  }

  sitOutChanges(playerName) {
    return diffSitOuts(playerName, this.originalSitOuts[playerName], this.getSitOuts(playerName));
  }

  isPending(playerName, dateStr) {
    return this.getEffectiveSelection(playerName).has(dateStr) !== (this.originalState[playerName]?.has(dateStr) ?? false)
      || this.getSitOuts(playerName).has(dateStr) !== (this.originalSitOuts[playerName]?.has(dateStr) ?? false);
  }

  applyAction(playerName, dateStr, action) {
    if (!this.currentEdits[playerName]) {
      this.currentEdits[playerName] = new Set(this.originalState[playerName] || []);
    }
    if (!this.sitOutEdits[playerName]) {
      this.sitOutEdits[playerName] = new Set(this.originalSitOuts[playerName] || []);
    }
    applyDoodleAction(this.currentEdits[playerName], this.sitOutEdits[playerName], dateStr, action);
    this._notifyChange();
  }

  getEffectiveSelection(playerName) {
    return this.currentEdits[playerName] || new Set();
  }

  getSitOuts(playerName) {
    return this.sitOutEdits[playerName] || this.originalSitOuts[playerName] || new Set();
  }

  async save() {
    // Prevent concurrent saves
    if (this.isSaving) {
      console.warn('Save already in progress, ignoring duplicate save request');
      return false;
    }

    this.isSaving = true;
    this._notifyChange();

    try {
      const ym = this.yearMonth;
      const year = parseInt(ym.slice(0, 4));
      const month = parseInt(ym.slice(5, 7));

      // Re-pull so edits are applied on top of the current Supabase state.
      await pullDoodleMonth(ym);

      // Apply accumulated edits to the in-memory store (all in one batch)
      const pendingAlerts = [];
      for (const [playerName, editedSet] of Object.entries(this.currentEdits)) {
        if (!this.hasChanges(playerName)) continue;
        const selectedDates = [...editedSet].sort();
        const change = saveDoodle(playerName, year, month, selectedDates);
        if (change) pendingAlerts.push(change);
      }
      const sitOuts = Object.keys(this.sitOutEdits).flatMap(player => this.sitOutChanges(player));

      // Single batched write: availability, its changelog entries and sit-outs
      await pushDoodleNow(ym, pendingAlerts, sitOuts);
      applySitOutChanges(sitOuts);
      void Promise.allSettled(
        pendingAlerts.map(change =>
          sendDoodleAlert(
            change.playerName,
            change.yearMonth,
            change.selectedAdded || [],
            change.selectedRemoved || []
          ).catch(err => console.warn('[telegram] alert error:', err))
        )
      );
      cancelPendingSync();
      showToast('Doodle saved');
      return true;
    } catch (e) {
      console.error('Doodle save failed:', e);
      // Distinguish error types for better user feedback
      if (e.message?.includes('401') || e.message?.includes('403')) {
        showToast('Authentication failed — check your GitHub token');
      } else if (e.message?.includes('Network') || e.message?.includes('fetch')) {
        showToast('Network error — please check your connection and retry');
      } else {
        showToast('Save failed — please retry');
      }
      // Keep edit mode open so user can retry
      return false;
    } finally {
      this.isSaving = false;
      this._notifyChange();
    }
  }

  revert() {
    this.currentEdits = {};
    this.originalState = {};
    this._captureCurrentState();
    this._notifyChange();
    showToast('Changes cancelled');
  }

  _notifyChange() {
    this.listeners.forEach(fn => fn());
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

/** Build a name→ELO map, preferring pre-computed players_summary. */
function buildEloMap() {
  const summary = Store.getPlayersSummary();
  if (summary.length > 0) {
    const map = {};
    for (const p of summary) map[p.name] = p.elo;
    return map;
  }
  const { players } = calculateAllEloRankings(Store.getMatches());
  const map = {};
  for (const [name, data] of Object.entries(players)) map[name] = data.elo;
  return map;
}

// ─── Helpers ───

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function formatDay(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return { day: d.getDate(), weekday: WEEKDAY_LABELS[d.getDay()] };
}

// ─── Main Render ───

export function renderDoodle(container, params = {}) {
  container.innerHTML = '';

  const now = new Date();
  let currentYear = now.getFullYear();
  let currentMonth = now.getMonth() + 1;

  const currentUser = Store.getCurrentUser();
  let editSession = null;
  let unsavedChangesModal = null;

  // Header
  const header = document.createElement('div');
  header.className = 'page-header';
  header.innerHTML = `
    <h1>Doodle</h1>
    ${currentUser
      ? `<div class="user-selector">
           <div class="user-avatar">${currentUser.charAt(0).toUpperCase()}</div>
           <span class="text-sm text-medium">${currentUser}</span>
         </div>`
      : '<span class="text-sm text-secondary">No user selected</span>'}
  `;
  container.appendChild(header);

  const content = document.createElement('div');
  content.className = 'page-content';
  container.appendChild(content);

  let saveBarSaveBtn = null;
  let saveBarCancelBtn = null;
  let saveBarActive = false;

  if (!currentUser) {
    content.innerHTML = `<div class="empty-state">
      <div class="empty-state-icon">👤</div>
      <div class="empty-state-text">No user selected</div>
      <p class="text-secondary text-sm">Go to Settings to select your name</p>
    </div>`;
    return;
  }

  // Desktop layout: [my calendar + changelog] | [overall matrix + player overview]
  content.classList.add('dash-grid', 'doodle-desktop');
  const leftCol = document.createElement('div');
  leftCol.className = 'span-4 stack';
  const rightCol = document.createElement('div');
  rightCol.className = 'span-8 stack';
  content.appendChild(leftCol);
  content.appendChild(rightCol);
  const myPanel = document.createElement('section');
  myPanel.className = 'panel';
  myPanel.innerHTML = '<div class="panel-header"><span class="panel-title">My availability</span></div>';
  const myBody = document.createElement('div');
  myBody.className = 'panel-body';
  myPanel.appendChild(myBody);
  leftCol.appendChild(myPanel);

  // Month nav
  const nav = document.createElement('div');
  nav.className = 'flex items-center justify-between mb-md';
  myBody.appendChild(nav);

  // User calendar container
  const calContainer = document.createElement('div');
  calContainer.className = 'mt-sm';
  myBody.appendChild(calContainer);

  // Overall collapsible
  const overallDetails = document.createElement('details');
  overallDetails.className = 'doodle-overall panel';
  overallDetails.open = true;
  const overallSummary = document.createElement('summary');
  overallSummary.className = 'doodle-overall-summary';
  overallSummary.textContent = 'Overall availability';
  overallDetails.appendChild(overallSummary);
  const matrixContainer = document.createElement('div');
  matrixContainer.className = 'mt-sm';
  overallDetails.appendChild(matrixContainer);
  rightCol.appendChild(overallDetails);

  // Player Overview collapsible
  const playerOverviewDetails = document.createElement('details');
  playerOverviewDetails.className = 'doodle-overall panel';
  playerOverviewDetails.open = true;
  const playerOverviewSummary = document.createElement('summary');
  playerOverviewSummary.className = 'doodle-overall-summary';
  playerOverviewSummary.textContent = 'Player Overview';
  playerOverviewDetails.appendChild(playerOverviewSummary);
  const playerOverviewContainer = document.createElement('div');
  playerOverviewContainer.className = 'mt-sm';
  playerOverviewDetails.appendChild(playerOverviewContainer);
  rightCol.appendChild(playerOverviewDetails);

  // Fixed top save bar (non-blocking, appears when dirty)
  const saveBar = document.createElement('div');
  saveBar.id = 'doodle-save-bar';
  saveBar.style.cssText = 'display:none;position:fixed;bottom:24px;left:calc(50% + var(--sidebar-width) / 2);transform:translateX(-50%);z-index:1000;background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius-lg);padding:var(--space-sm) var(--space-md);align-items:center;justify-content:center;gap:var(--space-md);box-shadow:var(--shadow-lg);white-space:nowrap;';
  saveBar.innerHTML = `
    <button class="btn btn-danger" id="doodle-cancel-btn">Cancel</button>
    <button class="btn btn-success" id="doodle-save-btn">Save</button>
  `;
  document.body.appendChild(saveBar);

  // Changelog container
  const changelogSection = document.createElement('div');
  changelogSection.className = 'panel panel-body';
  leftCol.appendChild(changelogSection);

  function renderNav() {
    nav.innerHTML = `
      <button class="btn btn-ghost btn-sm" data-dir="prev">◀</button>
      <span class="text-medium">${MONTHS[currentMonth - 1]} ${currentYear}</span>
      <button class="btn btn-ghost btn-sm" data-dir="next">▶</button>
    `;
    nav.querySelector('[data-dir="prev"]').addEventListener('click', () => {
      if (editSession) { cleanupEditSession(); editSession = null; }
      currentMonth--;
      if (currentMonth < 1) { currentMonth = 12; currentYear--; }
      renderAll();
    });
    nav.querySelector('[data-dir="next"]').addEventListener('click', () => {
      if (editSession) { cleanupEditSession(); editSession = null; }
      currentMonth++;
      if (currentMonth > 12) { currentMonth = 1; currentYear++; }
      renderAll();
    });
  }

  function renderUserCalendar() {
    calContainer.innerHTML = '';

    const todayStr = new Date().toISOString().slice(0, 10);
    const doodleData = getDoodle(currentYear, currentMonth);

    // Build user's selected dates set - use edit session if active, otherwise use Store
    const userSelected = editSession
      ? new Set(editSession.getEffectiveSelection(currentUser))
      : new Set();
    const userSitOuts = editSession
      ? editSession.getSitOuts(currentUser)
      : getSitOutDates(`${currentYear}-${String(currentMonth).padStart(2, '0')}`)[currentUser] || new Set();
    if (!editSession && doodleData) {
      const entry = doodleData.find(e => e.name === currentUser);
      if (entry && entry.selected) {
        Object.keys(entry.selected).forEach(d => {
          if (entry.selected[d]) userSelected.add(d);
        });
      }
    }

    // Build calendar grid: find first day of month and total days
    const firstDay = new Date(currentYear, currentMonth - 1, 1).getDay(); // 0=Sun
    const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();

    // Weekday header
    const grid = document.createElement('div');
    grid.className = 'doodle-cal-grid';

    WEEKDAY_LABELS.forEach(label => {
      const hCell = document.createElement('div');
      hCell.className = 'doodle-cal-header';
      hCell.textContent = label;
      grid.appendChild(hCell);
    });

    // Empty cells before first day
    for (let i = 0; i < firstDay; i++) {
      const empty = document.createElement('div');
      empty.className = 'doodle-cal-cell doodle-cal-empty';
      grid.appendChild(empty);
    }

    // Day cells
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(currentYear, currentMonth - 1, d);
      const dow = date.getDay();
      const mm = String(currentMonth).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      const dateStr = `${currentYear}-${mm}-${dd}`;

      const isPlayable = dow === 2 || dow === 4; // Tue or Thu
      const isPast = dateStr < todayStr;
      const isSelected = userSelected.has(dateStr);

      const cell = document.createElement('div');
      cell.className = 'doodle-cal-cell'
        + (isPlayable ? ' playable' : ' inactive')
        + (isSelected ? ' selected' : '')
        + (isPast ? ' past' : '');

      // Mark as pending if in edit session but different from original
      if (editSession?.isPending(currentUser, dateStr)) {
        cell.classList.add('doodle-pending');
      }
      if (userSitOuts.has(dateStr)) {
        cell.classList.add('sit-out');
        cell.title = 'Volunteered to sit out';
      }

      cell.textContent = d;

      if (isPlayable && !isPast) {
        cell.addEventListener('click', () => handleCellClick(cell, currentUser, dateStr));
      }

      grid.appendChild(cell);
    }

    calContainer.appendChild(grid);
  }

  function renderMatrix() {
    matrixContainer.innerHTML = '';

    const isAdmin = Store.isAdministrator();
    const todayStr = new Date().toISOString().slice(0, 10);
    const doodleData = getDoodle(currentYear, currentMonth);
    const allDates = getAllDatesInMonth(currentYear, currentMonth);
    const visibleDates = allDates.filter(d => d >= todayStr);

    if (!visibleDates.length) {
      matrixContainer.innerHTML = '<p class="text-secondary text-center">No upcoming dates this month</p>';
      return;
    }

    // Collect players
    const savedSitOuts = getSitOutDates(`${currentYear}-${String(currentMonth).padStart(2, '0')}`);
    const allPlayerSet = new Set();
    if (currentUser) allPlayerSet.add(currentUser);
    if (isAdmin) Store.getMembers().forEach(name => allPlayerSet.add(name));
    if (doodleData) {
      doodleData.forEach(entry => { if (entry.name) allPlayerSet.add(entry.name); });
    }
    Object.keys(savedSitOuts).forEach(name => allPlayerSet.add(name));
    const allPlayers = [...allPlayerSet];
    const sitOutsFor = player => (editSession?.hasChanges(player)
      ? editSession.getSitOuts(player)
      : savedSitOuts[player]) || new Set();

    // Build selections lookup - use edit session if active
    const selections = {};
    allPlayers.forEach(p => { selections[p] = editSession ? new Set(editSession.getEffectiveSelection(p)) : new Set(); });
    if (!editSession && doodleData) {
      doodleData.forEach(entry => {
        if (selections[entry.name] && entry.selected) {
          Object.keys(entry.selected).forEach(d => {
            if (entry.selected[d]) selections[entry.name].add(d);
          });
        }
      });
    } else if (editSession && doodleData) {
      // Keep remote selections fresh for players without local edits.
      doodleData.forEach(entry => {
        if (!editSession.hasChanges(entry.name) && entry.selected) {
          selections[entry.name] = new Set();
          Object.keys(entry.selected).forEach(d => {
            if (entry.selected[d]) selections[entry.name].add(d);
          });
        }
      });
    }

    const players = allPlayers
      .filter(p => isAdmin || p === currentUser || visibleDates.some(d => selections[p].has(d) || sitOutsFor(p).has(d)))
      .sort((a, b) => a.localeCompare(b));

    const totals = {};
    visibleDates.forEach(d => { totals[d] = 0; });
    players.forEach(p => {
      selections[p].forEach(d => { if (totals[d] !== undefined) totals[d]++; });
    });
    const maxTotal = Math.max(0, ...Object.values(totals));

    const wrapper = document.createElement('div');
    wrapper.className = 'doodle-matrix';

    const table = document.createElement('table');
    table.className = 'doodle-table';

    const thead = document.createElement('thead');
    const hRow = document.createElement('tr');
    const cornerTh = document.createElement('th');
    cornerTh.className = 'player-col';
    cornerTh.textContent = 'Player';
    hRow.appendChild(cornerTh);

    visibleDates.forEach(dateStr => {
      const { day, weekday } = formatDay(dateStr);
      const isPast = dateStr < todayStr;
      const th = document.createElement('th');
      if (isPast) th.classList.add('doodle-past');
      th.innerHTML = `${day}<br><span style="font-weight:normal;font-size:0.6rem">${weekday}</span>`;
      hRow.appendChild(th);
    });
    thead.appendChild(hRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    players.forEach(player => {
      const tr = document.createElement('tr');
      const nameTd = document.createElement('td');
      nameTd.className = 'player-col';
      nameTd.textContent = player;
      if (player === currentUser) {
        nameTd.style.fontWeight = 'var(--font-weight-bold)';
        nameTd.style.color = 'var(--color-primary)';
      }
      tr.appendChild(nameTd);

      visibleDates.forEach(dateStr => {
        const td = document.createElement('td');
        const isSelected = selections[player].has(dateStr);
        const canEdit = isAdmin || player === currentUser;
        const isPast = dateStr < todayStr;

        const cell = document.createElement('div');
        cell.className = 'doodle-cell'
          + (isSelected ? ' selected' : '')
          + ((!canEdit || isPast) ? ' readonly' : '')
          + (isPast ? ' past' : '');
        cell.textContent = isSelected ? '✓' : '';
        if (sitOutsFor(player).has(dateStr)) {
          cell.classList.add('sit-out');
          cell.textContent = '🙋';
          cell.title = 'Volunteered to sit out';
        }

        if (canEdit && !isPast) {
          cell.addEventListener('click', () => handleCellClick(cell, player, dateStr));
        }

        // Apply pending styling if in edit session
        if (editSession && canEdit && editSession.isPending(player, dateStr)) {
          cell.classList.add('doodle-pending');
        }

        td.appendChild(cell);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    const tfoot = document.createElement('tfoot');
    const totalRow = document.createElement('tr');
    totalRow.className = 'doodle-total-row';
    const totalLabel = document.createElement('td');
    totalLabel.className = 'player-col';
    totalLabel.textContent = 'Total';
    totalRow.appendChild(totalLabel);

    visibleDates.forEach(dateStr => {
      const td = document.createElement('td');
      const isPast = dateStr < todayStr;
      const count = totals[dateStr] || 0;
      td.textContent = count;
      if (isPast) td.classList.add('doodle-past');
      if (maxTotal > 0 && totals[dateStr] === maxTotal) {
        td.classList.add('doodle-best');
      }

      if (count > 0 && !isPast) {
        td.classList.add('doodle-total-clickable');
        td.addEventListener('click', () => {
          const availablePlayers = players.filter(p => selections[p].has(dateStr));
          const eloMap = buildEloMap();
          availablePlayers.sort((a, b) => {
            const eloA = eloMap[a] ?? 1000;
            const eloB = eloMap[b] ?? 1000;
            return eloB - eloA;
          });
          const namesParam = availablePlayers.map(n => encodeURIComponent(n)).join(',');
          window.location.hash = `#/create-tournament?date=${dateStr}&names=${namesParam}`;
        });
      }

      totalRow.appendChild(td);
    });
    tfoot.appendChild(totalRow);
    table.appendChild(tfoot);

    wrapper.appendChild(table);
    matrixContainer.appendChild(wrapper);
  }

  function handleCellClick(anchor, player, dateStr) {
    if (!editSession) {
      editSession = new DoodleEditSession(`${currentYear}-${String(currentMonth).padStart(2, '0')}`, currentUser);
      setupEditSessionListeners();
    }
    const actions = doodleCellActions(
      editSession.getEffectiveSelection(player).has(dateStr),
      editSession.getSitOuts(player).has(dateStr),
    );
    if (!actions) {
      applyCellAction(player, dateStr, 'register');
      return;
    }
    openDoodleCellMenu(anchor, actions, action => applyCellAction(player, dateStr, action));
  }

  function applyCellAction(player, dateStr, action) {
    editSession.applyAction(player, dateStr, action);
    renderUserCalendar();
    renderMatrix();
    updateFooter();
  }

  function renderPlayerOverview() {
    playerOverviewContainer.innerHTML = '';

    const ym = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;

    // Players from players_overview.json for this month
    const monthlyOverview = Store.getMonthlyOverview(ym);

    // Build matchPadelId map from players_summary
    const matchPadelIdMap = {};
    for (const p of Store.getPlayersSummary()) {
      if (p.name) matchPadelIdMap[p.name] = p.matchPadelId ?? null;
    }

    // Derive per-player play count from match data + manual attendance
    const allMatches = Store.getMatches();
    const { datePlayerMap, tournamentDates } = buildMonthParticipation(
      allMatches, Store.getManualAttendance(), ym
    );

    // Build player list from monthly overview + any manual/match participants
    const participantSet = new Set();
    tournamentDates.forEach(d => datePlayerMap[d].forEach(n => participantSet.add(n)));
    let players;
    if (monthlyOverview && monthlyOverview.length > 0) {
      const merged = new Set(monthlyOverview.map(p => p.name));
      participantSet.forEach(n => merged.add(n));
      players = [...merged].sort((a, b) => a.localeCompare(b));
    } else {
      players = [...participantSet].sort((a, b) => a.localeCompare(b));
    }

    if (!players.length || !tournamentDates.length) {
      playerOverviewContainer.innerHTML = '<p class="text-secondary text-center">No tournament data this month</p>';
      return;
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'doodle-matrix';

    const table = document.createElement('table');
    table.className = 'doodle-table doodle-overview-table';

    // ── Header ──
    const thead = document.createElement('thead');
    const hRow = document.createElement('tr');

    const cornerTh = document.createElement('th');
    cornerTh.className = 'player-col';
    cornerTh.textContent = 'Player';
    hRow.appendChild(cornerTh);

    const playedTh = document.createElement('th');
    playedTh.textContent = 'Played';
    playedTh.style.cssText = 'min-width:54px;';
    hRow.appendChild(playedTh);

    const idTh = document.createElement('th');
    idTh.textContent = 'ID';
    idTh.style.cssText = 'min-width:50px;';
    hRow.appendChild(idTh);

    thead.appendChild(hRow);
    table.appendChild(thead);

    // ── Body ──
    const tbody = document.createElement('tbody');
    players.forEach(player => {
      const tr = document.createElement('tr');

      const mpId = matchPadelIdMap[player] ?? null;
      const isFree = mpId === 0;

      const nameTd = document.createElement('td');
      nameTd.className = 'player-col';
      nameTd.innerHTML = `${player}${isFree ? ' <span class="doodle-cost-badge" title="No MatchPadel account — 90kr/session">💰</span>' : ''}`;
      if (player === currentUser) {
        nameTd.style.fontWeight = 'var(--font-weight-bold)';
        nameTd.style.color = 'var(--color-primary)';
      }
      tr.appendChild(nameTd);

      const playedCount = tournamentDates.filter(d => datePlayerMap[d]?.has(player)).length;

      const playedTd = document.createElement('td');
      playedTd.textContent = playedCount;
      playedTd.style.cssText = 'text-align:center;font-weight:var(--font-weight-semibold);';
      tr.appendChild(playedTd);

      const idTd = document.createElement('td');
      if (isFree) {
        idTd.innerHTML = `<span style="color:var(--color-warning,#f59e0b);font-weight:var(--font-weight-bold);">${playedCount * 90}kr</span>`;
      } else {
        idTd.textContent = mpId !== null ? mpId : '—';
        idTd.style.color = 'var(--text-secondary)';
      }
      idTd.style.cssText = (idTd.style.cssText || '') + 'font-size:var(--font-size-xs);text-align:right;';
      tr.appendChild(idTd);

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    wrapper.appendChild(table);
    playerOverviewContainer.appendChild(wrapper);
  }

  function renderChangelog() {
    changelogSection.innerHTML = '';
    const changelog = getChangelog(currentYear, currentMonth);
    if (!changelog || !changelog.length) return;

    // Reusable dialog for full entry details
    let dialog = document.getElementById('doodle-changelog-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'doodle-changelog-dialog';
      dialog.style.cssText = 'border:none;border-radius:var(--radius-md);padding:var(--space-lg);max-width:360px;width:90%;box-shadow:var(--shadow-lg);background:var(--color-surface);color:var(--color-text);';
      dialog.innerHTML = `
        <div id="doodle-dialog-body" style="font-size:var(--font-size-sm);display:flex;flex-direction:column;gap:var(--space-sm);"></div>
        <div style="margin-top:var(--space-md);text-align:right;">
          <button class="btn btn-ghost btn-sm" id="doodle-dialog-close">Close</button>
        </div>
      `;
      document.body.appendChild(dialog);
      dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
      dialog.querySelector('#doodle-dialog-close').addEventListener('click', () => dialog.close());
    }

    let collapsed = true;

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;gap:var(--space-xs);cursor:pointer;user-select:none;';
    header.innerHTML = `<h3 class="card-title mb-0" style="margin:0;">Recent Changes</h3><span id="changelog-arrow">▶</span>`;
    changelogSection.appendChild(header);

    const list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:2px;margin-top:var(--space-xs);';
    changelogSection.appendChild(list);

    function buildRows(entries) {
      list.innerHTML = '';
      entries.forEach(entry => {
        const name = entry.playerName || 'Unknown';
        const month = entry.yearMonth || (entry.month ? `${entry.year}-${String(entry.month).padStart(2, '0')}` : '');
        const added = (entry.selectedAdded || []);
        const removed = (entry.selectedRemoved || []);
        const ts = entry.timestamp ? new Date(entry.timestamp).toLocaleString() : '';

        const row = document.createElement('div');
        row.className = 'card';
        row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:var(--space-xs) var(--space-md);font-size:var(--font-size-xs);cursor:pointer;';
        row.innerHTML = `<span class="text-medium">${name}</span><span class="text-secondary">${ts}</span>`;

        row.addEventListener('click', () => {
          const body = dialog.querySelector('#doodle-dialog-body');
          body.innerHTML = `
            <div><span class="text-secondary">Player: </span><strong>${name}</strong></div>
            <div><span class="text-secondary">Month: </span>${month}</div>
            ${added.length ? `<div><span class="text-secondary">Added: </span>${added.join(', ')}</div>` : ''}
            ${removed.length ? `<div><span class="text-secondary">Removed: </span>${removed.join(', ')}</div>` : ''}
            <div><span class="text-secondary">Time: </span>${ts}</div>
          `;
          dialog.showModal();
        });

        list.appendChild(row);
      });
    }

    function applyCollapsed() {
      buildRows(changelog.slice(0, 5));
      list.style.display = '';
      header.querySelector('#changelog-arrow').textContent = '▶';
    }

    function applyExpanded() {
      buildRows(changelog.slice(0, 20));
      list.style.display = '';
      header.querySelector('#changelog-arrow').textContent = '▼';
    }

    header.addEventListener('click', () => {
      collapsed = !collapsed;
      collapsed ? applyCollapsed() : applyExpanded();
    });

    applyCollapsed();
  }

  function showSavePopup() {
    if (saveBarActive) return;
    saveBarActive = true;
    saveBar.style.display = 'flex';

    saveBarSaveBtn = saveBar.querySelector('#doodle-save-btn');
    saveBarCancelBtn = saveBar.querySelector('#doodle-cancel-btn');

    // Clone to remove stale listeners
    const newSave = saveBarSaveBtn.cloneNode(true);
    const newCancel = saveBarCancelBtn.cloneNode(true);
    saveBarSaveBtn.replaceWith(newSave);
    saveBarCancelBtn.replaceWith(newCancel);
    saveBarSaveBtn = newSave;
    saveBarCancelBtn = newCancel;

    saveBarSaveBtn.addEventListener('click', async () => {
      saveBarSaveBtn.disabled = true;
      saveBarCancelBtn.disabled = true;
      const orig = saveBarSaveBtn.textContent;
      saveBarSaveBtn.textContent = 'Saving…';

      const success = await editSession.save();

      if (success) {
        hideSavePopup();
        editSession = null;
        renderUserCalendar();
        renderMatrix();
        renderPlayerOverview();
        renderChangelog();
      } else {
        saveBarSaveBtn.disabled = false;
        saveBarCancelBtn.disabled = false;
        saveBarSaveBtn.textContent = orig;
      }
    });

    saveBarCancelBtn.addEventListener('click', () => {
      hideSavePopup();
      editSession.revert();
      renderUserCalendar();
      renderMatrix();
    });
  }

  function hideSavePopup() {
    saveBarActive = false;
    saveBar.style.display = 'none';
  }

  function updateFooter() {
    if (!editSession || !editSession.isDirty()) {
      hideSavePopup();
      return;
    }

    if (!saveBarActive) {
      showSavePopup();
    } else {
      if (saveBarSaveBtn && saveBarCancelBtn) {
        saveBarSaveBtn.disabled = editSession.isSaving;
        saveBarCancelBtn.disabled = editSession.isSaving;
      }
    }
  }

  function showUnsavedChangesModal(action) {
    return new Promise((resolve) => {
      const modal = document.createElement('div');
      modal.className = 'doodle-modal-overlay';

      const modalContent = document.createElement('div');
      modalContent.className = 'doodle-modal';
      modalContent.innerHTML = `
        <h3>Unsaved Changes</h3>
        <p>You have unsaved doodle changes. Save them before leaving?</p>
        <div class="modal-buttons">
          <button class="btn btn-primary" id="modal-save">Save</button>
          <button class="btn btn-danger" id="modal-cancel">Cancel</button>
        </div>
      `;
      modal.appendChild(modalContent);
      document.body.appendChild(modal);

      // Keep track if modal has been resolved to prevent double-resolve
      let resolved = false;

      const closeModal = () => {
        try {
          if (modal.parentNode) document.body.removeChild(modal);
        } catch (e) {
          console.warn('Modal already removed', e);
        }
      };

      const handleSave = async () => {
        if (resolved) return;
        const saveBtn = document.getElementById('modal-save');
        const cancelBtn = document.getElementById('modal-cancel');

        if (!saveBtn || !cancelBtn) return; // Modal might be removed

        // Disable buttons during save
        saveBtn.disabled = true;
        cancelBtn.disabled = true;
        const originalText = saveBtn.textContent;
        saveBtn.textContent = 'Saving...';

        const success = await editSession.save();
        if (success) {
          resolved = true;
          closeModal();
          editSession = null;
          resolve('save');
        } else {
          // Save failed, re-enable buttons for retry
          saveBtn.disabled = false;
          cancelBtn.disabled = false;
          saveBtn.textContent = originalText;
        }
      };

      const handleCancel = () => {
        if (resolved) return;
        resolved = true;
        closeModal();
        editSession.revert();
        editSession = null;
        resolve('discard');
      };

      const modalSaveBtn = document.getElementById('modal-save');
      const modalCancelBtn = document.getElementById('modal-cancel');

      if (modalSaveBtn) modalSaveBtn.addEventListener('click', handleSave);
      if (modalCancelBtn) modalCancelBtn.addEventListener('click', handleCancel);

      // Click outside modal to close (acts as Cancel)
      modal.addEventListener('click', (e) => {
        if (e.target === modal && !resolved) {
          handleCancel();
        }
      });
    });
  }

  function setupEditSessionListeners() {
    // Block beforeunload for tab close
    const beforeUnloadHandler = (e) => {
      if (editSession?.isDirty()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnloadHandler);

    // Register route blocker to prevent navigation with unsaved changes
    const routeBlocker = async () => {
      if (editSession?.isDirty()) {
        const result = await showUnsavedChangesModal('route');

        if (result === 'cancel') {
          // Block route change
          return false;
        } else if (result === 'discard') {
          // Discard changes and allow route change
          editSession.revert();
          editSession = null;
          return true;
        } else if (result === 'save') {
          // Save succeeded, allow route change
          editSession = null;
          return true;
        }
      }
      return true; // No unsaved changes, allow route change
    };

    const unblockRoute = State.addRouteBlocker(routeBlocker);

    // Store cleanup listeners for when edit session ends or page unloads
    editSession._beforeUnloadHandler = beforeUnloadHandler;
    editSession._unblockRoute = unblockRoute;
  }

  function cleanupEditSession() {
    if (editSession) {
      if (editSession._beforeUnloadHandler) {
        window.removeEventListener('beforeunload', editSession._beforeUnloadHandler);
      }
      if (editSession._unblockRoute) {
        editSession._unblockRoute();
      }
      // Clear save popup when edit session ends
      hideSavePopup();
    }
  }

  function renderAll() {
    renderNav();
    renderUserCalendar();
    renderMatrix();
    renderPlayerOverview();
    renderChangelog();
    updateFooter();
    const ym = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
    if (Store.getSupabaseConfig()) {
      clearSessionTTL(`doodle_${ym}`);
      // The pull hydrates availability + changelog straight into the store,
      // so a re-render is all that is needed afterwards.
      pullDoodleMonth(ym).then(() => {
        State.emit('doodle-changed', { year: currentYear, month: currentMonth });
      }).catch(() => {});

      // Monthly overview + that month's matches (one scoped load per month).
      pullMonthlyOverview(ym).then(() => {
        if (ym === `${currentYear}-${String(currentMonth).padStart(2, '0')}`) renderPlayerOverview();
      }).catch(() => {});
    }
  }

  const unsubDoodle = State.on('doodle-changed', ({ year, month } = {}) => {
    if (!year || (year === currentYear && month === currentMonth)) {
      if (!editSession) {
        renderUserCalendar();
        renderMatrix();
        renderPlayerOverview();
        renderChangelog();
      }
    }
  });

  const beforePageUnloadHandler = (e) => {
    if (editSession?.isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', beforePageUnloadHandler);

  renderAll();

  return () => {
    unsubDoodle();
    cleanupEditSession();
    closeDoodleCellMenu();
    window.removeEventListener('beforeunload', beforePageUnloadHandler);
    saveBar.remove();
  };
}
