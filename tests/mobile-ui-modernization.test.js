import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderHeader, renderNav } from '../js/components/nav.js';

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8');

describe('mobile UI modernization', () => {
  let dom;

  beforeEach(() => {
    dom = new JSDOM('<!doctype html><body></body>', {
      url: 'https://example.test/Mexicano_v3/#/tournaments',
    });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
  });

  afterEach(() => {
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
  });

  it('defines the shared modern surface, focus, safe-area, and motion tokens', () => {
    const variables = read('css/variables.css');
    const base = read('css/base.css');

    for (const token of [
      '--bg-elevated',
      '--bg-subtle',
      '--border-strong',
      '--shadow-card',
      '--motion-enter',
    ]) {
      expect(variables).toContain(token);
    }

    expect(base).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px/s);
    expect(base).toMatch(/prefers-reduced-motion:\s*reduce/);
    expect(base).toMatch(/\.page-header\s*\{[^}]*safe-area-inset-top/s);
  });

  it('exposes current navigation semantics and hides decorative icons', () => {
    const nav = renderNav();
    document.body.append(nav);

    const active = nav.querySelector('[data-path="/tournaments"]');
    expect(active.classList.contains('active')).toBe(true);
    expect(active.getAttribute('aria-current')).toBe('page');
    expect(active.querySelector('.nav-item-icon').getAttribute('aria-hidden')).toBe('true');
    expect(nav.querySelector('[data-path="/"]').hasAttribute('aria-current')).toBe(false);
  });

  it('renders consistent page-header content primitives', () => {
    const markup = renderHeader('Tournament', '<button type="button">Refresh</button>');
    const container = document.createElement('div');
    container.innerHTML = markup;

    expect(container.querySelector('.page-header-title').textContent).toBe('Tournament');
    expect(container.querySelector('.page-header-actions button').textContent).toBe('Refresh');
  });

  it('applies the surface and overflow system across all mobile route content', () => {
    const base = read('css/base.css');
    const components = read('css/components.css');
    const pages = read('css/pages.css');

    expect(base).toMatch(/html\s*\{[^}]*overflow-x:\s*hidden/s);
    expect(components).toMatch(
      /:is\(\.form-group,\s*\.settings-section,\s*\.info-box,\s*\.match-card\)\s*\{[^}]*min-width:\s*0/s,
    );
    expect(base).toMatch(/input,\s*select,\s*textarea\s*\{[^}]*min-height:\s*var\(--tap-target\)/s);
    expect(pages).toMatch(
      /:is\(\.settings-section,\s*\.info-box,\s*\.match-card,\s*\.tournament-list-item\)\s*\{[^}]*background:\s*var\(--bg-elevated\)/s,
    );
    expect(pages).toMatch(/\.page-content > \*\s*\{\s*min-width:\s*0;/);
  });

  it('uses dedicated modern card markup on Home instead of one-off edge-to-edge styles', () => {
    const home = read('js/pages/home.js');

    expect(home).toContain('class="page-content home-content"');
    expect(home).toContain('class="card home-live-card"');
    expect(home.match(/class="card home-summary-card"/g)).toHaveLength(2);
    expect(home).not.toContain('border-radius:0');
  });

  it('keeps Home data surfaces full-width instead of adding another inset wrapper', () => {
    const pages = read('css/pages.css');

    expect(pages).toMatch(/\.home-content\s*\{[^}]*padding-inline:\s*0/s);
    expect(pages).toMatch(
      /\.home-summary-card\s*\{[^}]*width:\s*100%[^}]*border-radius:\s*0[^}]*border-inline:\s*0/s,
    );
    expect(pages).toMatch(
      /#page-container:has\(> \.home-content\)\s*\{[^}]*padding-inline:\s*0/s,
    );
  });

  it('lets long paired Settings actions wrap without exceeding the phone viewport', () => {
    const pages = read('css/pages.css');

    expect(pages).toMatch(/\.settings-section \.flex\s*\{[^}]*flex-wrap:\s*wrap/s);
    expect(pages).toMatch(
      /\.settings-section \.flex > \.btn\s*\{[^}]*flex:\s*1 1 9rem !important[^}]*white-space:\s*normal/s,
    );
  });

  it('insets Home ELO changes from the right edge without narrowing the cards', () => {
    const pages = read('css/pages.css');

    expect(pages).toMatch(
      /\.home-summary-card \.data-table :is\(th, td\):last-child\s*\{[^}]*padding-right:\s*var\(--space-sm\)/s,
    );
  });
});
