import { createTournament, startTournament, triggerNewTournamentDayFile, triggerTournamentIndexEntry, getActiveTournament, loadTournamentByDate, deleteTournament } from '../../services/tournament.js';
import { getRecentMembers } from '../../services/members.js';
import { showToast } from '../../components/toast.js';
import { Store } from '../../store.js';
import { enabledEloTracks, eloFieldKey, eloText } from '../../components/elo.js';

const PLAYER_COUNTS = [4, 8, 12, 16];

/**
 * Resize a list of player names to exactly `newCount` entries:
 * shrinking keeps the top N names, growing keeps all and pads with blanks.
 */
export function resizePlayerNames(names, newCount) {
  const out = [];
  for (let i = 0; i < newCount; i++) out.push(names[i] || '');
  return out;
}

function todayStr() {
  return new Date().toISOString().split('T')[0];
}

export function renderCreateTournament(container, params = {}) {
  let selectedCount = 0;
  let playerInputs = [];

  container.innerHTML = `
    <div class="page-header">
      <h1>New Tournament</h1>
    </div>
    <div class="page-content create-desktop">
      <section class="panel"><div class="panel-header"><span class="panel-title">Setup</span></div><div class="panel-body">
      <div class="form-group">
        <label class="form-label" for="tournament-date">Date</label>
        <input type="date" id="tournament-date" value="${todayStr()}">
      </div>

      <div class="info-box-row">
        <div class="info-box">
          <div class="info-box-label">Courts</div>
          <input type="text" id="tournament-courts" class="info-box-input" placeholder="e.g. 1, 4, 6" maxlength="50">
        </div>
        <div class="info-box">
          <div class="info-box-label">Code</div>
          <input type="text" id="tournament-access-code" class="info-box-input" placeholder="Access code" maxlength="50">
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" id="disable-telegram" style="width:auto;">
          Disable Telegram alert
        </label>
      </div>

      <div class="form-group">
        <label class="form-label">Number of Players</label>
        <div class="player-count-selector" id="count-selector">
          ${PLAYER_COUNTS.map(n => `
            <button class="player-count-option" data-count="${n}">${n}</button>
          `).join('')}
        </div>
        <div id="count-error" class="text-danger text-xs mt-xs hidden"></div>
      </div>

      <button class="btn btn-primary btn-block mt-lg" id="start-btn" disabled>
        Start Tournament
      </button>
      </div></section>

      <section class="panel"><div class="panel-header"><span class="panel-title">Lineup</span><span class="panel-subtitle">type a name or pick from the member pool</span></div><div class="panel-body">

      <div class="form-group">
        <label class="form-label">Players</label>
        <div class="player-slots" id="player-slots"></div>
        <div id="slots-error" class="text-danger text-xs mt-xs hidden"></div>
      </div>

      <datalist id="member-suggestions"></datalist>
      </div></section>

      <section class="panel"><div class="panel-header"><span class="panel-title">Member pool</span><span class="panel-subtitle">recent players · click to add / remove</span></div>
        <div class="panel-body"><div class="member-pool" id="member-pool"></div></div></section>
    </div>
  `;

  const dateInput = container.querySelector('#tournament-date');
  const accessCodeInput = container.querySelector('#tournament-access-code');
  const disableTelegramInput = container.querySelector('#disable-telegram');
  const countSelector = container.querySelector('#count-selector');
  const slotsContainer = container.querySelector('#player-slots');
  const countError = container.querySelector('#count-error');
  const slotsError = container.querySelector('#slots-error');
  const startBtn = container.querySelector('#start-btn');
  const datalist = container.querySelector('#member-suggestions');
  const courtsInput = container.querySelector('#tournament-courts');

  // Populate member suggestions, filtering out already-selected names
  const members = getRecentMembers();

  function updateSuggestions() {
    renderPool();
    const taken = new Set(
      playerInputs
        .map(inp => inp.value.trim().toLowerCase())
        .filter(Boolean)
    );
    datalist.innerHTML = members
      .filter(m => !taken.has(m.toLowerCase()))
      .map(m => `<option value="${m}">`)
      .join('');
  }

  datalist.innerHTML = members.map(m => `<option value="${m}">`).join('');

  const poolEl = container.querySelector('#member-pool');
  const eloByName = new Map(Store.getPlayersSummary().map(p => [String(p.name || '').toLowerCase(), p]));
  const sortKey = eloFieldKey(enabledEloTracks()[0]);
  const ratingOf = (name) => eloByName.get(name.toLowerCase())?.[sortKey] ?? 0;
  const poolMembers = [...members].sort((a, b) => ratingOf(b) - ratingOf(a) || a.localeCompare(b));

  function renderPool() {
    if (!poolEl) return;
    if (!poolMembers.length) { poolEl.innerHTML = '<p class="text-sm text-secondary">No recent members</p>'; return; }
    const taken = new Set(playerInputs.map(inp => inp.value.trim().toLowerCase()).filter(Boolean));
    poolEl.innerHTML = poolMembers.map(m => {
      const player = eloByName.get(m.toLowerCase());
      const isTaken = taken.has(m.toLowerCase());
      return `<button class="chip${isTaken ? ' selected' : ''}" data-member="${esc(m)}" ${isTaken ? 'title="Already in lineup"' : ''}>${esc(m)}${player ? ` <span class="text-xs text-secondary">${eloText(player)}</span>` : ''}</button>`;
    }).join('');
  }

  poolEl?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-member]');
    if (!btn) return;
    const name = btn.dataset.member;
    const existing = playerInputs.find(inp => inp.value.trim().toLowerCase() === name.toLowerCase());
    if (existing) { existing.value = ''; }
    else {
      if (!playerInputs.length) { showToast('Choose number of players first'); return; }
      const slot = playerInputs.find(inp => !inp.value.trim());
      if (!slot) { showToast('Lineup is full'); return; }
      slot.value = name;
    }
    refreshShiftButtons();
    updateSuggestions();
  });

  renderPool();

  // Player count selection
  countSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('.player-count-option');
    if (!btn) return;
    const count = parseInt(btn.dataset.count, 10);
    selectedCount = count;

    countSelector.querySelectorAll('.player-count-option').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    countError.classList.add('hidden');

    renderPlayerSlots(count);
  });

  function renderPlayerSlots(count) {
    const previous = resizePlayerNames(playerInputs.map(inp => inp.value), count);
    playerInputs = [];
    slotsContainer.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const slot = document.createElement('div');
      slot.className = 'player-slot';
      slot.innerHTML = `
        <span class="player-slot-number">${i + 1}</span>
        <input type="text" placeholder="Player ${i + 1}" list="member-suggestions"
               maxlength="50" autocomplete="off">
        <button class="player-slot-shift-btn shift-up" title="Shift up" data-index="${i}">▲</button>
        <button class="player-slot-shift-btn shift-down" title="Shift down" data-index="${i}">▼</button>
      `;
      const input = slot.querySelector('input');
      input.value = previous[i];
      input.addEventListener('focus', updateSuggestions);
      input.addEventListener('input', () => { updateSuggestions(); refreshShiftButtons(); });
      playerInputs.push(input);
      slotsContainer.appendChild(slot);
    }

    refreshShiftButtons();
    updateSuggestions();
    startBtn.disabled = false;
  }

  slotsContainer.addEventListener('click', (e) => {
    const btn = e.target.closest('.player-slot-shift-btn');
    if (!btn || btn.disabled) return;
    const idx = parseInt(btn.dataset.index, 10);
    if (btn.classList.contains('shift-down')) shiftDown(idx);
    else if (btn.classList.contains('shift-up')) shiftUp(idx);
  });

  function shiftDown(idx) {
    const total = playerInputs.length;
    // Find end of consecutive filled block starting at idx
    let end = idx;
    while (end < total - 1 && playerInputs[end].value.trim() !== '') end++;
    // end is either last filled or hit boundary; check slot after end is free
    if (end >= total - 1 && playerInputs[end].value.trim() !== '') return; // no room
    // Shift: move from end down to idx, one slot forward
    for (let i = end; i > idx; i--) {
      playerInputs[i].value = playerInputs[i - 1].value;
    }
    playerInputs[idx].value = '';
    refreshShiftButtons();
    updateSuggestions();
  }

  function shiftUp(idx) {
    if (idx === 0) return;
    if (playerInputs[idx - 1].value.trim() !== '') return; // slot above occupied
    playerInputs[idx - 1].value = playerInputs[idx].value;
    playerInputs[idx].value = '';
    refreshShiftButtons();
    updateSuggestions();
  }

  function refreshShiftButtons() {
    const total = playerInputs.length;
    slotsContainer.querySelectorAll('.player-slot-shift-btn').forEach(btn => {
      const idx = parseInt(btn.dataset.index, 10);
      const val = playerInputs[idx].value.trim();
      if (btn.classList.contains('shift-down')) {
        // Needs: slot has value, and there's an empty slot somewhere after the filled block
        if (!val) { btn.disabled = true; return; }
        let end = idx;
        while (end < total - 1 && playerInputs[end].value.trim() !== '') end++;
        btn.disabled = end >= total - 1 && playerInputs[end].value.trim() !== '';
      } else {
        // shift-up: needs value and slot above is empty
        btn.disabled = !val || idx === 0 || playerInputs[idx - 1].value.trim() !== '';
      }
    });
  }

  // Prepopulate from params (e.g. coming from Doodle)
  if (params.names) {
    const preNames = params.names.split(',').map(n => decodeURIComponent(n));
    if (preNames.length > 0) {
      // Find the smallest valid player count that fits all names
      const fitCount = PLAYER_COUNTS.find(c => c >= preNames.length) || PLAYER_COUNTS[PLAYER_COUNTS.length - 1];
      selectedCount = fitCount;

      // Highlight the selected count button
      countSelector.querySelectorAll('.player-count-option').forEach(b => {
        b.classList.toggle('selected', parseInt(b.dataset.count, 10) === fitCount);
      });

      renderPlayerSlots(fitCount);

      // Fill in the names
      const namesToFill = preNames.slice(0, fitCount);
      namesToFill.forEach((name, i) => {
        if (playerInputs[i]) playerInputs[i].value = name;
      });
      refreshShiftButtons();
    }
  }

  if (params.date) {
    dateInput.value = params.date;
  }

  // Start tournament
  startBtn.addEventListener('click', async () => {
    slotsError.classList.add('hidden');
    countError.classList.add('hidden');

    // Validate count
    if (!selectedCount) {
      countError.textContent = 'Please select the number of players';
      countError.classList.remove('hidden');
      return;
    }

    const date = dateInput.value;
    if (!date) {
      showToast('Please select a date');
      return;
    }

    // Check for existing tournament on this date (completed matches or the
    // in-memory active tournament) and offer to overwrite it instead of
    // silently blocking creation.
    const existing = loadTournamentByDate(date);
    const active = getActiveTournament();
    const hasExisting = !!existing || (active && active.tournamentDate === date);

    if (hasExisting) {
      // Captured before deleteTournament() clears the active tournament, so
      // players already confirmed stay confirmed in the recreated tournament.
      const confirmedNames = active && active.tournamentDate === date
        ? (active.players || []).filter(p => p.confirmed).map(p => p.name)
        : [];
      showConfirmDialog(
        'Tournament Already Exists',
        `A tournament already exists for ${date}. Do you want to overwrite it?`,
        async () => {
          try {
            await deleteTournament(date);
          } catch (err) {
            showToast(err.message || 'Failed to overwrite tournament');
            return;
          }
          submitTournament(date, confirmedNames);
        }
      );
      return;
    }

    submitTournament(date);
  });

  async function submitTournament(date, confirmedNames = []) {
    // Validate names
    const names = playerInputs.map(inp => inp.value.trim());
    const errors = [];

    for (let i = 0; i < names.length; i++) {
      if (!names[i]) {
        errors.push(`Player ${i + 1} name is required`);
      } else if (names[i].length > 50) {
        errors.push(`Player ${i + 1} name is too long (max 50 chars)`);
      }
    }

    // Check duplicates (case-insensitive)
    const lowerNames = names.map(n => n.toLowerCase());
    const seen = new Set();
    for (let i = 0; i < lowerNames.length; i++) {
      if (!lowerNames[i]) continue;
      if (seen.has(lowerNames[i])) {
        errors.push(`"${names[i]}" is a duplicate name`);
      }
      seen.add(lowerNames[i]);
    }

    if (errors.length) {
      slotsError.innerHTML = errors.join('<br>');
      slotsError.classList.remove('hidden');
      return;
    }

    // Parse court numbers (optional). Must be one per match (players / 4).
    const expectedCourts = selectedCount / 4;
    let courts = null;
    const courtsRaw = courtsInput.value.trim();
    if (courtsRaw) {
      courts = courtsRaw.split(',').map(c => c.trim()).filter(Boolean);
      if (courts.some(c => !/^\d+$/.test(c))) {
        showToast('Courts must be numbers, e.g. 1, 4, 6');
        return;
      }
      courts = courts.map(Number);
      if (courts.length !== expectedCourts) {
        showToast(`Enter ${expectedCourts} court number(s) for ${selectedCount} players`);
        return;
      }
    }

    try {
      const accessCode = accessCodeInput.value.trim() || null;
      const telegramDisabled = disableTelegramInput.checked;
      const tournament = createTournament(date, names, accessCode, courts, confirmedNames);
      startTournament(tournament);

      // Day file is the critical step. Write + verify it on GitHub FIRST, using
      // the in-memory tournament object (immune to any concurrent pull that may
      // clear the active tournament). Only AFTER it is confirmed do we navigate
      // to the tournament page — otherwise the page's background refresh sees a
      // 404 for the not-yet-created file and calls clearActiveTournament(),
      // which used to wipe the tournament before its file was ever written.
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      (async () => {
        console.log('[create-tournament] triggered create pipeline for', date);

        try {
          console.log('[create-tournament] trigger: create day file', date);
          await triggerNewTournamentDayFile(tournament);
        } catch (e) {
          console.warn('[create-tournament] day file trigger failed', date, e);
          showToast('Tournament saved locally but day file did NOT sync to GitHub — retry from Settings.');
          return;
        }

        // Day file confirmed on GitHub — safe to navigate now.
        window.location.hash = `#/tournament/${date}`;

        await sleep(1000);

        try {
          console.log('[create-tournament] trigger: update tournaments.json', date);
          triggerTournamentIndexEntry(tournament);
        } catch (e) { console.warn('[create-tournament] index trigger failed', date, e); }

        await sleep(1000);

        if (telegramDisabled) {
          console.log('[create-tournament] telegram alert disabled by user for', date);
        } else {
          try {
            console.log('[create-tournament] trigger: telegram alert', date);
            const { sendTournamentCreatedAlert } = await import('../../services/telegram.js');
            await sendTournamentCreatedAlert(tournament);
            console.log('[create-tournament] telegram alert sent for', date);
          } catch (e) { console.warn('[telegram] tournament-created alert failed:', e); }
        }

        try {
          console.log('[create-tournament] trigger: push notification', date);
          const { sendTournamentCreatedPush } = await import('../../services/push.js');
          await sendTournamentCreatedPush(tournament);
        } catch (e) { console.warn('[push] tournament-created push failed:', e); }

        await sleep(1000);

        try {
          console.log('[create-tournament] trigger: refresh page', date);
          const { refreshApp } = await import('../../version.js');
          await refreshApp();
        } catch (e) { console.warn('[create-tournament] refresh failed', date, e); }
      })();
    } catch (err) {
      showToast(err.message || 'Failed to create tournament');
    }
  }
}

// ─── Confirmation Dialog ───
function showConfirmDialog(title, message, onConfirm) {
  const overlay = document.createElement('div');
  overlay.className = 'dialog-overlay';
  overlay.innerHTML = `
    <div class="dialog">
      <div class="dialog-header">
        <strong>${esc(title)}</strong>
      </div>
      <div class="dialog-body">
        <p class="text-sm text-secondary mb-md">${esc(message)}</p>
        <div class="flex gap-sm">
          <button class="btn btn-secondary" style="flex:1" id="dialog-cancel">Cancel</button>
          <button class="btn btn-danger" style="flex:1" id="dialog-confirm">Overwrite</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('active'));

  function close() {
    overlay.classList.remove('active');
    setTimeout(() => overlay.remove(), 300);
  }

  overlay.querySelector('#dialog-cancel').addEventListener('click', close);
  overlay.querySelector('#dialog-confirm').addEventListener('click', () => {
    close();
    onConfirm();
  });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
}

function esc(str) {
  const el = document.createElement('span');
  el.textContent = str || '';
  return el.innerHTML;
}
