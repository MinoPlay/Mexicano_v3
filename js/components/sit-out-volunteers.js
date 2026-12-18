/**
 * Volunteering column for the Attendance statistics table: all-time count of
 * Doodle sit-out volunteers per player, with a dialog listing the dates.
 * Shared by both Attendance layouts.
 */
import { Store } from '../store.js';
import { summarizeSitOutVolunteers } from '../services/attendance.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const formatDate = (date) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

const datesByName = (records) => new Map(summarizeSitOutVolunteers(records).map(row => [row.name, row.dates]));

const localDateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function filterVolunteering(state, days) {
  if (!(state instanceof Map) || days === 0) return state;
  const today = new Date();
  const end = localDateKey(today);
  today.setDate(today.getDate() - days + 1);
  const start = localDateKey(today);
  return new Map([...state].map(([name, dates]) => [name, dates.filter(date => date >= start && date <= end)]));
}

export function createVolunteeringPeriodFilter(onChange) {
  const label = document.createElement('label');
  label.className = 'flex items-center gap-sm mb-sm';
  label.textContent = 'Volunteering period';
  const select = document.createElement('select');
  select.style.width = 'auto';
  for (const [days, text] of [[0, 'All-time'], [30, 'Last 30 days'], [60, 'Last 60 days']]) {
    const option = document.createElement('option');
    option.value = String(days);
    option.textContent = text;
    select.appendChild(option);
  }
  select.addEventListener('change', () => onChange(Number(select.value)));
  label.appendChild(select);
  return label;
}

/** Calls `onChange` with null (loading), 'error', or a Map name → dates. */
export function watchVolunteering(onChange) {
  if (!Store.getSupabaseConfig()) {
    onChange(datesByName(Store.getSitOutVolunteers()));
    return;
  }
  onChange(null);
  import('../services/backend.js')
    .then(({ loadSitOutVolunteers }) => loadSitOutVolunteers())
    .then(records => onChange(datesByName(records)))
    .catch(() => onChange('error'));
}

/** Sort value for a player's Volunteering cell. */
export function volunteeringCount(state, name) {
  return state instanceof Map ? (state.get(name)?.length || 0) : -1;
}

export function fillVolunteeringCell(td, state, name) {
  if (state === null) {
    td.textContent = '…';
    return;
  }
  if (state === 'error') {
    td.textContent = '—';
    td.title = 'Failed to load sit-out volunteers';
    return;
  }
  const dates = state.get(name) || [];
  if (!dates.length) {
    td.textContent = '0';
    return;
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn-ghost btn-sm volunteering-link';
  button.textContent = String(dates.length);
  button.addEventListener('click', () => showVolunteeringDates(name, dates));
  td.appendChild(button);
}

function showVolunteeringDates(name, dates) {
  const overlay = document.createElement('div');
  overlay.className = 'dialog-overlay active';
  const dialog = document.createElement('div');
  dialog.className = 'dialog';
  dialog.style.maxHeight = '60dvh';
  dialog.innerHTML = `
    <div class="dialog-header">
      <h2 style="font-size:var(--font-size-lg);font-weight:var(--font-weight-semibold)"></h2>
      <button class="btn btn-ghost btn-sm dialog-close">✕</button>
    </div>
    <div class="dialog-body">
      <div style="display:flex;flex-direction:column;gap:var(--space-xs)">
        ${dates.map(date => `<div class="leaderboard-item"><span class="leaderboard-name">${formatDate(date)}</span></div>`).join('')}
      </div>
    </div>
  `;
  dialog.querySelector('h2').textContent = `${name} volunteered to sit out`;
  dialog.querySelector('.dialog-close').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
}
