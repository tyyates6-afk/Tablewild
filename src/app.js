import { createBoard } from './board.js';
import { setupDice } from './dice.js';
import { createCampaign, exportTable, importTable, initializeCampaigns, listCampaigns, loadCampaign, patchCampaign, saveTable } from './storage.js';
import { setupCampaignHome } from './home.js';

const $ = (id) => document.getElementById(id);
const STARTER_MAP = {
  name: 'Ashenwatch Ruins',
  width: 1536,
  height: 1024,
  url: './assets/ashenwatch.webp',
};
const STARTER_TOKENS = [
  { id: 'scout', name: 'Scout', x: 736, y: 736, size: 1, color: '#70dbc0' },
  { id: 'warden', name: 'Warden', x: 864, y: 672, size: 1, color: '#ccaaff' },
  { id: 'sentinel', name: 'Sentinel', x: 736, y: 352, size: 1, color: '#f7ad83' },
];
const IMAGE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};
const MAP_LIMIT = 32 * 1024 * 1024;
const PORTRAIT_LIMIT = 8 * 1024 * 1024;
const DEFAULT_COLORS = ['#77d7be', '#bfa5ff', '#f7ad83', '#88b7f3', '#ed91ac'];

const defaultGrid = () => ({ size: 64, offsetX: 0, offsetY: 0, visible: true, snap: true, opacity: 0.32 });
const state = {
  map: STARTER_MAP,
  mapFile: null,
  grid: defaultGrid(),
  tokens: STARTER_TOKENS.map((token) => ({ ...token })),
  diceHistory: [],
  selectedTokenId: null,
  alignmentPoints: [],
};
const tabNames = ['dice', 'tokens', 'grid'];
const tabs = tabNames.map((name) => $(`${name}-tab`));
const tokenButtons = new Map();
let activeTab = 'dice';
let mode = 'select';
let gridDraft = null;
let editingTokenId = null;
let tokenDialogSession = 0;
let changes = 0;
let savedChanges = 0;
let saving = false;
let hasSavedTable = false;
let tableFileBusy = false;
let toastTimeout;
const workspace = document.querySelector('.workspace');
const params = new URLSearchParams(location.search);
const campaignParam = params.get('campaign');
const viewMode = params.get('mode') === 'player' ? 'player' : 'gm';
let currentCampaignId = null;

const board = createBoard({
  viewport: $('viewport'),
  world: $('world'),
  mapImage: $('map-image'),
  gridLayer: $('grid-layer'),
  tokenLayer: $('token-layer'),
  alignmentLayer: $('alignment-layer'),
  gridEditLayer: $('grid-edit-layer'),
  onSelect: selectToken,
  onTokenMove: moveToken,
  onAlignPoint: takeAlignmentPoint,
  onGridAdjust: previewGridAdjustment,
  onZoom: (scale) => { $('zoom-level').textContent = `${Math.round(scale * 100)}%`; },
  onPointer: showCoordinates,
});
const dice = setupDice({
  panel: $('dice-panel'),
  onChange: (history) => {
    state.diceHistory = history;
    markChanged();
  },
});

function snapshot() {
  return {
    mapFile: state.mapFile,
    mapName: state.map.name,
    grid: state.grid,
    tokens: state.tokens,
    diceHistory: state.diceHistory,
  };
}

function saveStatus(text, status, title = '') {
  $('save-text').textContent = text;
  $('save-status').dataset.status = status;
  $('save-status').title = title;
}

function markChanged() {
  changes += 1;
  saveStatus('Saving…', 'saving');
  void writeChanges();
}

async function writeChanges() {
  if (saving) return;
  saving = true;
  try {
    while (savedChanges !== changes) {
      const revision = changes;
      if (currentCampaignId) {
        await patchCampaign(currentCampaignId, snapshot());
      } else {
        await saveTable(snapshot());
      }
      savedChanges = revision;
    }
    hasSavedTable = true;
    saveStatus('Saved locally', 'saved');
  } catch (error) {
    saveStatus('Save unavailable', 'error', error.message);
  } finally {
    saving = false;
  }
}

function toast(message) {
  clearTimeout(toastTimeout);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimeout = setTimeout(() => { $('toast').hidden = true; }, 4200);
}

function setError(id, message = '') {
  $(id).textContent = message;
  $(id).hidden = !message;
}

function render() {
  $('map-title').textContent = state.map.name;
  $('map-detail').textContent = state.mapFile
    ? `${state.map.width.toLocaleString()} × ${state.map.height.toLocaleString()} px`
    : 'Starter battlemap';
  renderGridSettings();
  renderTokens();
  renderBoard();
}

function currentGrid() {
  return gridDraft ?? state.grid;
}

function renderBoard() {
  board.render(gridDraft ? { ...state, grid: gridDraft } : state);
}

function floorCell(pixel, offset) {
  return Math.floor((pixel - offset) / currentGrid().size) + 1;
}

function showCoordinates(x, y) {
  const { offsetX, offsetY } = currentGrid();
  $('board-coordinates').textContent = x === null
    ? '—'
    : `Col ${floorCell(x, offsetX)}, row ${floorCell(y, offsetY)}`;
}

function setTab(name, focus = false) {
  if (activeTab === 'grid' && name !== 'grid') stopGridTool();
  activeTab = name;
  for (const tabName of tabNames) {
    const selected = tabName === activeTab;
    const tab = $(`${tabName}-tab`);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $(`${tabName}-panel`).hidden = !selected;
    if (selected && focus) tab.focus();
  }
  $('grid-tool').setAttribute('aria-pressed', String(name === 'grid'));
}

function setMode(nextMode) {
  mode = nextMode;
  board.setMode(mode);
  $('select-tool').setAttribute('aria-pressed', String(mode === 'select'));
  $('pan-tool').setAttribute('aria-pressed', String(mode === 'pan'));
}

function selectTool(nextMode) {
  stopGridTool();
  setMode(nextMode);
}

function renderGridSettings() {
  const grid = currentGrid();
  $('grid-visible').checked = grid.visible;
  $('grid-snap').checked = grid.snap;
  $('grid-size').value = rounded(grid.size);
  $('grid-x').value = rounded(grid.offsetX);
  $('grid-y').value = rounded(grid.offsetY);
  const opacity = Math.round(grid.opacity * 100);
  $('grid-opacity').value = opacity;
  $('grid-opacity-value').textContent = `${opacity}%`;
  $('grid-readout').textContent = grid.visible ? `${rounded(grid.size)} px grid` : 'Grid hidden';
}

function updateGrid(patch) {
  if (gridDraft) {
    previewGridAdjustment(patch);
    return;
  }
  state.grid = { ...state.grid, ...patch };
  renderGridSettings();
  renderBoard();
  markChanged();
}

function stopGridTool() {
  if (mode === 'align') stopAlignment();
  if (mode === 'grid-edit') finishGridAdjustment();
}

function startGridAdjustment() {
  if (gridDraft) return;
  stopGridTool();
  setTab('grid');
  gridDraft = { ...state.grid, visible: true };
  setMode('grid-edit');
  $('grid-adjust-banner').hidden = false;
  $('adjust-grid').setAttribute('aria-pressed', 'true');
  renderGridSettings();
  renderBoard();
  revealMap();
}

function previewGridAdjustment(patch) {
  if (!gridDraft) return;
  gridDraft = { ...gridDraft, ...patch };
  renderGridSettings();
  renderBoard();
}

function finishGridAdjustment(apply = false, focus = false) {
  if (!gridDraft) return;
  const adjusted = gridDraft;
  gridDraft = null;
  setMode('select');
  $('grid-adjust-banner').hidden = true;
  $('adjust-grid').setAttribute('aria-pressed', 'false');
  if (apply) {
    const size = rounded(adjusted.size);
    updateGrid({
      ...adjusted,
      size,
      offsetX: rounded(adjusted.offsetX % size),
      offsetY: rounded(adjusted.offsetY % size),
    });
    toast('Grid adjustment saved');
  } else {
    renderGridSettings();
    renderBoard();
  }
  if (focus) $('viewport').focus({ preventScroll: true });
}

function revealMap() {
  const viewport = $('viewport');
  viewport.focus({ preventScroll: true });
  viewport.scrollIntoView({ block: 'nearest' });
}

function stopAlignment() {
  state.alignmentPoints = [];
  setMode('select');
  $('alignment-banner').hidden = true;
  $('calibrate-grid').disabled = false;
  renderBoard();
}

function startAlignment() {
  stopGridTool();
  setTab('grid');
  setMode('align');
  state.alignmentPoints = [];
  $('alignment-banner').hidden = false;
  $('calibrate-grid').disabled = true;
  $('alignment-cue').textContent = 'Click the first grid intersection.';
  renderBoard();
  revealMap();
}

function alignmentDistance([start, end]) {
  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  return { distance: Math.max(dx, dy), drift: Math.min(dx, dy), axis: dx >= dy ? 'horizontal' : 'vertical' };
}

function takeAlignmentPoint(x, y) {
  if (mode !== 'align' || state.alignmentPoints.length >= 2) return;
  const points = [...state.alignmentPoints, { x, y }];
  if (points.length === 1) {
    state.alignmentPoints = points;
    $('alignment-cue').textContent = 'Click another intersection in the same row or column.';
    renderBoard();
    return;
  }

  const { axis, distance, drift } = alignmentDistance(points);
  if (distance < 8 || drift > Math.max(7, distance * 0.15)) {
    $('alignment-cue').textContent = 'Choose a farther intersection in the same row or column.';
    return;
  }

  state.alignmentPoints = points;
  renderBoard();
  $('alignment-distance-help').textContent = `The ${axis} distance is ${Math.round(distance)} map pixels. Enter how many grid squares it spans.`;
  $('alignment-squares').value = Math.max(1, Math.round(distance / state.grid.size));
  setError('alignment-error');
  $('alignment-dialog').showModal();
  $('alignment-squares').select();
}

function rounded(value) {
  return Math.round(value * 10) / 10;
}

function offsetInCell(value, size) {
  return (value % size + size) % size;
}

function completeAlignment(event) {
  event.preventDefault();
  const firstPoint = state.alignmentPoints[0];
  const { distance } = alignmentDistance(state.alignmentPoints);
  const size = rounded(distance / $('alignment-squares').valueAsNumber);
  if (!Number.isFinite(size) || size < 8 || size > 512) {
    setError('alignment-error', 'The resulting cell size must be between 8 and 512 map pixels.');
    return;
  }
  updateGrid({
    size,
    offsetX: rounded(offsetInCell(firstPoint.x, size)),
    offsetY: rounded(offsetInCell(firstPoint.y, size)),
    visible: true,
  });
  $('alignment-dialog').close();
  toast('Grid aligned');
}

function initials(name) {
  return name.trim().split(/\s+/u).slice(0, 2).map((word) => Array.from(word)[0]).join('').toUpperCase();
}

function makeTokenRow(id) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  const avatar = document.createElement('span');
  const text = document.createElement('span');
  const name = document.createElement('span');
  const detail = document.createElement('span');
  button.type = 'button';
  button.className = 'token-row';
  avatar.className = 'token-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  text.className = 'token-row-text';
  name.className = 'token-row-name';
  detail.className = 'token-row-detail';
  text.append(name, detail);
  button.append(avatar, text);
  item.append(button);
  button.addEventListener('click', () => selectToken(id));
  $('token-list').append(item);
  return { item, button, avatar, name, detail, image: null, portrait: null };
}

function renderTokens() {
  const list = $('token-list');
  const tokenIds = new Set(state.tokens.map(({ id }) => id));
  for (const [id, row] of tokenButtons) {
    if (!tokenIds.has(id)) {
      row.item.remove();
      tokenButtons.delete(id);
    }
  }
  list.querySelector('.empty-tokens')?.remove();
  if (!state.tokens.length) {
    const empty = document.createElement('li');
    empty.className = 'empty-tokens';
    empty.textContent = 'Add a token to place it on the map.';
    list.append(empty);
  }
  for (const token of state.tokens) {
    let row = tokenButtons.get(token.id);
    if (!row) {
      row = makeTokenRow(token.id);
      tokenButtons.set(token.id, row);
    }
    row.button.setAttribute('aria-pressed', String(token.id === state.selectedTokenId));
    row.avatar.style.setProperty('--token-color', token.color);
    row.name.textContent = token.name;
    row.detail.textContent = token.size === 1 ? '1 square' : `${token.size === 0.5 ? '½' : token.size} squares`;
    if (token.image) {
      if (!row.portrait) {
        row.portrait = document.createElement('img');
        row.portrait.alt = '';
        row.avatar.replaceChildren(row.portrait);
      }
      if (row.image !== token.image) row.portrait.src = token.image;
      row.image = token.image;
    } else {
      row.portrait = null;
      row.image = null;
      row.avatar.textContent = initials(token.name);
    }
  }
  $('token-actions').hidden = !state.selectedTokenId;
}

function selectToken(id) {
  if (state.selectedTokenId === id) return;
  state.selectedTokenId = id;
  renderTokens();
  renderBoard();
}

function selectedToken() {
  return state.tokens.find((token) => token.id === state.selectedTokenId);
}

function moveToken(id, x, y) {
  state.tokens = state.tokens.map((token) => token.id === id ? { ...token, x, y } : token);
  renderBoard();
  markChanged();
}

function colorForInput(color) {
  if (color.length <= 5) return '#' + [...color.slice(1, 4)].map((channel) => channel.repeat(2)).join('');
  return color.slice(0, 7);
}

function openTokenDialog(token) {
  stopGridTool();
  tokenDialogSession += 1;
  editingTokenId = token?.id ?? null;
  $('token-form').reset();
  $('save-token').disabled = false;
  const select = $('token-size');
  select.querySelector('[data-custom-size]')?.remove();
  if (token && !Array.from(select.options).some((option) => Number(option.value) === token.size)) {
    const custom = new Option(`${token.size} squares`, token.size);
    custom.dataset.customSize = '';
    select.add(custom);
  }
  $('token-dialog-title').textContent = token ? 'Edit token' : 'Add token';
  $('save-token').textContent = token ? 'Save changes' : 'Add token';
  $('delete-token').hidden = !token;
  $('remove-portrait').hidden = !token?.image;
  $('token-name').value = token?.name ?? '';
  select.value = String(token?.size ?? 1);
  $('token-color').value = token ? colorForInput(token.color) : DEFAULT_COLORS[state.tokens.length % DEFAULT_COLORS.length];
  setError('token-error');
  $('token-dialog').showModal();
  $('token-name').focus();
}

function imageBlob(file, limit) {
  const namedType = IMAGE_TYPES[file.name.split('.').at(-1).toLowerCase()];
  const type = Object.values(IMAGE_TYPES).includes(file.type) ? file.type : namedType;
  if (!type) throw new Error('Choose a PNG, JPEG, WebP, GIF, or AVIF image.');
  if (file.size > limit) throw new Error(`The image is larger than ${limit / 1024 / 1024} MB.`);
  return file.type === type ? file : file.slice(0, file.size, type);
}

async function decodeImage(url) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return image;
  } catch {
    throw new Error('This image could not be opened.');
  }
}

async function preparePortrait(file) {
  const objectUrl = URL.createObjectURL(imageBlob(file, PORTRAIT_LIMIT));
  try {
    const image = await decodeImage(objectUrl);
    const ratio = Math.min(1, 192 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.9);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function submitToken(event) {
  event.preventDefault();
  const name = $('token-name').value.trim();
  if (!name) {
    setError('token-error', 'Enter a token name.');
    return;
  }
  const original = state.tokens.find((token) => token.id === editingTokenId);
  const session = tokenDialogSession;
  const portrait = $('token-image').files[0];
  const submit = $('save-token');
  submit.disabled = true;
  try {
    const image = portrait
      ? await preparePortrait(portrait)
      : ($('token-remove-image').checked ? undefined : original?.image);
    if (!$('token-dialog').open || tokenDialogSession !== session) return;

    const token = {
      id: original?.id ?? crypto.randomUUID(),
      x: original?.x ?? state.map.width / 2,
      y: original?.y ?? state.map.height / 2,
      name,
      color: $('token-color').value,
      size: Number($('token-size').value),
      image,
    };
    if (!original || token.size !== original.size) Object.assign(token, board.positionWithinMap(token, token.x, token.y));
    state.tokens = original ? state.tokens.map((item) => item.id === original.id ? token : item) : [...state.tokens, token];
    state.selectedTokenId = token.id;
    $('token-dialog').close();
    setTab('tokens');
    render();
    if (!original) board.centerOn(token.x, token.y);
    tokenButtons.get(token.id)?.button.focus({ preventScroll: true });
    markChanged();
  } catch (error) {
    if (tokenDialogSession === session) setError('token-error', error.message);
  } finally {
    if (tokenDialogSession === session) submit.disabled = false;
  }
}

function deleteToken() {
  state.tokens = state.tokens.filter((token) => token.id !== editingTokenId);
  state.selectedTokenId = null;
  $('token-dialog').close();
  render();
  $('manage-add-token').focus({ preventScroll: true });
  markChanged();
}

async function makeUploadMap(blob, name) {
  const url = URL.createObjectURL(blob);
  try {
    const image = await decodeImage(url);
    return { url, name, width: image.naturalWidth, height: image.naturalHeight };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function swapMap(map, blob) {
  stopGridTool();
  if (state.mapFile) URL.revokeObjectURL(state.map.url);
  state.map = map;
  state.mapFile = blob;
  state.alignmentPoints = [];
  render();
}

async function uploadMap(file) {
  const blob = imageBlob(file, MAP_LIMIT);
  const name = file.name.replace(/\.[^.]+$/u, '').replace(/[_-]+/gu, ' ').trim() || 'Imported map';
  const map = await makeUploadMap(blob, name);
  swapMap(map, blob);
  state.tokens = state.tokens.map((token) => ({ ...token, ...board.positionWithinMap(token, token.x, token.y) }));
  render();
  markChanged();
  toast(`Imported ${name}`);
}

async function restoreTable(table) {
  const mapFile = table.mapFile || null;
  const map = mapFile
    ? await makeUploadMap(mapFile, table.mapName || 'Imported map')
    : { ...STARTER_MAP, name: table.mapName || STARTER_MAP.name };
  state.grid = table.grid ?? defaultGrid();
  state.tokens = table.tokens ?? [];
  state.diceHistory = table.diceHistory ?? [];
  state.selectedTokenId = null;
  dice.setHistory(state.diceHistory);
  swapMap(map, mapFile);
}

async function handleTableFiles(input, callback) {
  const file = input.files[0];
  input.value = '';
  if (!file || tableFileBusy) return;
  tableFileBusy = true;
  $('upload-map').disabled = true;
  $('import-table').disabled = true;
  $('export-table').disabled = true;
  try {
    await callback(file);
  } catch (error) {
    toast(error.message);
  } finally {
    tableFileBusy = false;
    $('upload-map').disabled = false;
    $('import-table').disabled = false;
    $('export-table').disabled = false;
  }
}

async function openBackup(file) {
  const table = await importTable(file);
  if ((hasSavedTable || changes) && !window.confirm('Replace the current table with this backup?')) return;
  workspace.inert = true;
  try {
    await restoreTable(table);
  } finally {
    workspace.inert = false;
  }
  markChanged();
  toast('Table backup opened');
}

async function downloadBackup() {
  const button = $('export-table');
  button.disabled = true;
  try {
    const blob = await exportTable(snapshot());
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const basename = state.map.name.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '');
    link.download = `${basename || 'table'}.vtt`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast('Table backup downloaded');
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = tableFileBusy;
  }
}

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener('click', () => setTab(tabNames[index]));
  tab.addEventListener('keydown', (event) => {
    const directions = { ArrowLeft: -1, ArrowRight: 1 };
    const shift = directions[event.key];
    if (shift === undefined && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + shift + tabs.length) % tabs.length;
    setTab(tabNames[next], true);
  });
}

$('select-tool').addEventListener('click', () => selectTool('select'));
$('pan-tool').addEventListener('click', () => selectTool('pan'));
$('grid-tool').addEventListener('click', () => {
  setTab('grid');
  $('grid-tab').scrollIntoView({ block: 'nearest' });
});
$('zoom-out').addEventListener('click', () => board.zoomBy(1 / 1.2));
$('zoom-in').addEventListener('click', () => board.zoomBy(1.2));
$('zoom-fit').addEventListener('click', board.fit);
$('show-shortcuts').addEventListener('click', () => $('shortcuts-dialog').showModal());
$('new-token').addEventListener('click', () => openTokenDialog());
$('manage-add-token').addEventListener('click', () => openTokenDialog());
$('edit-token').addEventListener('click', () => openTokenDialog(selectedToken()));
$('focus-token').addEventListener('click', () => {
  const token = selectedToken();
  if (token) board.centerOn(token.x, token.y);
});
$('token-form').addEventListener('submit', submitToken);
$('delete-token').addEventListener('click', deleteToken);

$('adjust-grid').addEventListener('click', startGridAdjustment);
$('grid-adjust-apply').addEventListener('click', () => finishGridAdjustment(true, true));
$('grid-adjust-cancel').addEventListener('click', () => finishGridAdjustment(false, true));
$('calibrate-grid').addEventListener('click', startAlignment);
$('alignment-cancel').addEventListener('click', stopAlignment);
$('alignment-form').addEventListener('submit', completeAlignment);
$('alignment-dialog').addEventListener('close', () => {
  if (mode === 'align') stopAlignment();
});
$('reset-grid').addEventListener('click', () => updateGrid(defaultGrid()));
for (const [id, key] of [['grid-visible', 'visible'], ['grid-snap', 'snap']]) {
  $(id).addEventListener('change', () => updateGrid({ [key]: $(id).checked }));
}
for (const [id, key] of [['grid-size', 'size'], ['grid-x', 'offsetX'], ['grid-y', 'offsetY']]) {
  $(id).addEventListener('change', () => {
    const value = $(id).valueAsNumber;
    if (!Number.isFinite(value)) {
      renderGridSettings();
      return;
    }
    const next = key === 'size' ? Math.min(512, Math.max(8, value)) : value % currentGrid().size;
    updateGrid({ [key]: rounded(next) });
  });
}
$('grid-opacity').addEventListener('input', () => updateGrid({ opacity: $('grid-opacity').valueAsNumber / 100 }));

$('upload-map').addEventListener('click', () => $('map-file').click());
$('import-table').addEventListener('click', () => $('table-file').click());
$('export-table').addEventListener('click', downloadBackup);
$('map-file').addEventListener('change', () => handleTableFiles($('map-file'), uploadMap));
$('table-file').addEventListener('change', () => handleTableFiles($('table-file'), openBackup));
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => $(button.dataset.close).close());
}

document.addEventListener('keydown', (event) => {
  if (workspace.inert || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  if (document.querySelector('dialog[open]')) return;
  const key = event.key.toLowerCase();
  if ((mode === 'align' || mode === 'grid-edit') && key === 'escape') {
    event.preventDefault();
    if (gridDraft) finishGridAdjustment(false, true);
    else stopAlignment();
    return;
  }
  if (event.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const actions = {
    v: () => selectTool('select'),
    h: () => selectTool('pan'),
    g: () => setTab('grid', true),
    f: board.fit,
    '+': () => board.zoomBy(1.2),
    '=': () => board.zoomBy(1.2),
    '-': () => board.zoomBy(1 / 1.2),
  };
  if (actions[key] && Object.hasOwn(actions, key)) {
    event.preventDefault();
    actions[key]();
  }
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const direction = directions[event.key];
  const token = selectedToken();
  if (mode === 'select' && event.target === $('viewport') && direction && token) {
    event.preventDefault();
    const step = state.grid.size * (state.grid.snap ? 1 : 0.25) * (event.shiftKey ? 4 : 1);
    const next = board.positionWithinMap(token, token.x + direction[0] * step, token.y + direction[1] * step);
    moveToken(token.id, next.x, next.y);
  }
});

render();

async function openCampaignHome() {
  const home = setupCampaignHome({
    onCreate: async (name) => {
      const created = await createCampaign(name, snapshot());
      return {
        id: created.id,
        name: created.name,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
        mapName: created.table.mapName ?? null,
      };
    },
  });
  $('campaign-home').hidden = false;
  try {
    await initializeCampaigns({ name: 'My campaign', table: snapshot() });
    home.render(await listCampaigns());
  } catch (error) {
    home.setError(error instanceof Error ? error.message : 'Campaigns could not be loaded.');
  }
}

async function openCampaignTable(id) {
  const campaign = await loadCampaign(id);
  if (!campaign) return false;
  currentCampaignId = campaign.id;
  if (changes === 0) {
    await restoreTable(campaign.table);
    hasSavedTable = true;
    saveStatus('Saved locally', 'saved');
  }
  $('table-actions').hidden = false;
  $('table-mode').textContent = viewMode === 'player' ? 'Player mode' : 'GM mode';
  $('player-window').href = `?campaign=${encodeURIComponent(campaign.id)}&mode=player`;
  if (viewMode === 'player') {
    for (const element of document.querySelectorAll('[data-gm-only]')) element.hidden = true;
  }
  workspace.hidden = false;
  return true;
}

try {
  const opened = campaignParam ? await openCampaignTable(campaignParam) : false;
  if (!opened) await openCampaignHome();
} catch (error) {
  saveStatus('Load unavailable', 'error', error.message);
} finally {
  workspace.inert = false;
  document.querySelector('.masthead').inert = false;
}
