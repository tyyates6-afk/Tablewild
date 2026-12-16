const layoutKey = 'tablewild:workspace-layout';
const minWidth = 280;
const maxWidth = 560;
const workspace = document.querySelector('.workspace');
const sidebar = document.getElementById('tabletop-controls');
const separator = document.getElementById('sidebar-resizer');
const labels = document.getElementById('panel-labels');
const desktop = matchMedia('(min-width: 801px)');
const shortTouch = matchMedia('(max-width: 950px) and (max-height: 500px) and (pointer: coarse)');

function readLayout() {
  try {
    const stored = JSON.parse(localStorage.getItem(layoutKey));
    return { width: Number.isFinite(stored?.width) ? stored.width : null, labels: stored?.labels !== false };
  } catch {
    return { width: null, labels: true };
  }
}

const layout = readLayout();
let drag;

function saveLayout() {
  try { localStorage.setItem(layoutKey, JSON.stringify(layout)); } catch { /* Keep the current layout for this visit. */ }
}

function applyLabels() {
  workspace.dataset.panelLabels = String(layout.labels);
  labels.setAttribute('aria-pressed', String(layout.labels));
}

function availableWidth() {
  return Math.max(minWidth, Math.min(maxWidth, Math.floor(innerWidth * .48)));
}

function applyWidth(width) {
  const limit = availableWidth();
  const defaultWidth = parseFloat(getComputedStyle(workspace).getPropertyValue('--sidebar-default-width'));
  const pixels = Math.max(minWidth, Math.min(limit, Math.round(width ?? defaultWidth)));
  if (width === null) workspace.style.removeProperty('--sidebar-width');
  else workspace.style.setProperty('--sidebar-width', `${pixels}px`);
  separator.setAttribute('aria-valuemin', String(minWidth));
  separator.setAttribute('aria-valuemax', String(limit));
  separator.setAttribute('aria-valuenow', String(pixels));
  separator.setAttribute('aria-valuetext', `${pixels} pixels`);
  return pixels;
}

function commitWidth(width) {
  const pixels = applyWidth(width);
  layout.width = width === null ? null : pixels;
  saveLayout();
}

function endDrag(cancel = false) {
  if (!drag) return;
  const { pointerId, preview } = drag;
  drag = null;
  delete separator.dataset.resizing;
  if (separator.hasPointerCapture(pointerId)) separator.releasePointerCapture(pointerId);
  if (cancel) applyWidth(layout.width);
  else if (preview !== null) commitWidth(preview);
}

function updateViewport() {
  separator.hidden = !desktop.matches || shortTouch.matches;
  if (separator.hidden) endDrag(true);
  applyWidth(drag?.preview ?? layout.width);
}

function direction() {
  return getComputedStyle(workspace).direction === 'rtl' ? 1 : -1;
}

separator.addEventListener('pointerdown', (event) => {
  if (drag || !event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  separator.focus({ preventScroll: true });
  separator.setPointerCapture(event.pointerId);
  separator.dataset.resizing = '';
  drag = { pointerId: event.pointerId, origin: event.clientX, width: sidebar.getBoundingClientRect().width, preview: null, direction: direction() };
});

separator.addEventListener('pointermove', (event) => {
  if (drag?.pointerId !== event.pointerId || drag.origin === event.clientX && drag.preview === null) return;
  drag.preview = applyWidth(drag.width + (event.clientX - drag.origin) * drag.direction);
});
separator.addEventListener('pointerup', (event) => { if (drag?.pointerId === event.pointerId) endDrag(); });
separator.addEventListener('pointercancel', (event) => { if (drag?.pointerId === event.pointerId) endDrag(true); });
separator.addEventListener('lostpointercapture', (event) => { if (drag?.pointerId === event.pointerId) endDrag(true); });
separator.addEventListener('dblclick', () => commitWidth(null));

separator.addEventListener('keydown', (event) => {
  if (drag) {
    if (event.key === 'Escape') { event.preventDefault(); endDrag(true); }
    return;
  }
  const current = sidebar.getBoundingClientRect().width;
  const step = (event.shiftKey ? 40 : 16) * direction();
  switch (event.key) {
    case 'ArrowLeft': commitWidth(current - step); break;
    case 'ArrowRight': commitWidth(current + step); break;
    case 'Home': commitWidth(minWidth); break;
    case 'End': commitWidth(availableWidth()); break;
    case 'Enter': commitWidth(null); break;
    default: return;
  }
  event.preventDefault();
});

labels.addEventListener('click', () => {
  layout.labels = !layout.labels;
  applyLabels();
  saveLayout();
});

desktop.addEventListener('change', updateViewport);
shortTouch.addEventListener('change', updateViewport);
window.addEventListener('resize', updateViewport);
document.getElementById('panel-layout-controls').hidden = false;
applyLabels();
updateViewport();
