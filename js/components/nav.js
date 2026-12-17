import { Store } from '../store.js';

const NAV_ITEMS = [
  { path: '/', icon: '🏠', label: 'Home' },
  { path: '/tournaments', icon: '📋', label: 'Tournaments' },
  { path: '/statistics', icon: '📊', label: 'Stats' },
  { path: '/elo-charts', icon: '📈', label: 'ELO' },
  { path: '/doodle', icon: '🗓️', label: 'Doodle' },
  { path: '/logs', icon: '📝', label: 'Logs' },
  { path: '/settings', icon: '⚙️', label: 'Settings' }
];

export function renderNav() {
  const nav = document.createElement('nav');
  nav.className = 'bottom-nav';
  nav.setAttribute('aria-label', 'Main navigation');

  function renderItems() {
    const visibleItems = NAV_ITEMS.filter(item =>
      item.path !== '/logs' || (Store.isAdministrator() && Store.isLogsEnabled())
    );

    nav.innerHTML = visibleItems.map(item => `
      <a href="#${item.path}" class="nav-item" data-path="${item.path}" aria-label="${item.label}">
        <span class="nav-item-icon" aria-hidden="true">${item.icon}</span>
        <span>${item.label}</span>
      </a>
    `).join('');

    updateActive();
  }

  // Update active state
  function updateActive() {
    const hash = window.location.hash.slice(1) || '/';
    const currentPath = hash.split('?')[0];
    nav.querySelectorAll('.nav-item').forEach(el => {
      const path = el.dataset.path;
      const isActive = path === '/'
        ? currentPath === '/'
        : currentPath.startsWith(path);
      el.classList.toggle('active', isActive);
      if (isActive) {
        el.setAttribute('aria-current', 'page');
      } else {
        el.removeAttribute('aria-current');
      }
    });
  }

  updateActive();
  window.addEventListener('hashchange', updateActive);

  renderItems();
  window.addEventListener('mexicano:user-changed', renderItems);

  return nav;
}

export function renderHeader(title, rightContent = '') {
  return `
    <header class="page-header">
      <div class="page-header-content">
        <h1 class="page-header-title">${title}</h1>
      </div>
      <div class="page-header-actions">${rightContent}</div>
    </header>
  `;
}
