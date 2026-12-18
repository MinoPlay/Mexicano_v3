/**
 * Doodle scheduling service.
 * Manages player date availability per month.
 */
import { Store } from '../store.js';
import { State } from '../state.js';
import { writeDoodle } from './local.js';

export function getAllDatesInMonth(year, month) {
  const dates = [];
  const daysInMonth = new Date(year, month, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month - 1, d);
    const dow = date.getDay();
    // Only include Tuesdays (2) and Thursdays (4)
    if (dow !== 2 && dow !== 4) continue;
    const mm = String(month).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    dates.push(`${year}-${mm}-${dd}`);
  }
  return dates;
}

export function getDoodle(year, month, { allowAdminEdit = false } = {}) {
  const yearMonth = `${year}-${String(month).padStart(2, '0')}`;
  const entries = Store.getDoodle(yearMonth);
  const allDates = getAllDatesInMonth(year, month);
  const currentUser = Store.getCurrentUser();
  const canEditAll = allowAdminEdit && Store.isAdministrator();

  return entries.map(entry => {
    const selected = {};
    for (const date of allDates) {
      selected[date] = !!(entry.selectedDates && entry.selectedDates.includes(date));
    }
    return {
      name: entry.name,
      selected,
      allowEdit: canEditAll || entry.name === currentUser
    };
  });
}

export function saveDoodle(playerName, year, month, selectedDates) {
  const yearMonth = `${year}-${String(month).padStart(2, '0')}`;
  const allDates = getAllDatesInMonth(year, month);

  // Validate dates are in the month
  for (const d of selectedDates) {
    if (!allDates.includes(d)) {
      throw new Error(`Date "${d}" is not in ${yearMonth}`);
    }
  }

  const entries = Store.getDoodle(yearMonth);
  const idx = entries.findIndex(e => e.name === playerName);
  const previousDates = idx >= 0 && Array.isArray(entries[idx].selectedDates)
    ? [...entries[idx].selectedDates]
    : [];
  const normalizedSelectedDates = [...selectedDates].sort();
  const entry = { name: playerName, selectedDates: normalizedSelectedDates };

  if (idx >= 0) {
    entries[idx] = entry;
  } else {
    entries.push(entry);
  }

  Store.setDoodle(yearMonth, entries);
  writeDoodle(year, month, entries).catch(e => console.warn('[local] doodle write failed:', e));
  const previousSet = new Set(previousDates);
  const nextSet = new Set(normalizedSelectedDates);
  const selectedAdded = normalizedSelectedDates.filter(d => !previousSet.has(d));
  const selectedRemoved = previousDates.filter(d => !nextSet.has(d)).sort();
  const change = logDoodleChange(playerName, year, month, selectedAdded, selectedRemoved);
  State.emit('doodle-changed', { year, month });
  return change;
}

export function deleteDoodle(playerName, year, month) {
  const yearMonth = `${year}-${String(month).padStart(2, '0')}`;
  const entries = Store.getDoodle(yearMonth);
  const removedEntry = entries.find(e => e.name === playerName);
  const filtered = entries.filter(e => e.name !== playerName);
  Store.setDoodle(yearMonth, filtered);
  const selectedRemoved = Array.isArray(removedEntry?.selectedDates) ? [...removedEntry.selectedDates].sort() : [];
  const change = logDoodleChange(playerName, year, month, [], selectedRemoved);
  State.emit('doodle-changed', { year, month });
  return change;
}

export function logDoodleChange(playerName, year, month, selectedAdded = [], selectedRemoved = []) {
  if (!selectedAdded.length && !selectedRemoved.length) return null;
  const yearMonth = `${year}-${String(month).padStart(2, '0')}`;
  const changelog = Store.getDoodleChangelog(yearMonth);
  const entry = {
    playerName,
    yearMonth,
    year,
    month,
    selectedAdded,
    selectedRemoved,
    timestamp: new Date().toISOString()
  };
  changelog.unshift(entry);
  Store.setDoodleChangelog(yearMonth, changelog);
  return entry;
}

export function getChangelog(year, month) {
  const yearMonth = `${year}-${String(month).padStart(2, '0')}`;
  return Store.getDoodleChangelog(yearMonth);
}

/** Saved sit-out dates for one month: playerName → Set of dates. */
export function getSitOutDates(yearMonth) {
  const byPlayer = {};
  for (const record of Store.getSitOutVolunteers()) {
    if (!record.date.startsWith(`${yearMonth}-`)) continue;
    (byPlayer[record.name] ||= new Set()).add(record.date);
  }
  return byPlayer;
}

/** Menu actions for a clicked cell; null means register directly. */
export function doodleCellActions(isSelected, isSitOut) {
  if (isSitOut) return ['undo-sit-out'];
  if (isSelected) return ['cancel', 'sit-out'];
  return null;
}

/** Apply a Doodle cell action to one player's staged selection and sit-out sets. */
export function applyDoodleAction(selected, sitOuts, date, action) {
  if (action === 'register') {
    selected.add(date);
  } else if (action === 'cancel') {
    selected.delete(date);
  } else if (action === 'sit-out') {
    selected.delete(date);
    sitOuts.add(date);
  } else if (action === 'undo-sit-out') {
    sitOuts.delete(date);
    selected.add(date);
  }
}

/** Sit-out deltas for one player, sorted by date. */
export function diffSitOuts(playerName, original = new Set(), edited = new Set()) {
  return [
    ...[...edited].filter(date => !original.has(date)).map(date => ({ name: playerName, date, volunteered: true })),
    ...[...original].filter(date => !edited.has(date)).map(date => ({ name: playerName, date, volunteered: false })),
  ].sort((a, b) => a.date.localeCompare(b.date));
}

/** Reflect saved sit-out deltas in the Store. */
export function applySitOutChanges(sitOuts) {
  if (!sitOuts.length) return;
  const key = record => `${record.name}|${record.date}`;
  const removed = new Set(sitOuts.filter(change => !change.volunteered).map(key));
  const records = Store.getSitOutVolunteers().filter(record => !removed.has(key(record)));
  for (const change of sitOuts) {
    if (change.volunteered && !records.some(record => key(record) === key(change))) {
      records.push({ playerId: null, name: change.name, date: change.date });
    }
  }
  Store.setSitOutVolunteers(records);
}

