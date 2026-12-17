import { Store } from '../store.js';
import { showToast } from './toast.js';
import { ELO_TRACK_LABELS } from './elo.js';

const DESCRIPTIONS = {
  classic: 'Win or lose against each opponent\'s rating; the score margin is ignored.',
  score: 'Your team\'s share of the 25 points versus what the matchup predicts. A narrow win can cost Elo.',
  team: 'Win or lose against the average ratings of both teams. A win always gains; the score is ignored.',
};

export const ELO_TRACK_SETTINGS_HTML = `
      <div class="settings-section" id="elo-tracks-section">
        <div class="settings-section-title">Elo Ratings</div>
        <p class="text-sm text-secondary" style="margin-bottom:var(--space-sm);">
          Choose which ratings are shown wherever Elo appears on this device.
        </p>
        ${Object.entries(ELO_TRACK_LABELS).map(([track, label]) => `
        <label class="flex gap-sm" style="cursor:pointer;align-items:flex-start;margin-bottom:var(--space-sm);">
          <input type="checkbox" id="elo-track-${track}" value="${track}" style="width:auto;margin-top:3px;" />
          <span><b>${label}</b><br><span class="text-sm text-secondary">${DESCRIPTIONS[track]}</span></span>
        </label>`).join('')}
      </div>`;

export function bindEloTrackSettings(container) {
  const boxes = [...container.querySelectorAll('#elo-tracks-section input[type="checkbox"]')];
  const enabled = new Set(Store.getEloTracks());
  for (const box of boxes) {
    box.checked = enabled.has(box.value);
    box.addEventListener('change', () => {
      const tracks = boxes.filter(b => b.checked).map(b => b.value);
      if (!tracks.length) {
        box.checked = true;
        showToast('Keep at least one Elo rating');
        return;
      }
      Store.setEloTracks(tracks);
      showToast('Elo ratings updated');
    });
  }
}
