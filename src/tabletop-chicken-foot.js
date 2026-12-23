const width = 68;
const height = 34;
const quarter = Math.PI / 2;
const camera = { key: null };

const pipPatterns = [
  [], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8],
  [0, 2, 3, 4, 5, 6, 8], [0, 1, 2, 3, 5, 6, 7, 8], [0, 1, 2, 3, 4, 5, 6, 7, 8],
  [0, 1, 2, 3, 5, 6, 8, 9, 10, 11], [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
];

export const chickenFootBook = {
  title: 'Chicken Foot',
  setup: 'Two to eight players each get seven tiles from a double-12 set. The required opening double goes from 12–12 down to 0–0 over thirteen rounds. If it is still in the chicken yard, every player draws one tile per cycle. Finish the entire cycle when it appears, then its holder opens automatically. The shuffle is repeated before dealing if the opening double would be in a final draw cycle too short for everyone. Play starts clockwise from the opener.',
  turn: 'Match one pip to an open end. The opening double must receive four matches before you can extend anywhere else. A later double sits crosswise and must receive three matching toes before anyone can play on other ends. If you have no match, draw one and play it if it fits. An unplayable draw ends your turn. Pass when the chicken yard is empty and you cannot play.',
  controls: 'Tap a playable tile, then a highlighted end, or drag the tile to a highlighted end. Rotate flips the selected tile in your rack. A tile snaps to the board with its matching half inward. Drag the board to pan, and use pinch, the wheel or the zoom buttons to zoom.',
  example: 'If you play 4–4 after the opening arms are filled, the next three tiles played must each have a 4. Then all open matching ends are available again.',
  win: 'A round ends when a rack empties or nobody can play and the chicken yard is empty. Add the pips left on your tiles and count 0–0 as 50. Lowest total after thirteen rounds wins. Tied lowest totals share the win.',
  diagram: [['4–4', 'Play a double'], ['4–1', 'Match a toe'], ['4–9', 'Fill all three']],
  reference: 'https://www.pagat.com/domino/tree/chickenfoot.html',
  referenceLabel: 'Pagat’s Chicken Foot rules reference',
};

function face(node, a, b) {
  const tile = node('span', '', 'cf-tile');
  tile.setAttribute('aria-hidden', 'true');
  for (const n of [a, b]) {
    const half = node('span', '', 'cf-half');
    if (n > 9) half.classList.add('dense');
    for (const i of pipPatterns[n]) {
      const pip = node('i', '');
      pip.style.gridArea = `${Math.floor(i / 3) + 1} / ${i % 3 + 1}`;
      half.append(pip);
    }
    tile.append(half);
  }
  return tile;
}

function point(origin, angle, distance) {
  return { x: origin.x + Math.cos(angle) * distance, y: origin.y + Math.sin(angle) * distance };
}

function overlaps(a, b) {
  return [a.angle, a.angle + quarter, b.angle, b.angle + quarter].every(axis => {
    const extent = box => (width / 2 + 2) * Math.abs(Math.cos(box.angle - axis))
      + (height / 2 + 2) * Math.abs(Math.sin(box.angle - axis));
    const distance = Math.abs((a.x - b.x) * Math.cos(axis) + (a.y - b.y) * Math.sin(axis));
    return distance < extent(a) + extent(b);
  });
}

function landing(end, double, occupied) {
  const half = double ? height / 2 : width / 2;
  for (let gap = 5; ; gap += 40) {
    for (const bend of [0, .44, -.44, .88, -.88, 1.32, -1.32]) {
      const direction = end.direction + bend;
      const pose = { direction, angle: direction + (double ? quarter : 0),
        ...point(end, direction, half + gap) };
      if (!occupied.some(tile => overlaps(tile, pose))) return pose;
    }
  }
}

function markerPosition(end, occupied, placed) {
  for (let distance = 23; ; distance += 17) {
    for (const bend of [0, .35, -.35, .7, -.7]) {
      const marker = point(end, end.direction + bend, distance);
      if (placed.some(pos => Math.hypot(marker.x - pos.x, marker.y - pos.y) < 33)) continue;
      if (occupied.some(tile => {
        const dx = marker.x - tile.x;
        const dy = marker.y - tile.y;
        return Math.abs(dx * Math.cos(tile.angle) + dy * Math.sin(tile.angle)) < width / 2 + 9
          && Math.abs(-dx * Math.sin(tile.angle) + dy * Math.cos(tile.angle)) < height / 2 + 9;
      })) continue;
      placed.push(marker);
      return marker;
    }
  }
}

function layout(board) {
  const occupied = [];
  const ends = new Map();
  for (const [i, entry] of board.entries()) {
    const double = entry.a === entry.b;
    const parent = ends.get(entry.end);
    const pose = parent ? landing(parent, double, occupied) : { x: 0, y: 0, direction: 0, angle: 0 };
    occupied.push({ ...pose, entry, parent });
    function store(slot, origin, direction) {
      ends.set(`${entry.tile}:${slot}`, { ...origin, direction });
    }
    if (!i) {
      for (let slot = 0; slot < 4; slot++) {
        const direction = -quarter + slot * quarter;
        store(slot, point(pose, direction, slot % 2 ? width / 2 : height / 2), direction);
      }
    } else if (double) {
      const edge = point(pose, pose.direction, height / 2);
      for (let slot = 0; slot < 3; slot++) {
        store(slot, point(edge, pose.angle, (slot - 1) * 22), pose.direction + (slot - 1) * .54);
      }
    } else {
      store(0, point(pose, pose.direction, width / 2), pose.direction);
    }
  }
  return { occupied, ends };
}

function position(element, { x, y, angle = 0 }) {
  element.style.setProperty('--x', `${x}px`);
  element.style.setProperty('--y', `${y}px`);
  element.style.setProperty('--angle', `${angle}rad`);
}

function connector(node, from, to) {
  const line = node('span', '', 'cf-link');
  position(line, { ...from, angle: Math.atan2(to.y - from.y, to.x - from.x) });
  line.style.width = `${Math.hypot(to.x - from.x, to.y - from.y)}px`;
  return line;
}

function mountCamera(viewport, plane, zoomReadout, spots) {
  const bounds = spots.reduce((rect, { x, y }) => ({
    left: Math.min(rect.left, x - 65), right: Math.max(rect.right, x + 65),
    top: Math.min(rect.top, y - 65), bottom: Math.max(rect.bottom, y + 65),
  }), { left: -65, right: 65, top: -65, bottom: 65 });
  function paint() {
    const { scale, x, y } = camera;
    plane.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    zoomReadout.value = `${Math.round(100 * scale)}%`;
    viewport.style.setProperty('--cf-target', `${Math.max(36, 44 / scale)}px`);
  }
  function fit() {
    camera.scale = Math.min(1.35, viewport.clientWidth / (bounds.right - bounds.left),
      viewport.clientHeight / (bounds.bottom - bounds.top));
    camera.x = -(bounds.left + bounds.right) * camera.scale / 2;
    camera.y = -(bounds.top + bounds.bottom) * camera.scale / 2;
    camera.fitted = true;
    paint();
  }
  function zoom(factor, x = 0, y = 0) {
    const scale = Math.max(.12, Math.min(2.8, camera.scale * factor));
    camera.x = x + (camera.x - x) * scale / camera.scale;
    camera.y = y + (camera.y - y) * scale / camera.scale;
    camera.scale = scale;
    camera.fitted = false;
    paint();
  }
  function pan(dx, dy) {
    camera.x += dx;
    camera.y += dy;
    camera.fitted = false;
    paint();
  }
  const relative = (x, y) => {
    const rect = viewport.getBoundingClientRect();
    return [x - rect.left - rect.width / 2, y - rect.top - rect.height / 2];
  };
  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    zoom(Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * .004), ...relative(event.clientX, event.clientY));
  }, { passive: false });
  const pointers = new Map();
  viewport.addEventListener('pointerdown', event => {
    if (event.target.closest('.cf-end:enabled') || event.button > 0) return;
    viewport.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    viewport.classList.add('panning');
  });
  viewport.addEventListener('pointermove', event => {
    const old = pointers.get(event.pointerId);
    if (!old) return;
    const { clientX: x, clientY: y } = event;
    pointers.set(event.pointerId, { x, y });
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const previous = Math.hypot(old.x - other.x, old.y - other.y);
      if (previous > 0) zoom(Math.hypot(x - other.x, y - other.y) / previous,
        ...relative((old.x + other.x) / 2, (old.y + other.y) / 2));
      pan((x - old.x) / 2, (y - old.y) / 2);
    } else pan(x - old.x, y - old.y);
  });
  viewport.addEventListener('lostpointercapture', event => {
    pointers.delete(event.pointerId);
    viewport.classList.toggle('panning', pointers.size > 0);
  });
  viewport.onkeydown = event => {
    if (event.target !== viewport) return;
    const travel = { ArrowUp: [0, 45], ArrowDown: [0, -45], ArrowLeft: [45, 0], ArrowRight: [-45, 0] }[event.key];
    if (travel) {
      event.preventDefault();
      pan(...travel);
    } else if (event.key === '+' || event.key === '-') {
      event.preventDefault();
      zoom(event.key === '+' ? 1.25 : .8);
    }
  };
  if (camera.fitted) fit();
  else paint();
  return { fit, zoom };
}

function ledger(m, { node, player }) {
  const details = node('details', '', 'cf-ledger');
  details.open = camera.ledgerOpen;
  details.ontoggle = () => { camera.ledgerOpen = details.open; };
  const summary = node('summary', 'Score ledger');
  const scroll = node('div', '', 'cf-ledger-scroll');
  const table = node('table', '');
  const head = node('thead', '');
  const title = node('tr', '');
  for (const name of ['Opening double', ...m.order.map(id => player(id).name)]) {
    const th = node('th', name);
    th.scope = 'col';
    title.append(th);
  }
  head.append(title);
  const body = node('tbody', '');
  function row(label, scores) {
    const tr = node('tr', '');
    const th = node('th', label);
    th.scope = 'row';
    tr.append(th, ...m.order.map(id => node('td', String(scores[id]))));
    return tr;
  }
  for (const r of m.ledger) body.append(row(`${r.opener}–${r.opener}`, r.points));
  const foot = node('tfoot', '');
  foot.append(row('Total', m.scores));
  table.append(head, body, foot);
  scroll.append(table);
  details.append(summary, scroll);
  return details;
}

export function chickenFoot({ match: m, me, selection }, ui) {
  const { $, node, player, button, request } = ui;
  const key = `${selection}:${m.round}`;
  if (camera.key !== key) Object.assign(camera, { key, fitted: true, scale: 1, x: 0, y: 0 });
  const center = $('center');
  const panel = node('section', '', 'cf-panel');
  const top = node('div', '', 'cf-top');
  const heading = node('div', '', 'cf-heading');
  heading.append(node('h2', 'Barnyard'), node('span', `Opening double ${m.opener}–${m.opener}`));
  const yard = node('span', '', 'cf-yard');
  yard.append(node('b', String(m.yard)), node('span', 'Chicken yard'));
  top.append(heading, yard);
  const bar = node('div', '', 'cf-toolbar');
  const rule = node('strong', m.forced
    ? `${m.forced.remaining} ${m.forced.tile === m.board[0].tile ? 'opening' : 'toe'} ${m.forced.remaining === 1 ? 'match' : 'matches'} needed · ${m.forced.pip}`
    : 'Match any open end', 'cf-rule');
  const zoomTools = node('div', '', 'cf-zoom');
  const zoomReadout = node('output', '');
  const out = button(node, '−', () => view.zoom(.8));
  const plus = button(node, '+', () => view.zoom(1.25));
  out.setAttribute('aria-label', 'Zoom out');
  plus.setAttribute('aria-label', 'Zoom in');
  zoomTools.append(out, zoomReadout, plus, button(node, 'Fit board', () => view.fit()));
  bar.append(rule, zoomTools);
  const viewport = node('div', '', 'cf-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', 'Domino board. Use arrow keys to pan and plus or minus to zoom.');
  const plane = node('div', '', 'cf-plane');
  viewport.append(plane);
  panel.append(top, bar, viewport);
  center.append(panel);

  const geometry = layout(m.board);
  for (const [i, pose] of geometry.occupied.entries()) {
    const { entry, parent } = pose;
    if (parent) plane.append(connector(node, parent, pose));
    const tile = face(node, entry.a, entry.b);
    tile.classList.add('cf-placed');
    if (!i) tile.classList.add('cf-opener');
    if (i === m.board.length - 1) tile.classList.add('cf-recent');
    tile.removeAttribute('aria-hidden');
    tile.setAttribute('role', 'img');
    tile.setAttribute('aria-label', `${entry.a} and ${entry.b}${i ? '' : ', opening double'}`);
    position(tile, pose);
    plane.append(tile);
  }
  const preview = node('div', '', 'cf-preview');
  preview.hidden = true;
  plane.append(preview);
  const markers = new Map();
  const matches = new Set(Object.values(m.legal).flat());
  let selected = m.hand.find(tile => tile.id === m.drawn) ?? null;
  let flipped = false;
  let submitted = false;

  function play(end) {
    if (submitted || !selected || !m.legal[selected.id]?.includes(end)) return;
    submitted = true;
    request({ type: 'play', tile: selected.id, end }).finally(() => { submitted = false; });
  }
  const placedMarkers = [];
  for (const end of m.ends) {
    const pos = geometry.ends.get(end.id);
    const mark = markerPosition(pos, geometry.occupied, placedMarkers);
    const marker = button(node, String(end.pip), () => play(end.id));
    marker.className = 'cf-end';
    marker.dataset.end = end.id;
    marker.classList.toggle('cf-required', m.forced?.tile === end.tile);
    marker.classList.toggle('cf-available', matches.has(end.id));
    position(marker, mark);
    marker.setAttribute('aria-label', `Open ${end.pip} on ${end.tile === m.board[0].tile ? 'opening arm' : 'branch'} ${end.slot + 1}`);
    markers.set(end.id, marker);
    plane.append(connector(node, pos, mark));
    plane.append(marker);
  }
  const view = mountCamera(viewport, plane, zoomReadout, [...geometry.occupied, ...placedMarkers]);
  const rack = node('section', '', 'cf-rack');
  const rackBar = node('div', '', 'cf-rack-bar');
  const rackTitle = node('h3', `Your rack · ${m.hand.length}`);
  const rackActions = node('div', '', 'cf-rack-actions');
  const rail = node('div', '', 'cf-rack-tiles');
  const rackTiles = new Map();
  const rotate = button(node, 'Rotate tile', () => { flipped = !flipped; refresh(); });
  rotate.setAttribute('aria-pressed', 'false');
  rackActions.append(rotate);
  if (m.canDraw) rackActions.append(button(node, 'Draw a domino', () => request({ type: 'draw' }), true));
  if (m.canPass) rackActions.append(button(node, 'Pass', () => request({ type: 'pass' }), true));
  rackBar.append(rackTitle, rackActions);
  rack.append(rackBar, rail);

  function refresh() {
    for (const [id, marker] of markers) {
      const active = !!m.legal[selected?.id]?.includes(id);
      marker.disabled = !active;
      marker.classList.toggle('cf-target', active);
    }
    for (const [tile, el] of rackTiles) {
      const active = selected?.id === tile.id;
      el.setAttribute('aria-pressed', String(active));
      el.replaceChildren(face(node, active && flipped ? tile.b : tile.a, active && flipped ? tile.a : tile.b));
    }
    rotate.disabled = !selected || selected.a === selected.b;
    rotate.setAttribute('aria-pressed', String(flipped));
  }
  function showPreview(end) {
    preview.hidden = !end;
    if (!end) return;
    const a = m.ends.find(item => item.id === end).pip;
    const b = selected.a === a ? selected.b : selected.a;
    preview.replaceChildren(face(node, a, b));
    position(preview, landing(geometry.ends.get(end), a === b, geometry.occupied));
  }
  function choose(tile) {
    selected = tile;
    flipped = false;
    refresh();
  }
  for (const [end, marker] of markers) {
    marker.onpointerenter = () => { if (!marker.disabled) showPreview(end); };
    marker.onpointerleave = marker.onblur = () => showPreview(null);
    marker.onfocus = () => showPreview(end);
  }
  function drag(tile, el) {
    let start, end, ghost, ignoreClick = false;
    el.onclick = () => {
      if (ignoreClick) return;
      choose(selected?.id === tile.id ? null : tile);
    };
    el.onpointerdown = event => {
      if (event.button > 0) return;
      ignoreClick = false;
      start = { x: event.clientX, y: event.clientY };
      el.setPointerCapture(event.pointerId);
    };
    el.onpointermove = event => {
      if (!start || !el.hasPointerCapture(event.pointerId)) return;
      if (!ghost && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 7) return;
      if (!ghost) {
        if (selected?.id !== tile.id) choose(tile);
        ignoreClick = true;
        ghost = face(node, flipped ? tile.b : tile.a, flipped ? tile.a : tile.b);
        ghost.classList.add('cf-drag');
        panel.append(ghost);
      }
      end = document.elementsFromPoint(event.clientX, event.clientY)
        .map(item => item.closest('.cf-target')).find(Boolean)?.dataset.end;
      ghost.style.left = `${event.clientX}px`;
      ghost.style.top = `${event.clientY}px`;
      ghost.classList.toggle('snapped', !!end);
      showPreview(end);
    };
    el.onpointerup = () => { if (ghost && end) play(end); };
    el.onlostpointercapture = () => {
      ghost?.remove();
      ghost = start = end = null;
      showPreview(null);
      setTimeout(() => { ignoreClick = false; }, 0);
    };
  }
  for (const tile of m.hand) {
    const el = button(node, '', null);
    el.className = 'cf-rack-tile';
    el.disabled = !m.legal[tile.id];
    el.setAttribute('aria-label', `${tile.a} and ${tile.b}${m.drawn === tile.id ? ', just drawn' : ''}`);
    if (!el.disabled) drag(tile, el);
    rackTiles.set(tile, el);
    rail.append(el);
  }
  if (m.hand.length) panel.append(rack);
  panel.append(ledger(m, ui));
  refresh();

  const recent = m.ledger.at(-1);
  const status = m.phase === 'finished'
    ? m.winners.map(id => player(id).name).join(' & ') + (m.winners.length === 1 ? ' wins!' : ' tie for first!')
    : m.phase === 'result'
      ? (recent.winner ? player(recent.winner).name + ' emptied their rack' : 'Round blocked') + ' · Next deal shortly'
      : m.actor === me ? 'Your turn' : player(m.actor).name + ' to play';
  $('status').textContent = status;
  if (m.board.length === 1 && m.openingCycles) {
    panel.append(node('small', `Everyone drew ${m.openingCycles} extra ${m.openingCycles === 1 ? 'tile' : 'tiles'} to find the opening double.`, 'cf-opening-note'));
  }
}
