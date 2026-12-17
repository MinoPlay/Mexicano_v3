import {
  getActiveTournament,
  setMatchScore,
  startNextRound,
  runTournamentCompletion,
  COMPLETION_STEPS,
  loadTournamentByDate,
  getLatestCompleteTournamentDate,
  saveTournamentState,
  isMatchComplete,
  isRoundComplete,
  isTournamentEditable,
  recalculateAllPlayerStats,
  updateAccessCode,
  deleteTournament,
  confirmAttendanceAndPush
} from '../../services/tournament.js';
import { showErrorDialog } from '../../components/error-dialog.js';
import { rankPlayers } from '../../services/ranking.js';
import { calculateTournamentMatchEloTracks, calculateTournamentEloProgression } from '../../services/elo.js';
import { eloChangeBadges } from '../../components/elo.js';
import { State } from '../../state.js';
import { Store } from '../../store.js';
import { showToast } from '../../components/toast.js';
import { renderDayStatsInto } from './statistics.js';
import { drawLineChart, drawEmptyChart, setupTooltip, buildDatasets, buildEntryColorMap } from './elo-charts.js';

// Shrinks matched elements' font-size so a name plus its confirmation checkmark
// never exceeds the on-screen width of our longest real player name — keeps
// every player name on a single line instead of wrapping.
const MAX_NAME_WIDTH_REFERENCE = 'Christian Wennergren';
let _fitCanvas = null;
function fitNamesToMaxWidth(container, selector) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const els = container.querySelectorAll(selector);
  if (!els.length) return;
  _fitCanvas = _fitCanvas || document.createElement('canvas');
  const ctx = _fitCanvas.getContext('2d');
  if (!ctx) return;
  els.forEach(el => {
    el.style.fontSize = '';
    const computed = window.getComputedStyle(el);
    const baseSizePx = parseFloat(computed.fontSize) || 14;
    ctx.font = `${computed.fontWeight} ${baseSizePx}px ${computed.fontFamily}`;
    const maxWidth = ctx.measureText(MAX_NAME_WIDTH_REFERENCE).width;
    const actualWidth = el.scrollWidth;
    if (maxWidth > 0 && actualWidth > maxWidth) {
      el.style.fontSize = `${baseSizePx * (maxWidth / actualWidth)}px`;
    }
  });
}

function formatDate(dateStr) {
  try {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return dateStr;
  }
}

function getStatusBadge(tournament) {
  if (tournament.isCompleted) return '<span class="badge badge-success">Completed</span>';
  if (tournament.isStarted) return '<span class="badge badge-primary">In Progress</span>';
  return '<span class="badge badge-warning">Not Started</span>';
}

// ▲/▼ + one-decimal amount; a change that rounds to 0.0 shows a bare dash.
function formatEloChange(delta) {
  const rounded = Math.round(delta * 10) / 10;
  const cls = rounded > 0 ? 'positive' : rounded < 0 ? 'negative' : 'neutral';
  const icon = rounded > 0 ? '▲' : rounded < 0 ? '▼' : '–';
  const value = rounded !== 0 ? Math.abs(rounded).toFixed(1) : '';
  return `<span class="elo-change ${cls}">${icon}${value}</span>`;
}

export function renderTournament(container, params) {
  const date = params.date;
  let tournament = null;
  let matchesOrder = 'asc'; // 'desc' = last round first, 'asc' = first round first
  let playerFilter = ''; // '' = all players, otherwise the exact player name
  const eloHidden = new Set(); // players switched off in the ELO progression chart (kept across re-renders)
  let eloShowDeltas = false; // ELO change labels in the ELO progression chart; set by the Matches player filter
  let eloChartCleanup = null;
  let unsubscribe = null;
  let isLoading = false;

  // Initial load
  initLoad();

  function initLoad() {
    const active = getActiveTournament();
    if (active && active.tournamentDate === date) {
      tournament = active;

      render();
      // Fire a background refresh so we always show the latest round data,
      // bypassing the session-level pull guard that runs only once per page load.
      if (Store.getSupabaseConfig()) {
        import('../../services/backend.js')
          .then(({ fetchActiveTournamentJson, ensureDayMatchesLoaded, readDayMatches }) => {
            return fetchActiveTournamentJson().then(fresh => {
              if (fresh && !fresh.isCompleted && fresh.tournamentDate === date) {
                tournament = fresh;
                render();
                return;
              }
              // Supabase has no in-progress tournament — stale local state.
              // Clear active tournament, force-fetch completed matches.
              if (!fresh && active && !active.isCompleted) {
                Store.clearActiveTournament();
                return readDayMatches(date).then(fetched => {
                  if (fetched.length > 0) {
                    const withoutDate = Store.getMatches().filter(m => m.date !== date);
                    Store.setMatches([...withoutDate, ...fetched]);
                  }
                  tournament = loadTournamentByDate(date);

                  render();
                });
              }
            });
          })
          .catch(() => {});
      }
      return;
    }

    tournament = loadTournamentByDate(date);
    if (tournament) {

      render();
      return;
    }

    // Try loading from Supabase on demand
    if (Store.getSupabaseConfig()) {
      isLoading = true;
      render(); // shows loading state
      import('../../services/backend.js')
        .then(({ ensureDayMatchesLoaded }) => ensureDayMatchesLoaded(date))
        .then(() => {
          tournament = loadTournamentByDate(date);

          isLoading = false;
          render();
        })
        .catch(() => {
          isLoading = false;
          render();
        });
    } else {
      render(); // shows "no data" state
    }
  }

  function loadTournament() {
    const active = getActiveTournament();
    if (active && active.tournamentDate === date) {
      tournament = active;
    } else {
      tournament = loadTournamentByDate(date);
    }
  }

  function getTotalRounds() {
    return tournament && tournament.rounds ? tournament.rounds.length : 0;
  }

  function render() {
    cleanupEloChart();

    if (isLoading) {
      container.innerHTML = `
        <div class="page-header">
          <h1>Tournament</h1>
        </div>
        <div class="page-content">
          <div class="empty-state">
            <div class="empty-state-icon">⏳</div>
            <div class="empty-state-text">Loading tournament data…</div>
          </div>
        </div>
      `;
      return;
    }

    loadTournament();

    if (!tournament) {
      container.innerHTML = `
        <div class="page-header">
          <h1>Tournament</h1>
        </div>
        <div class="page-content">
          <div class="empty-state">
            <div class="empty-state-icon">🏸</div>
            <div class="empty-state-text">No tournament found</div>
            <p class="text-secondary text-sm">No data found for ${formatDate(date)}</p>
            <a href="#/create-tournament" class="btn btn-primary mt-lg" style="display:inline-flex">Create Tournament</a>
          </div>
        </div>
      `;
      return;
    }

    const totalRounds = getTotalRounds();

    // Tournament prev/next navigation
    const isAdmin = Store.isAdministrator();
    const index = Store.getTournamentsIndex();
    const accessible = [...index]
      .sort((a, b) => b.date.localeCompare(a.date));
    const currentPos = accessible.findIndex(e => e.date === date);
    const prevDate = currentPos >= 0 && currentPos < accessible.length - 1 ? accessible[currentPos + 1].date : null;
    const nextDate = currentPos > 0 ? accessible[currentPos - 1].date : null;

    container.innerHTML = `
      <div class="page-header">
        <button class="btn btn-ghost btn-sm" id="tournament-prev" ${prevDate ? `data-date="${prevDate}"` : 'disabled'} aria-label="Previous tournament">◀</button>
        <div style="text-align:center;flex:1">
          <h1 style="font-size:var(--font-size-base)">${formatDate(date)}</h1>
          <span class="text-sm text-secondary">${totalRounds > 0 ? `${totalRounds} round${totalRounds === 1 ? '' : 's'}` : 'No rounds'}</span>
        </div>
        <div style="display:flex;align-items:center;gap:var(--space-xs)">
          ${getStatusBadge(tournament)}
          <button class="btn btn-ghost btn-sm" id="tournament-next" ${nextDate ? `data-date="${nextDate}"` : 'disabled'} aria-label="Next tournament">▶</button>
        </div>
      </div>

      <div class="tournament-toolbar">
        <div style="display:flex;align-items:center;gap:var(--space-xs);margin-left:auto" id="access-code-area">
          ${tournament.accessCode ? `<span class="text-sm" style="color:var(--color-primary)"><strong>Code: ${tournament.accessCode}</strong></span>` : ''}
          ${isAdmin ? `<button class="btn btn-ghost btn-xs" id="edit-access-code" title="Edit access code">✎</button>` : ''}
        </div>
      </div>

      <div class="page-content tournament-desktop">
        <section class="panel"><div class="panel-header"><span class="panel-title">Matches</span>
          <div class="panel-actions">
            ${totalRounds > 0 ? '<select id="matches-player-filter" aria-label="Filter by player" style="width:auto"></select>' : ''}
            <div class="panel-actions" id="matches-order" role="group" aria-label="Round order"></div>
          </div></div>
          <div class="panel-body" id="tournament-content"></div></section>
        <aside class="tournament-side">
          <section class="panel"><div class="panel-header"><span class="panel-title">Leaderboard</span></div>
            <div class="panel-body flush" id="tournament-leaderboard"></div></section>
          <section class="panel tournament-elo-chart" id="tournament-elo"><div class="panel-header"><span class="panel-title">ELO Progression</span>
            <span class="panel-actions"><span class="panel-subtitle">Round 0 = before the tournament</span><span id="tournament-elo-actions"></span></span></div>
            <div class="panel-body flush" id="tournament-elo-body"></div></section>
        </aside>
      </div>
    `;

    // Tournament prev/next navigation
    const prevBtn = container.querySelector('#tournament-prev');
    const nextBtn = container.querySelector('#tournament-next');
    if (prevBtn?.dataset.date) prevBtn.addEventListener('click', () => { window.location.hash = `/tournament/${prevBtn.dataset.date}`; });
    if (nextBtn?.dataset.date) nextBtn.addEventListener('click', () => { window.location.hash = `/tournament/${nextBtn.dataset.date}`; });

    // Edit access code (inline editor; prompt() unsupported in PWA)
    const editBtn = container.querySelector('#edit-access-code');
    if (editBtn) {
      editBtn.addEventListener('click', () => {
        const area = container.querySelector('#access-code-area');
        const currentCode = tournament.accessCode || '';
        area.innerHTML = `
          <input type="text" id="access-code-input" class="input input-sm" maxlength="20"
            value="${currentCode}" placeholder="Access code" style="width:8rem">
          <button class="btn btn-ghost btn-xs" id="save-access-code" title="Save">✓</button>
          <button class="btn btn-ghost btn-xs" id="cancel-access-code" title="Cancel">✕</button>
        `;
        const input = area.querySelector('#access-code-input');
        input.focus();
        input.select();
        const save = () => {
          const codeToSave = input.value.trim() || null;
          updateAccessCode(date, codeToSave);
          showToast('Access code updated');
          render();
        };
        area.querySelector('#save-access-code').addEventListener('click', save);
        area.querySelector('#cancel-access-code').addEventListener('click', () => render());
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); save(); }
          else if (e.key === 'Escape') { e.preventDefault(); render(); }
        });
      });
    }

    renderMatchesPanel();
    renderEloPanel();
    renderLeaderboardTab(container.querySelector('#tournament-leaderboard')).catch(() => {});
  }

  // ─── Matches panel: player filter + order control + all rounds ───
  // Re-rendered on its own when the order/filter changes so the leaderboard is not reloaded.
  function renderMatchesPanel() {
    const names = getPlayerNames();
    // The picked player can vanish (e.g. rounds regenerated) — fall back to everyone
    if (playerFilter && !names.includes(playerFilter)) playerFilter = '';
    renderPlayerFilter(names);
    renderOrderToggle();
    renderMatchesTab(container.querySelector('#tournament-content'));
  }

  // Everyone who has a match on this day, alphabetically
  function getPlayerNames() {
    const names = new Set();
    for (const round of tournament?.rounds || []) {
      for (const m of round.matches || []) {
        [m.player1, m.player2, m.player3, m.player4].forEach(p => { if (p?.name) names.add(p.name); });
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }

  function renderPlayerFilter(names) {
    const select = container.querySelector('#matches-player-filter');
    if (!select) return;
    select.innerHTML = `<option value="">All players</option>`
      + names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    select.value = playerFilter;
    select.addEventListener('change', () => {
      playerFilter = select.value;
      renderMatchesTab(container.querySelector('#tournament-content'));
      eloHidden.clear();
      eloShowDeltas = !!playerFilter;
      if (playerFilter) {
        const others = Object.keys(calculateTournamentEloProgression(tournament, Store.getPlayersSummary())?.players || {});
        others.filter(n => n !== playerFilter).forEach(n => eloHidden.add(n));
      }
      cleanupEloChart();
      renderEloPanel();
    });
  }

  function renderOrderToggle() {
    const el = container.querySelector('#matches-order');
    if (!el) return;
    // Nothing to reorder with fewer than two rounds
    if (getTotalRounds() < 2) {
      el.innerHTML = '';
      return;
    }
    const option = (order, label) => `
      <button type="button" class="btn btn-sm ${matchesOrder === order ? 'btn-primary' : 'btn-secondary'}"
        data-order="${order}" aria-pressed="${matchesOrder === order}">${label}</button>`;
    el.innerHTML = option('desc', 'Last round first') + option('asc', 'First round first');
    el.querySelectorAll('[data-order]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.order === matchesOrder) return;
        matchesOrder = btn.dataset.order;
        renderMatchesPanel();
      });
    });
  }

  // ─── Matches Tab ───
  function renderMatchesTab(content) {
    const totalRounds = getTotalRounds();
    if (totalRounds === 0) {
      content.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🎾</div>
          <div class="empty-state-text">No rounds yet</div>
        </div>
      `;
      return;
    }

    const rounds = tournament.rounds;
    const latestIdx = totalRounds - 1;
    const canScore = Store.isAdministrator() && !tournament.isCompleted;

    const confirmedNames = new Set(
      (tournament.players || [])
        .filter(p => p.confirmed)
        .map(p => String(p.name || '').toLowerCase())
    );
    const nameWithCheck = (name, side = 'right') => {
      const isConfirmed = confirmedNames.has(String(name || '').toLowerCase());
      const check = '<span class="confirm-check" title="Confirmed attendance" style="color:var(--color-success)">✅</span>';
      if (!isConfirmed) return esc(name);
      return side === 'left' ? `${check} ${esc(name)}` : `${esc(name)} ${check}`;
    };

    // Per-match ELO change badge sits on the inner side of the name, next to the score
    const eloChanges = calculateTournamentMatchEloTracks(tournament, Store.getPlayersSummary());
    const nameWithElo = (name, side, changes, i) => {
      const label = nameWithCheck(name, side);
      const badge = eloChangeBadges(changes, i, formatEloChange);
      if (!badge) return label;
      return side === 'left' ? `${label} ${badge}` : `${badge} ${label}`;
    };

    // One line per match: court | team 1 | score vs score | team 2.
    // Indexes stay the original round/match ones so a filtered card scores the right match.
    const roundSectionHtml = (roundIdx) => {
      const cards = (rounds[roundIdx].matches || []).map((match, idx) => {
        const team1Name1 = match.player1?.name || '?';
        const team1Name2 = match.player2?.name || '?';
        const team2Name1 = match.player3?.name || '?';
        const team2Name2 = match.player4?.name || '?';
        if (playerFilter && ![team1Name1, team1Name2, team2Name1, team2Name2].includes(playerFilter)) return '';

        const completed = isMatchComplete(match);
        const changes = Object.fromEntries(Object.entries(eloChanges).map(([track, byMatch]) => [track, byMatch.get(match) || []]));
        let scoreCell = '<span class="match-vs">vs</span>';
        if (completed) {
          scoreCell = `<span class="match-score-value">${match.team1Score}</span>${scoreCell}<span class="match-score-value">${match.team2Score}</span>`;
        } else if (canScore) {
          scoreCell = '<span class="match-hint">Tap to score</span>';
        }

        const nameCell = (name, side, i) => {
          const cls = playerFilter && name === playerFilter ? 'match-team-name is-filtered-player' : 'match-team-name';
          return `<span class="${cls}">${nameWithElo(name, side, changes, i)}</span>`;
        };

        return `
        <div class="match-card ${completed ? 'completed' : ''}" data-round-idx="${roundIdx}" data-match-idx="${idx}">
          <div class="match-court">Court ${tournament.courts?.[idx] ?? idx + 1}</div>
          <div class="match-team match-team-left">
            ${nameCell(team1Name1, 'left', 0)}
            ${nameCell(team1Name2, 'left', 1)}
          </div>
          <div class="match-score">${scoreCell}</div>
          <div class="match-team match-team-right">
            ${nameCell(team2Name1, 'right', 2)}
            ${nameCell(team2Name2, 'right', 3)}
          </div>
        </div>`;
      }).join('');

      // A round without any match of the picked player (sat out) is not shown
      if (!cards) return '';
      return `
        <div class="round-section" data-round-idx="${roundIdx}">
          <div class="round-label"><span class="round-title">Round ${roundIdx + 1}</span></div>
          <div class="round-matches">${cards}</div>
        </div>`;
    };

    // Admin actions belong to the latest round, wherever it sits in the list
    const adminActionsHtml = () => {
      const allScored = rounds.every(r => isRoundComplete(r));

      let out = '<div class="round-actions mt-lg flex flex-col gap-sm">';
      if (isRoundComplete(rounds[latestIdx])) {
        out += `<button class="btn btn-primary btn-block" id="next-round-btn">Next Round</button>`;
      }
      out += `<button class="btn btn-danger btn-block" id="end-tournament-btn">End Tournament</button>`;
      if (!allScored) {
        out += `<p class="text-sm text-secondary text-center">Unscored matches will be removed when ending</p>`;
      }
      out += `<button class="btn btn-ghost btn-block" id="delete-tournament-btn" style="color:var(--color-danger)">Delete Tournament</button>`;
      return out + '</div>';
    };

    let html = '';

    // Confirm-attendance button (any player, self-confirm) — active tournament only
    const currentUser = Store.getCurrentUser();
    const userIsPlayer = !!currentUser && (tournament.players || [])
      .some(p => String(p.name || '').toLowerCase() === currentUser.toLowerCase());
    const userConfirmed = !!currentUser && confirmedNames.has(currentUser.toLowerCase());
    if (!tournament.isCompleted && userIsPlayer && !userConfirmed) {
      html += `<button class="btn btn-success btn-block mb-md" id="confirm-attendance-btn">✅ Confirm attendance</button>`;
    }

    // Editing an earlier round regenerates the later ones — warn once, up front
    if (canScore && totalRounds > 1) {
      html += `<div class="card mb-md" style="background:var(--color-warning-light);border-color:var(--color-warning);padding:var(--space-sm) var(--space-md)">
        <span class="text-sm" style="color:var(--color-warning)">⚠ Editing a previous round will regenerate subsequent rounds</span>
      </div>`;
    }

    // Every round, in the chosen order. Courts keep their order inside a round.
    // One .round-list grid: rounds, courts and cards line up on its columns (subgrid).
    const roundOrder = rounds.map((_, i) => i);
    if (matchesOrder === 'desc') roundOrder.reverse();
    html += '<div class="round-list">';
    roundOrder.forEach(roundIdx => {
      html += roundSectionHtml(roundIdx);
      if (canScore && roundIdx === latestIdx) html += adminActionsHtml();
    });
    html += '</div>';

    content.innerHTML = html;
    fitNamesToMaxWidth(content, '.match-team-name');

    // Event: confirm attendance (self-confirm, any player)
    content.querySelector('#confirm-attendance-btn')?.addEventListener('click', async () => {
      const user = Store.getCurrentUser();
      const btn = content.querySelector('#confirm-attendance-btn');
      let btnLabel;
      if (btn) {
        btn.disabled = true;
        btnLabel = btn.textContent;
        btn.textContent = 'Confirming…';
      }
      showToast('Sending confirmation…');
      let result;
      try {
        // Dispatches to the data-repo confirm-attendance workflow, which
        // performs the actual day-file update BEFORE we alert.
        result = await confirmAttendanceAndPush(user);
      } catch (err) {
        console.warn('[attendance] confirm dispatch failed:', err);
        if (btn) { btn.disabled = false; btn.textContent = btnLabel; }
        showErrorDialog('Confirmation failed', err?.message || 'Could not send your confirmation — check your connection and retry.');
        return;
      }
      if (result.changed) {
        import('../../services/telegram.js').then(({ sendTournamentConfirmationAlert }) => {
          sendTournamentConfirmationAlert(user, tournament.tournamentDate)
            .catch(err => console.warn('[telegram] confirmation alert error:', err));
        }).catch(() => {});
        showToast('Attendance confirmed!');
        tournament = getActiveTournament() || tournament;
        render();
      } else if (btn) {
        btn.disabled = false;
        btn.textContent = btnLabel;
      }
    });

    // Event: click match to score (disabled for completed tournaments or non-admin)
    if (canScore) {
      content.querySelectorAll('.match-card').forEach(card => {
        card.addEventListener('click', () => {
          openScoreSheet(parseInt(card.dataset.roundIdx, 10), parseInt(card.dataset.matchIdx, 10));
        });
      });
    }

    // Event: next round
    content.querySelector('#next-round-btn')?.addEventListener('click', () => {
      try {
        startNextRound(tournament);
        showToast('Next round started!');
        render();
      } catch (err) {
        showToast(err.message || 'Cannot start next round');
      }
    });

    // Event: end tournament
    content.querySelector('#end-tournament-btn')?.addEventListener('click', () => {
      const unscoredCount = tournament.rounds.reduce((acc, r) =>
        acc + r.matches.filter(m => !isMatchComplete(m)).length, 0);

      const title = 'End Tournament?';
      const message = unscoredCount > 0
        ? `Ending the tournament will remove ${unscoredCount} match${unscoredCount > 1 ? 'es' : ''} that ${unscoredCount > 1 ? 'have' : 'has'} no score. This cannot be undone.`
        : 'This will finalize the tournament. Match history will be saved.';

      showProgressConfirmDialog(title, message, COMPLETION_STEPS, async (api) => {
        if (unscoredCount > 0) {
          for (const round of tournament.rounds) {
            round.matches = round.matches.filter(m => isMatchComplete(m));
          }
          tournament.rounds = tournament.rounds.filter(r => r.matches.length > 0);
        }

        // Orchestrated in the service layer: finalize → day-file push → index
        // → Telegram → Web Push, each with its own visible, timed step. Never
        // rejects, so the dialog always reaches a terminal state.
        await runTournamentCompletion(tournament, (id, status, detail) => api.setStep(id, status, detail));

        render();
      });
    });

    // Event: delete tournament (admin only, incomplete only)
    content.querySelector('#delete-tournament-btn')?.addEventListener('click', () => {
      const title = 'Delete Tournament?';
      const message = 'This permanently removes the tournament from the index and deletes its match file. This cannot be undone.';

      showConfirmDialog(title, message, async () => {
        try {
          await deleteTournament(date);
          showToast('Tournament deleted');
          window.location.hash = '/tournaments';
        } catch (err) {
          showToast(err.message || 'Failed to delete tournament');
        }
      });
    });
  }

  // ─── ELO progression panel: every player's ELO per round, round 0 = before the tournament ───
  // Chart and chips are the ones of the ELO Charts page (Latest Tournament). Chips show/hide a player's
  // curve; colours follow the alphabetical chip order so a curve keeps its colour while others toggle.
  function cleanupEloChart() {
    if (eloChartCleanup) { eloChartCleanup(); eloChartCleanup = null; }
  }

  function renderEloPanel() {
    const body = container.querySelector('#tournament-elo-body');
    if (!body) return;
    const actions = container.querySelector('#tournament-elo-actions');
    if (actions) actions.replaceChildren();

    const history = calculateTournamentEloProgression(tournament, Store.getPlayersSummary());
    const names = Object.keys(history?.players || {}).sort((a, b) => a.localeCompare(b));
    if (!names.length) {
      const note = history ? 'No ELO data yet' : 'ELO progression not available for this tournament';
      body.innerHTML = `<p class="tournament-elo-note text-secondary text-sm">${note}</p>`;
      return;
    }

    const colors = buildEntryColorMap(names);
    const picker = document.createElement('div');
    picker.className = 'elo-member-picker elo-cache-picker';
    picker.setAttribute('role', 'group');
    picker.setAttribute('aria-label', 'Players shown in the chart');

    const canvas = document.createElement('canvas');
    canvas.className = 'chart-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'ELO of each player per round');
    const chartBox = document.createElement('div');
    chartBox.className = 'chart-container-bleed';
    chartBox.appendChild(canvas);

    const draw = () => {
      if (!canvas.getBoundingClientRect().width) return; // not laid out (yet)
      const players = {};
      for (const name of names) if (!eloHidden.has(name)) players[name] = history.players[name];
      if (!Object.keys(players).length) {
        drawEmptyChart(canvas, 'No players selected');
        return;
      }
      const datasets = buildDatasets({ players, rounds: history.rounds }, colors, pt => `Round ${pt.round}`);
      drawLineChart(canvas, datasets, { xLabels: history.rounds, smooth: true, showXLabels: true, showDeltas: eloShowDeltas });
    };

    const deltaBtn = document.createElement('button');
    deltaBtn.type = 'button';
    deltaBtn.id = 'tournament-elo-deltas';
    deltaBtn.className = 'elo-header-smooth-btn';
    deltaBtn.title = 'Toggle ELO change labels';
    deltaBtn.textContent = 'Δ';
    const syncDeltaBtn = () => {
      deltaBtn.classList.toggle('active', eloShowDeltas);
      deltaBtn.setAttribute('aria-pressed', String(eloShowDeltas));
    };
    syncDeltaBtn();
    deltaBtn.addEventListener('click', () => {
      eloShowDeltas = !eloShowDeltas;
      syncDeltaBtn();
      draw();
    });
    actions?.appendChild(deltaBtn);

    for (const name of names) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'elo-cache-chip';
      const dot = document.createElement('span');
      dot.className = 'elo-member-chip-dot';
      dot.style.background = colors[name];
      chip.append(dot, name);
      const sync = () => {
        const shown = !eloHidden.has(name);
        chip.classList.toggle('active', shown);
        chip.setAttribute('aria-pressed', String(shown));
      };
      sync();
      chip.addEventListener('click', () => {
        if (!eloHidden.delete(name)) eloHidden.add(name);
        sync();
        draw();
      });
      picker.appendChild(chip);
    }

    body.replaceChildren(picker, chartBox);

    let frame = 0;
    const redraw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };
    window.addEventListener('resize', redraw);
    const stopTooltip = setupTooltip(canvas);
    eloChartCleanup = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', redraw);
      stopTooltip();
    };
    redraw();
  }

  // ─── Leaderboard Tab ───
  async function renderLeaderboardTab(content) {
    content.innerHTML = '<p class="text-center mt-lg">🎾 Loading…</p>';
    const allMatches = Store.getMatches();
    const dayMatches = allMatches.filter(m => m.date === date);

    if (dayMatches.length > 0) {
      const isLatest = date === getLatestCompleteTournamentDate();
      await renderDayStatsInto(content, dayMatches, date, isLatest, name => { window.location.hash = `/players?p=${encodeURIComponent(name)}`; });
      return;
    }

    // No match history in store — fall back to tournament.players[] (active/in-progress)
    const players = tournament.players || [];
    const ranked = rankPlayers(players);

    if (ranked.length === 0) {
      content.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">📊</div>
          <div class="empty-state-text">No player data yet</div>
        </div>
      `;
      return;
    }

    let html = `<div class="data-table"><table>
      <thead><tr>
        <th class="rank-cell">#</th>
        <th>Name</th>
        <th class="num-cell">Pts</th>
        <th class="num-cell">W</th>
        <th class="num-cell">L</th>
        <th class="num-cell">PPG</th>
        <th class="num-cell">Win%</th>
      </tr></thead><tbody>`;

    ranked.forEach((p, i) => {
      const rank = i + 1;
      const rankClass = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : '';
      const gp = p.gamesPlayed || 0;
      const ppg = gp > 0 ? (p.totalPoints / gp).toFixed(1) : '0.0';
      const winPct = gp > 0 ? Math.round(((p.wins || 0) / gp) * 100) : 0;

      html += `<tr>
        <td class="rank-cell ${rankClass}">${rank}</td>
        <td class="name-cell">${esc(p.name)}${p.confirmed ? ' <span class="confirm-check" title="Confirmed attendance" style="color:var(--color-success)">✅</span>' : ''}</td>
        <td class="num-cell">${p.totalPoints || 0}</td>
        <td class="num-cell">${p.wins || 0}</td>
        <td class="num-cell">${p.losses || 0}</td>
        <td class="num-cell">${ppg}</td>
        <td class="num-cell">${winPct}%</td>
      </tr>`;
    });

    html += '</tbody></table></div>';
    content.innerHTML = html;
    fitNamesToMaxWidth(content, '.name-cell');
  }

  // ─── Score Input Bottom Sheet ───
  function openScoreSheet(roundIdx, matchIdx) {
    const round = tournament.rounds[roundIdx];
    const match = round.matches[matchIdx];
    const t1 = `${match.player1?.name || '?'} & ${match.player2?.name || '?'}`;
    const t2 = `${match.player3?.name || '?'} & ${match.player4?.name || '?'}`;

    const existingScore1 = isMatchComplete(match) ? match.team1Score : '';
    const existingScore2 = isMatchComplete(match) ? match.team2Score : '';

    const overlay = document.createElement('div');
    overlay.className = 'bottom-sheet-overlay';
    const sheet = document.createElement('div');
    sheet.className = 'bottom-sheet';

    sheet.innerHTML = `
      <div class="bottom-sheet-handle"></div>
      <div class="score-input-header">
        <div class="score-input-teams">${esc(t1)}<br><strong>vs</strong><br>${esc(t2)}</div>
      </div>

      <div class="score-input-fields">
        <input type="number" class="score-input-field" id="score1" min="0" max="25"
               value="${existingScore1}" placeholder="0" inputmode="numeric">
        <span class="match-score-separator" style="font-size:var(--font-size-xl)">–</span>
        <input type="number" class="score-input-field" id="score2" min="0" max="25"
               value="${existingScore2}" placeholder="0" inputmode="numeric">
      </div>

      <div class="score-presets" id="score-presets">
        ${[[9,16],[10,15],[11,14],[12,13],[13,12],[14,11],[15,10],[16,9]].map(
          ([a,b]) => `<button class="score-preset" data-s1="${a}" data-s2="${b}">${a} – ${b}</button>`
        ).join('')}
      </div>

      <div class="score-actions">
        <button class="btn btn-secondary" id="score-cancel" style="flex:1">Cancel</button>
        <button class="btn btn-primary" id="score-confirm" style="flex:1">Confirm</button>
      </div>
    `;

    document.body.appendChild(overlay);
    document.body.appendChild(sheet);

    // Activate with slight delay for transition
    requestAnimationFrame(() => {
      overlay.classList.add('active');
      sheet.classList.add('active');
    });

    const score1Input = sheet.querySelector('#score1');
    const score2Input = sheet.querySelector('#score2');

    // Auto-calculate complement
    score1Input.addEventListener('input', () => {
      const v = parseInt(score1Input.value, 10);
      if (!isNaN(v) && v >= 0 && v <= 25) {
        score2Input.value = 25 - v;
      }
    });
    score2Input.addEventListener('input', () => {
      const v = parseInt(score2Input.value, 10);
      if (!isNaN(v) && v >= 0 && v <= 25) {
        score1Input.value = 25 - v;
      }
    });

    // Presets
    sheet.querySelector('#score-presets').addEventListener('click', (e) => {
      const btn = e.target.closest('.score-preset');
      if (!btn) return;
      score1Input.value = btn.dataset.s1;
      score2Input.value = btn.dataset.s2;
    });

    function closeSheet() {
      overlay.classList.remove('active');
      sheet.classList.remove('active');
      setTimeout(() => {
        overlay.remove();
        sheet.remove();
      }, 300);
    }

    overlay.addEventListener('click', closeSheet);
    sheet.querySelector('#score-cancel').addEventListener('click', closeSheet);

    sheet.querySelector('#score-confirm').addEventListener('click', () => {
      const s1 = parseInt(score1Input.value, 10);
      const s2 = parseInt(score2Input.value, 10);

      if (isNaN(s1) || isNaN(s2) || s1 < 0 || s2 < 0) {
        showToast('Both scores must be 0 or higher');
        return;
      }
      if (s1 + s2 !== 25) {
        showToast('Scores must add up to 25');
        return;
      }

      try {
        setMatchScore(tournament, round.roundNumber, match.id, s1, s2);
        closeSheet();
        render();
        State.emit('tournament-changed', tournament);
      } catch (err) {
        showToast(err.message || 'Failed to save score');
      }
    });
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
            <button class="btn btn-danger" style="flex:1" id="dialog-confirm">Confirm</button>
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

  // ─── HTML escape helper ───
  function esc(str) {
    const el = document.createElement('span');
    el.textContent = str || '';
    return el.innerHTML;
  }

  // ─── Confirm dialog with live operation status ───
  // Shows the same confirm prompt, but on confirm keeps the dialog open and
  // renders a checklist of async steps that flip to ✅ / ❌ as they settle.
  // `onConfirm(api)` receives { setStep(id, status, detail) } and returns a
  // promise; the dialog surfaces a Close/Done button once it resolves.
  function showProgressConfirmDialog(title, message, steps, onConfirm) {
    const STATUS_ICON = { pending: '○', running: '⏳', success: '✅', error: '❌' };
    const state = new Map(steps.map(s => [s.id, { ...s, status: 'pending', detail: '' }]));

    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
      <div class="dialog">
        <div class="dialog-header">
          <strong>${esc(title)}</strong>
        </div>
        <div class="dialog-body">
          <p class="text-sm text-secondary mb-md">${esc(message)}</p>
          <div id="dialog-steps" style="display:none;" class="mb-md"></div>
          <div class="flex gap-sm">
            <button class="btn btn-secondary" style="flex:1" id="dialog-cancel">Cancel</button>
            <button class="btn btn-danger" style="flex:1" id="dialog-confirm">Confirm</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('active'));

    const stepsEl = overlay.querySelector('#dialog-steps');
    const cancelBtn = overlay.querySelector('#dialog-cancel');
    const confirmBtn = overlay.querySelector('#dialog-confirm');

    function renderSteps() {
      stepsEl.innerHTML = [...state.values()].map(s => {
        const color = s.status === 'error' ? 'var(--danger, #e53935)'
          : s.status === 'success' ? 'var(--success, #2e7d32)'
          : 'var(--text-primary)';
        const detail = s.status === 'error' && s.detail
          ? `<div style="font-size:var(--font-size-xs);color:var(--danger, #e53935);margin:0 0 4px 22px;white-space:pre-wrap;word-break:break-word;">${esc(s.detail)}</div>`
          : '';
        return `
          <div style="display:flex;align-items:center;gap:8px;padding:3px 0;font-size:var(--font-size-sm);color:${color};">
            <span style="width:16px;text-align:center;">${STATUS_ICON[s.status]}</span>
            <span>${esc(s.label)}</span>
          </div>${detail}`;
      }).join('');
    }

    function setStep(id, status, detail) {
      const s = state.get(id);
      if (!s) return;
      s.status = status;
      if (detail !== undefined && detail !== null) {
        s.detail = detail instanceof Error ? (detail.message || String(detail)) : String(detail);
      }
      renderSteps();
    }

    function close() {
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 300);
    }

    cancelBtn.addEventListener('click', close);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay && confirmBtn.dataset.running !== '1') close();
    });

    confirmBtn.addEventListener('click', async () => {
      if (confirmBtn.dataset.running === '1') return;
      confirmBtn.dataset.running = '1';
      cancelBtn.style.display = 'none';
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Working…';
      stepsEl.style.display = '';
      renderSteps();

      try {
        await onConfirm({ setStep });
      } catch (err) {
        console.warn('[tournament] finish dialog handler failed:', err);
      }

      const anyError = [...state.values()].some(s => s.status === 'error');
      confirmBtn.disabled = false;
      confirmBtn.dataset.running = '0';
      confirmBtn.textContent = anyError ? 'Close' : 'Done';
      confirmBtn.className = anyError ? 'btn btn-secondary' : 'btn btn-primary';
      confirmBtn.style.flex = '1';
      const newBtn = confirmBtn.cloneNode(true);
      confirmBtn.parentNode.replaceChild(newBtn, confirmBtn);
      newBtn.addEventListener('click', close);
      if (!anyError) showToast('Tournament completed!');
    });
  }

  // initLoad() is called at the top of renderTournament

  // Subscribe to external changes
  unsubscribe = State.on('tournament-changed', () => {
    loadTournament();
    render();
  });

  // Cleanup
  return () => {
    if (unsubscribe) unsubscribe();
    cleanupEloChart();
    // Remove any stray sheets/overlays
    document.querySelectorAll('.bottom-sheet-overlay, .bottom-sheet, .dialog-overlay').forEach(el => el.remove());
  };
}
