import { Store } from '../store.js';
import { ALT_ELO_TRACKS, altEloKeys } from '../services/elo.js';

export const ELO_TRACK_LABELS = { classic: 'Classic', score: 'Score-based', team: 'Team' };
export const ELO_SHORT_LABELS = { classic: 'Classic', score: 'Score', team: 'Team' };
const SHORT_LABELS = ELO_SHORT_LABELS;

export const enabledEloTracks = () => Store.getEloTracks();

/** Row field holding a track's rating. */
export const eloFieldKey = (track) => (track === 'classic' ? 'elo' : altEloKeys(track).elo);

/** Score-based/Team value and change of a summary, overview or history row. */
export function altEloStats(src = {}) {
  const stats = {};
  for (const track of ALT_ELO_TRACKS) {
    const keys = altEloKeys(track);
    const elo = src[keys.elo];
    if (elo == null) continue;
    stats[keys.elo] = elo;
    stats[keys.delta] = src[keys.delta] ?? (src[keys.previous] == null
      ? null
      : Math.round((elo - src[keys.previous]) * 100) / 100);
  }
  return stats;
}

export function signedElo(delta) {
  return delta == null ? '—' : `${delta > 0 ? '+' : ''}${Number(delta.toFixed(2))}`;
}

/** altEloStats with every change measured from the starting rating (all-time views). */
export function altEloSinceStart(src = {}) {
  const start = Object.fromEntries(ALT_ELO_TRACKS.map(track => [altEloKeys(track).previous, 1000]));
  return altEloStats({ ...src, ...start });
}

/** All-time stats from end-of-date snapshots ({ score, team }) for one player. */
export function latestAltEloStats(altSnapshots, name) {
  const latest = {};
  for (const [track, snapshots] of Object.entries(altSnapshots || {})) {
    const elo = Object.values(snapshots?.[name] || {}).at(-1);
    if (elo != null) latest[altEloKeys(track).elo] = elo;
  }
  return altEloSinceStart(latest);
}

/** Row value of a track: Classic reads `classicKey`, others their own fields. */
export function trackValue(row, track, { delta = false, classicKey = delta ? 'eloChange' : 'elo' } = {}) {
  if (track === 'classic') return row?.[classicKey];
  const keys = altEloKeys(track);
  return row?.[delta ? keys.delta : keys.elo];
}

/** The enabled ratings of a row joined with " / "; a missing value shows as "—". */
export function eloText(row, { delta = false, classicKey, classic, format = delta ? signedElo : Math.round } = {}) {
  return enabledEloTracks().map(track => {
    const value = track === 'classic' && classic !== undefined ? classic : trackValue(row, track, { delta, classicKey });
    if (typeof value === 'string') return value;
    return value == null ? '—' : format(value);
  }).join(' / ');
}

/** Column header for the enabled ratings; Classic alone keeps the page's own label. */
export function eloHeader(classicLabel = 'ELO') {
  const tracks = enabledEloTracks();
  if (tracks.length > 1) return `Elo: ${tracks.map(track => SHORT_LABELS[track]).join(' / ')}`;
  return tracks[0] === 'classic' ? classicLabel : `${SHORT_LABELS[tracks[0]]} Elo`;
}

/**
 * Appends the enabled non-Classic changes to a cell the caller already filled
 * with the Classic change; drops the Classic part when Classic is disabled.
 * Call after the caller has styled the cell.
 */
export function appendAltEloDeltas(cell, row) {
  const tracks = enabledEloTracks();
  let first = !tracks.includes('classic');
  if (first) { cell.textContent = ''; cell.style.color = ''; }
  for (const track of tracks.filter(t => t !== 'classic')) {
    const delta = trackValue(row, track, { delta: true });
    const span = document.createElement('span');
    span.title = `${ELO_TRACK_LABELS[track]} Elo change`;
    span.textContent = signedElo(delta);
    span.style.color = delta > 0 ? 'var(--color-success)'
      : delta < 0 ? 'var(--color-danger)' : 'var(--text-secondary)';
    if (!first) cell.append(' / ');
    cell.append(span);
    first = false;
  }
}

/**
 * Badge HTML for player `i` of one match; `changes` = { classic, score, team }
 * arrays of that match's four changes. One rating uses the page's own badge,
 * several are labeled by rating.
 */
export function eloChangeBadges(changes, i, formatBadge) {
  const shown = enabledEloTracks().filter(track => changes[track]?.[i] != null);
  if (shown.length === 1) return formatBadge(changes[shown[0]][i]);
  return shown.map((track, n) => n === 0
    ? `<span title="${ELO_TRACK_LABELS[track]} Elo">${formatBadge(changes[track][i])}</span>`
    : `<span class="text-secondary" title="${ELO_TRACK_LABELS[track]} Elo">${SHORT_LABELS[track]} ${signedElo(changes[track][i])}</span>`).join(' ');
}

export function buildEloDatasets(history, colorMap, labelFn) {
  const keys = history.dates || history.rounds || [];
  const tracks = enabledEloTracks();
  return Object.entries(history.players || {}).flatMap(([name, points]) => {
    const color = colorMap[name] || '#888';
    return tracks.map((track, n) => {
      const elo = track === 'classic' ? 'elo' : altEloKeys(track).elo;
      const delta = track === 'classic' ? 'delta' : altEloKeys(track).delta;
      return {
        label: tracks.length > 1 ? `${name} · ${SHORT_LABELS[track]}` : name,
        color,
        ...(n > 0 ? { dashed: true } : {}),
        data: points.filter(pt => pt[elo] != null).map(pt => ({
          x: keys.indexOf(pt.date ?? pt.round),
          y: pt[elo],
          delta: pt[delta] ?? 0,
          label: labelFn(pt),
        })),
      };
    });
  });
}
