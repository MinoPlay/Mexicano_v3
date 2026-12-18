/**
 * Small popup menu for a Doodle cell: cancel a registration, volunteer to sit
 * out, or undo a sit-out. Only one menu is open at a time.
 */

const LABELS = {
  cancel: 'Cancel registration',
  'sit-out': 'Volunteered to sit out',
  'undo-sit-out': 'Undo sit-out',
};

let dismissListener = null;

export function closeDoodleCellMenu() {
  document.querySelector('.doodle-cell-menu')?.remove();
  if (dismissListener) {
    document.removeEventListener('click', dismissListener, true);
    dismissListener = null;
  }
}

export function openDoodleCellMenu(anchor, actions, onSelect) {
  closeDoodleCellMenu();
  const menu = document.createElement('div');
  menu.className = 'doodle-cell-menu';
  menu.setAttribute('role', 'menu');
  for (const action of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-ghost btn-sm';
    button.dataset.action = action;
    button.textContent = LABELS[action];
    button.addEventListener('click', () => {
      closeDoodleCellMenu();
      onSelect(action);
    });
    menu.appendChild(button);
  }
  const rect = anchor.getBoundingClientRect();
  menu.style.top = `${rect.bottom + window.scrollY + 4}px`;
  menu.style.left = `${rect.left + window.scrollX}px`;
  document.body.appendChild(menu);

  // Registered during the opening click, so it only reacts to later clicks.
  dismissListener = (event) => {
    if (!menu.contains(event.target)) closeDoodleCellMenu();
  };
  document.addEventListener('click', dismissListener, true);
  return menu;
}
