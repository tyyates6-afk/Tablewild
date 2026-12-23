export const airHockeyBook = {
  title: 'Air Hockey',
  setup: 'Two players face each other across the center line. Each controls one mallet in their own half. The puck starts at center and spectators can watch the table live.',
  turn: 'Both players move at the same time. Strike the puck toward the opposing goal and defend your own. After a goal, the mallets return to their starting positions and the puck resets on the side that conceded.',
  controls: 'Move your pointer over the table or touch and drag. With keyboard focus on the table, hold the arrow keys or WASD to move. Play pauses if either player loses connection and resumes when both return.',
  example: 'Deflect the puck by angling a strike off a side rail. It earns a point when it crosses the goal line inside the mouth. Outside the mouth, the end rail sends it back into play.',
  win: 'The first player to reach seven goals wins. Both players can choose Rematch to reset the score and play again.',
  diagram: [['●  |  ●', 'One mallet per half'], ['● → ◉', 'Strike the puck'], ['◉ → ]', 'Score through the mouth']],
};

const boards = new WeakMap();
const directions = new Map([
  ['ArrowLeft', [-1, 0]], ['a', [-1, 0]], ['ArrowRight', [1, 0]], ['d', [1, 0]],
  ['ArrowUp', [0, -1]], ['w', [0, -1]], ['ArrowDown', [0, 1]], ['s', [0, 1]],
]);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const mix = (a, b, ratio) => a + (b - a) * ratio;
const setText = (element, value) => { if (element.textContent !== value) element.textContent = value; };
const name = (ui, id) => ui.player(id)?.name ?? 'Player who left';

function legalTarget(table, side, x, y) {
  const { width, height, malletRadius: r } = table;
  return {
    x: clamp(x, side ? width / 2 + r : r, side ? width - r : width / 2 - r),
    y: clamp(y, r, height - r),
  };
}

function readInput(board) {
  if (!board.wrap.isConnected || !board.canInput) return null;
  const sent = performance.now();
  if (!board.dirty && sent - board.lastInput < 360) return null;
  board.lastInput = sent;
  board.dirty = false;
  const { x, y } = board.target ?? board.match.mallets[board.side];
  return { type: 'air-input', turn: board.match.turn, x, y };
}

function aim(board, x, y) {
  const point = legalTarget(board.match.table, board.side, x, y);
  if (Math.hypot(point.x - (board.target?.x ?? -1), point.y - (board.target?.y ?? -1)) < 0.5) return;
  board.target = point;
  board.dirty = true;
}

function pointerTarget(board, event) {
  const bounds = board.surface.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const { width, height } = board.match.table;
  aim(board, (event.clientX - bounds.left) * width / bounds.width, (event.clientY - bounds.top) * height / bounds.height);
}

function bindControls(board) {
  const { surface } = board;
  surface.onpointerdown = event => {
    if (!board.canInput || event.button !== 0 || board.pointer !== null) return;
    board.pointer = event.pointerId;
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    event.preventDefault();
    board.keys.clear();
    pointerTarget(board, event);
  };
  surface.onpointermove = event => {
    if (!board.canInput || (board.pointer !== event.pointerId && (event.pointerType !== 'mouse' || board.pointer !== null))) return;
    board.keys.clear();
    pointerTarget(board, event);
  };
  surface.onlostpointercapture = event => {
    if (board.pointer === event.pointerId) board.pointer = null;
  };
  surface.onkeydown = event => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (!board.canInput || event.ctrlKey || event.metaKey || event.altKey || !directions.has(key)) return;
    event.preventDefault();
    board.keys.add(key);
  };
  surface.onkeyup = event => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (board.keys.delete(key)) event.preventDefault();
  };
  surface.onblur = () => board.keys.clear();
}

function createBoard(center, ui, key) {
  const { node } = ui;
  const wrap = node('section', '', 'air-hockey');
  const header = node('div', '', 'ah-header');
  const connection = node('span', '', 'ah-connection');
  const scores = [0, 1].map(side => {
    const seat = node('div', '', 'ah-seat');
    const player = node('span', '', 'ah-player');
    const score = node('strong', '', 'ah-score');
    seat.dataset.side = side;
    seat.append(player, score);
    return { seat, player, score };
  });
  header.append(scores[0].seat, connection, scores[1].seat);
  const frame = node('div', '', 'ah-frame');
  const surface = node('div', '', 'ah-surface');
  surface.setAttribute('aria-label', 'Air Hockey table');
  const puck = node('span', '', 'ah-disc ah-puck');
  const mallets = [0, 1].map(side => {
    const mallet = node('span', '', 'ah-disc ah-mallet');
    mallet.dataset.side = side;
    return mallet;
  });
  const overlay = node('div', '', 'ah-overlay');
  const guides = ['ah-line', 'ah-circle', 'ah-crease ah-left', 'ah-crease ah-right', 'ah-mouth ah-left', 'ah-mouth ah-right']
    .map(className => node('span', '', className));
  for (const element of [...guides, puck, ...mallets, overlay]) element.setAttribute('aria-hidden', 'true');
  surface.append(...guides, ...mallets, puck, overlay);
  frame.append(surface);
  const controls = node('p', 'Move your pointer or drag. Focus the table to use arrow keys or WASD.', 'ah-controls');
  controls.id = 'air-hockey-controls';
  wrap.append(header, frame, controls);
  center.replaceChildren(wrap);

  const board = {
    key, wrap, surface, controls, connection, scores, puck, mallets, overlay, ui,
    keys: new Set(), frames: [], lastInput: -Infinity, pointer: null, target: null,
  };
  bindControls(board);
  return board;
}

function project(disc, elapsed) {
  const time = clamp(elapsed, 0, 34) / 1000;
  return { x: disc.x + disc.vx * time, y: disc.y + disc.vy * time };
}

function sample(board, index, at) {
  const latest = board.frames.at(-1);
  const target = latest.discs[index];
  if (at >= latest.at) return project(target, at - latest.at);
  const nextIndex = board.frames.findIndex(frame => frame.at >= at);
  const next = board.frames[nextIndex];
  if (!nextIndex) return next.discs[index];
  const previous = board.frames[nextIndex - 1];
  const ratio = (at - previous.at) / (next.at - previous.at);
  return {
    x: mix(previous.discs[index].x, next.discs[index].x, ratio),
    y: mix(previous.discs[index].y, next.discs[index].y, ratio),
  };
}

function driveKeys(board, elapsed) {
  if (!board.canInput || !board.keys.size) return;
  let dx = 0;
  let dy = 0;
  for (const key of board.keys) {
    const [x, y] = directions.get(key);
    dx += x;
    dy += y;
  }
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const { x, y } = board.target ?? board.match.mallets[board.side];
  const distance = board.match.table.malletSpeed * 0.74 * elapsed / 1000;
  aim(board, x + dx / length * distance, y + dy / length * distance);
}

function predictedMallet(board, now, elapsed) {
  const { table, mallets, snapshotAt } = board.match;
  const position = mallets[board.side];
  const target = board.target ?? position;
  const dx = target.x - position.x;
  const dy = target.y - position.y;
  const distance = Math.hypot(dx, dy);
  const offset = table.malletSpeed * clamp(now - snapshotAt + 16, 0, 58) / 1000;
  const fraction = distance ? Math.min(1, offset / distance) : 0;
  const x = position.x + dx * fraction;
  const y = position.y + dy * fraction;
  const shown = board.local ?? position;
  const smoothing = 1 - Math.exp(-elapsed / 20);
  const render = { x: mix(shown.x, x, smoothing), y: mix(shown.y, y, smoothing) };
  const error = Math.hypot(render.x - position.x, render.y - position.y);
  if (error > 78) {
    render.x = mix(position.x, render.x, 78 / error);
    render.y = mix(position.y, render.y, 78 / error);
  }
  board.local = render;
  return render;
}

function drawDisc(element, point, table) {
  element.style.left = `${100 * point.x / table.width}%`;
  element.style.top = `${100 * point.y / table.height}%`;
}

function drawConnection(board, now) {
  const rtt = board.ui.latency?.();
  const { stage, snapshotAt } = board.match;
  if (stage === 'live' && now - snapshotAt > 950) {
    setText(board.connection, 'Reconnecting…');
    board.connection.dataset.quality = 'lost';
  } else if (!Number.isFinite(rtt)) {
    setText(board.connection, 'Connecting…');
    board.connection.dataset.quality = 'connecting';
  } else {
    const quality = rtt < 120 ? 'Good' : rtt < 260 ? 'Fair' : 'High latency';
    setText(board.connection, `${quality} · ${rtt} ms`);
    board.connection.dataset.quality = quality.toLowerCase();
  }
}

function draw(board, time) {
  if (!board.wrap.isConnected) {
    board.raf = null;
    return;
  }
  const { ui, match: m } = board;
  const now = ui.now();
  const elapsed = clamp(time - (board.frameAt ?? time), 0, 40);
  board.frameAt = time;
  if (m.stage === 'live') {
    driveKeys(board, elapsed);
    const delay = clamp(68 + (ui.latency?.() ?? 0) / 2, 82, 150);
    const sampleAt = now - delay;
    const { x, y } = sample(board, 0, sampleAt);
    drawDisc(board.puck, { x: clamp(x, 0, m.table.width), y: clamp(y, m.table.puckRadius, m.table.height - m.table.puckRadius) }, m.table);
    board.mallets.forEach((mallet, side) => {
      const point = side === board.side && board.canInput ? predictedMallet(board, now, elapsed) : sample(board, side + 1, sampleAt);
      drawDisc(mallet, legalTarget(m.table, side, point.x, point.y), m.table);
    });
  } else {
    drawDisc(board.puck, m.puck, m.table);
    board.mallets.forEach((mallet, side) => drawDisc(mallet, m.mallets[side], m.table));
  }
  const overlay = m.stage === 'serve' ? `Serve in ${Math.max(1, Math.ceil((m.serveAt - now) / 1000))}`
    : m.stage === 'paused' ? m.pauseReason === 'waiting' ? 'Waiting for players' : 'Play paused'
      : m.stage === 'result' ? 'Match over' : '';
  setText(board.overlay, overlay);
  board.overlay.hidden = !overlay;
  drawConnection(board, now);
  board.raf = m.stage === 'result' ? null : requestAnimationFrame(time => draw(board, time));
}

function status(room, ui, side) {
  const m = room.match;
  const winner = m.result?.winner;
  if (m.stage === 'result') {
    if (m.result?.type === 'departure') return `${name(ui, winner)} wins after their opponent left.`;
    return `${name(ui, winner)} wins the match.`;
  }
  if (m.stage === 'paused') {
    if (m.pauseReason === 'waiting') return 'Waiting for both players to connect.';
    if (side >= 0 && m.connected[side] && !m.connected[1 - side]) return 'Waiting for your opponent to reconnect.';
    return 'Play is paused until both players reconnect.';
  }
  if (m.stage === 'serve') return m.lastGoal ? `Goal for ${name(ui, m.lastGoal.player)}. Next serve shortly.` : 'Opening serve shortly.';
  return side < 0 ? 'Watching live · First to seven goals' : 'Play live · First to seven goals';
}

function renderResult(room, ui) {
  const { match: m, me, host } = room;
  if (m.phase !== 'finished') return;
  const reopen = m.departed.length && me === host && room.players.length >= 2;
  if (reopen || m.legalActions.includes('air-rematch')) {
    const button = ui.node('button', reopen ? 'Start a new match' : 'Rematch', 'ah-rematch');
    button.type = 'button';
    button.onclick = () => ui.request({ type: 'air-rematch', turn: m.turn });
    ui.$('answers').append(button);
  } else if (m.rematchReady.includes(me) && !m.departed.length) {
    ui.$('answers').append(ui.node('p', 'Waiting for your opponent to accept the rematch.'));
  }
}

export function airHockey(room, ui) {
  const m = room.match;
  const center = ui.$('center');
  const key = `${room.code}/${room.selection}/${room.me}`;
  let board = boards.get(center);
  if (!board?.wrap.isConnected || board.key !== key) {
    if (board?.raf != null) cancelAnimationFrame(board.raf);
    board = createBoard(center, ui, key);
    boards.set(center, board);
  }
  if (board.match?.turn !== m.turn || board.match?.stage !== m.stage) {
    if (board.raf != null) cancelAnimationFrame(board.raf);
    board.raf = null;
    board.frames = [];
    board.local = null;
    board.frameAt = null;
    board.dirty = true;
    if (board.match?.turn !== m.turn || m.stage === 'paused') {
      board.keys.clear();
      board.target = null;
    }
  }
  board.match = m;
  board.ui = ui;
  board.side = m.order.indexOf(room.me);
  board.canInput = m.legalActions.includes('air-input');
  if (m.snapshotAt > (board.frames.at(-1)?.at ?? -Infinity)) {
    board.frames.push({ at: m.snapshotAt, discs: [m.puck, ...m.mallets] });
    if (board.frames.length > 6) board.frames.shift();
  }
  const { width, height, puckRadius, malletRadius, goalWidth } = m.table;
  board.surface.style.setProperty('--ah-ratio', `${width} / ${height}`);
  board.surface.style.setProperty('--ah-goal', `${100 * goalWidth / height}%`);
  board.surface.style.setProperty('--ah-puck', `${200 * puckRadius / width}%`);
  board.surface.style.setProperty('--ah-mallet', `${200 * malletRadius / width}%`);
  board.surface.tabIndex = board.canInput ? 0 : -1;
  board.surface.dataset.player = board.canInput ? String(board.side) : '';
  if (board.canInput) board.surface.setAttribute('aria-describedby', board.controls.id);
  else board.surface.removeAttribute('aria-describedby');
  board.controls.hidden = !board.canInput;
  board.scores.forEach(({ seat, player, score }, index) => {
    const id = m.order[index];
    setText(player, `${name(ui, id)}${id === room.me ? ' (you)' : ''}`);
    setText(score, String(m.scores[id]));
    seat.dataset.connected = String(m.connected[index]);
    seat.dataset.active = String(m.phase === 'play');
  });
  ui.setRealtimeInput(board.canInput ? () => readInput(board) : null);
  setText(ui.$('status'), status(room, ui, board.side));
  renderResult(room, ui);
  if (board.raf == null) draw(board, performance.now());
}
