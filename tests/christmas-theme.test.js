import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { expect, it, vi } from 'vitest';

vi.mock('../js/components/onboarding-dialog.js', () => ({
  getOnboardingStep: () => null,
  showOnboardingDialog: async () => {},
}));

it.for([
  ['/', 'index.html', '.bottom-nav'],
  ['/desktop/', 'desktop/index.html', '.side-nav'],
])('starts %s with the Christmas theme on a direct route visit', async ([path, shell, nav], { onTestFinished }) => {
  const { window } = new JSDOM(readFileSync(shell, 'utf8'), {
    url: `https://mexicano.test${path}#/tournaments`,
  });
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
