/**
 * Settings — Elo ratings checkboxes choose which ratings every page shows.
 */
import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('../../js/services/members.js', () => ({
  getMembers: vi.fn(() => ['Mino', 'Alice']),
  addMember: vi.fn(),
  removeMember: vi.fn(),
}));

vi.mock('../../js/services/backend.js', async (importOriginal) => ({
  ...await importOriginal(),
  testConnection: vi.fn().mockResolvedValue({ ok: true, message: '' }),
  onSyncStatus: vi.fn(() => () => {}),
  getSyncStatus: vi.fn(() => 'idle'),
  addPlayerToPlayersJson: vi.fn().mockResolvedValue(undefined),
  schedulePush: vi.fn(),
}));

vi.mock('../../js/components/install-prompt.js', () => ({ isInstalled: vi.fn(() => false) }));
vi.mock('../../js/services/telegram.js', () => ({ sendTelegramTestAlert: vi.fn(), sendTournamentTestAlert: vi.fn() }));
vi.mock('../../js/components/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../../js/components/manual-attendance-dialog.js', () => ({ showManualAttendanceDialog: vi.fn() }));

function makeLocalStorage() {
  let store = {};
  return {
    getItem: (key) => Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; },
    get length() { return Object.keys(store).length; },
    key: (i) => Object.keys(store)[i] ?? null,
  };
}
const localStorageStub = makeLocalStorage();
vi.stubGlobal('localStorage', localStorageStub);

import { renderSettings } from '../../js/pages/settings.js';
import { renderSettings as renderDesktopSettings } from '../../js/desktop/pages/settings.js';
import { Store } from '../../js/store.js';

beforeEach(() => {
  localStorageStub.clear();
  Store.setCurrentUser('Alice');
});

describe.each([['current UI', renderSettings], ['desktop', renderDesktopSettings]])('Settings Elo ratings (%s)', (_, render) => {
  const box = (container, id) => container.querySelector(`#elo-track-${id}`);

  it('starts with only Classic checked and saves changes', () => {
    const container = document.createElement('div');
    render(container, {});
    expect(['classic', 'score', 'team'].map(id => box(container, id).checked)).toEqual([true, false, false]);

    box(container, 'team').checked = true;
    box(container, 'team').dispatchEvent(new Event('change'));
    expect(Store.getEloTracks()).toEqual(['classic', 'team']);
  });

  it('keeps the last checked rating checked', () => {
    const container = document.createElement('div');
    render(container, {});
    box(container, 'classic').checked = false;
    box(container, 'classic').dispatchEvent(new Event('change'));
    expect(box(container, 'classic').checked).toBe(true);
    expect(Store.getEloTracks()).toEqual(['classic']);
  });
});
