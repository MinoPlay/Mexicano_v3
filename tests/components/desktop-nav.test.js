import { describe, expect, it, vi } from 'vitest';
import { renderNav } from '../../js/desktop/components/nav.js';

describe('Desktop navigation', () => {
  it.each([
    ['/Mexicano_v3/desktop/?example=1#/players', '/Mexicano_v3/'],
    ['/Mexicano_v3/preview/my-branch/desktop/#/players', '/Mexicano_v3/preview/my-branch/'],
  ])('links from %s to the matching Mobile UI home', (desktopUrl, mobileHome) => {
    const url = new URL(desktopUrl, window.location.href);
    vi.stubGlobal('location', url);

    try {
      const nav = renderNav();
      const mobileLink = nav.querySelector('[aria-label="Mobile UI"]');
      expect(mobileLink).not.toBeNull();
      expect(mobileLink.getAttribute('href')).toBe(mobileHome);
      expect(mobileLink.querySelector('.side-nav-label').textContent).toBe('Mobile UI');
      expect(nav.querySelector('.side-nav-items').firstElementChild).toBe(mobileLink);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
