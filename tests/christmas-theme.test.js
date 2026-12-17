import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { expect, it, vi } from 'vitest';

vi.mock('../js/components/onboarding-dialog.js', () => ({
  getOnboardingStep: () => null,
  showOnboardingDialog: async () => { document.body.dataset.onboardingDone = '1'; },
}));

it.for([
  ['/', 'index.html', '.bottom-nav'],
  ['/desktop/', 'desktop/index.html', '.side-nav'],
])('starts %s with the Christmas theme on a direct route visit', async ([path, shell, nav], { onTestFinished }) => {
  const { window } = new JSDOM(readFileSync(shell, 'utf8'), {
    url: `https://mexicano.test${path}#/tournaments`,
  });
  window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  onTestFinished(() => {
    window.close();
    vi.unstubAllGlobals();
  });
  vi.resetModules();
  for (const key of ['document', 'location', 'localStorage', 'Storage', 'Event', 'navigator']) {
    vi.stubGlobal(key, window[key]);
  }
  vi.stubGlobal('window', window);
  vi.stubGlobal('fetch', async () => Response.json([]));

  await import('../js/app.js');
  await vi.waitFor(() => expect(document.querySelector('[aria-label="Holiday poster"]')).not.toBeNull());
  await vi.waitFor(() => {
    expect(document.querySelector(`${nav} a.active`)?.textContent).toContain('Tournaments');
    expect(document.querySelector('#page-container h1')?.textContent).toContain('Tournaments');
  });
  expect(document.documentElement.hasAttribute('data-christmas-theme')).toBe(true);

  const snow = document.querySelector('.christmas-snow[aria-hidden="true"]');
  expect(snow).not.toBeNull();

  window.location.hash = '#/';
  await vi.waitFor(() => {
    expect(document.querySelector('.home-header #home-title.christmas-hat')?.textContent).toContain('Mexicano');
    expect([...document.querySelectorAll('.christmas-hat:not(#home-title)')].map(heading => heading.textContent))
      .toEqual(['Latest Tournament', 'Current Month']);
  });
  expect(document.querySelector('.christmas-snow')).toBe(snow);
});

it.for([
  ['/', 'index.html', '/desktop/', 'desktop/index.html'],
  ['/desktop/', 'desktop/index.html', '/', 'index.html'],
])('shows the poster once across %s and %s', async ([path, shell, otherPath, otherShell], { onTestFinished }) => {
  const windows = [];
  onTestFinished(() => {
    windows.forEach(window => window.close());
    vi.unstubAllGlobals();
  });

  async function startApp(currentPath, currentShell, dismissed = null) {
    const { window } = new JSDOM(readFileSync(currentShell, 'utf8'), {
      url: `https://mexicano.test${currentPath}#/tournaments`,
    });
    windows.push(window);
    window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    if (dismissed !== null) window.localStorage.setItem('holiday_poster_2026_dismissed', dismissed);
    const rawGetItem = window.Storage.prototype.getItem.bind(window.localStorage);
    vi.resetModules();
    for (const key of ['document', 'location', 'localStorage', 'Storage', 'Event', 'navigator']) {
      vi.stubGlobal(key, window[key]);
    }
    vi.stubGlobal('window', window);
    vi.stubGlobal('fetch', async () => Response.json([]));
    await import('../js/app.js');
    await vi.waitFor(() => expect(window.document.body.dataset.onboardingDone).toBe('1'));
    await Promise.resolve();
    return { window, rawGetItem };
  }

  const { window: first, rawGetItem } = await startApp(path, shell);
  await vi.waitFor(() => expect(first.document.querySelector('[role="dialog"][aria-label="Holiday poster"]')).not.toBeNull());
  const dialog = first.document.querySelector('[role="dialog"][aria-label="Holiday poster"]');
  expect(dialog.querySelector('img').src).toMatch(/\/assets\/holiday-padel-2026\.png$/);
  expect(dialog.style.margin).toBe('auto');
  expect(first.localStorage.getItem('holiday_poster_2026_dismissed')).toBeNull();

  const { window: reloaded, rawGetItem: reloadedRawGetItem } = await startApp(path, shell, rawGetItem('holiday_poster_2026_dismissed'));
  await vi.waitFor(() => expect(reloaded.document.querySelector('[aria-label="Holiday poster"]')).not.toBeNull());
  const reloadedDialog = reloaded.document.querySelector('[aria-label="Holiday poster"]');
  const close = reloadedDialog.querySelector('button[aria-label="Close holiday poster"]');
  expect(close).not.toBeNull();
  expect(reloaded.document.activeElement).toBe(close);
  if (path === '/') close.click();
  else reloadedDialog.dispatchEvent(new reloaded.Event('cancel', { cancelable: true }));
  expect(reloaded.document.querySelector('[role="dialog"][aria-label="Holiday poster"]')).toBeNull();
  expect(reloaded.localStorage.getItem('holiday_poster_2026_dismissed')).toBe('1');
  expect(reloadedRawGetItem('holiday_poster_2026_dismissed')).toBe('1');

  const { window: second } = await startApp(otherPath, otherShell, reloadedRawGetItem('holiday_poster_2026_dismissed'));
  await vi.waitFor(() => expect(second.document.querySelector('#page-container h1')).not.toBeNull());
  expect(second.document.querySelector('[role="dialog"][aria-label="Holiday poster"]')).toBeNull();
});
