import { wildling } from './wildling.js';
import { wildlingColor } from '../supabase/functions/tablewild-tabletop/wildling-data.js';

export const carpetballBook = {
  title: 'Carpetball',
  setup: 'Each end starts with seven colored balls. Arrange yours inside the nearest fifth of the felt without overlapping. Both players can see the layouts and adjust their own balls until both confirm Ready. Moving a ball clears your Ready confirmation. The first seat opens the match, and the starting side alternates in tiebreaks.',
  turn: 'Players alternate cue throws from the launch line just beyond their own edge. After setup, colored balls can roll anywhere on the felt and bounce off the long rails. A ball that falls into either trough or out through a corner gap is eliminated. The cue is removed between throws. Use Forfeit own ball only if you intend to remove it.',
  controls: 'Select a ball and tap a spot to place it. You can also type its coordinates. Set the cue position, aim and strength with the sliders, or drag toward your target on the felt to aim and set strength. Press Throw cue to release. Spectators can queue for one side. The winner stays and the losing side’s next spectator takes a seat. If a queued player disconnects and does not return, the host can remove their room seat.',
  example: 'If you clear the other side after taking one more throw, your opponent gets a final reply to clear your remaining balls. The turn waits for all balls to settle.',
  win: 'Clear the opposing side while keeping at least one of your own balls after equal throws. Tiebreak racks use three, five, then seven balls per side. Seven repeats on further ties. Both players can agree to a handshake draw.',
  reference: 'https://www.carpetball.org/rules.html',
  referenceLabel: 'National Carpetball Association rules',
  diagram: [['● ● ●', 'Arrange your side'], ['○ → ●', 'Roll the cue'], ['○ ⇄ ○', 'Equal throws']],
};

const drafts = new WeakMap();
const endNames = ['Left', 'Right'];
const nameOf = (ui, id) => ui.player(id)?.name ?? 'Player who left';
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

function addBall(node, table, item, cue = false) {
  const ball = node('span', cue ? '' : String(item.id.split('-')[1]), 'cb-ball');
  ball.style.setProperty('--ball-size', `${200 * table.radius / table.height}%`);
  ball.dataset.side = cue ? 'cue' : item.id[0];
  ball.setAttribute('aria-hidden', 'true');
  return ball;
}

function position(ball, x, y, table) {
  ball.style.left = `${100 * x / table.width}%`;
  ball.style.top = `${100 * y / table.height}%`;
}

function boardView(m, node) {
  const frame = node('div', '', 'cb-frame');
  const surface = node('div', '', 'cb-surface');
  const first = node('span', '', 'cb-zone cb-zone-first');
  const second = node('span', '', 'cb-zone cb-zone-second');
  frame.setAttribute('aria-label', 'Carpetball playing surface');
  frame.style.setProperty('--surface-ratio', `${m.table.width} / ${m.table.height}`);
  frame.style.setProperty('--rail-inset', `${100 * m.table.railInset / m.table.width}%`);
  first.style.width = second.style.width = `${100 * m.table.setupDepth / m.table.width}%`;
  frame.append(node('span', '', 'cb-trough cb-trough-first'), surface, node('span', '', 'cb-trough cb-trough-second'));
  if (m.stage === 'setup') surface.append(first, second);
  surface.append(node('span', '', 'cb-rail cb-rail-top'), node('span', '', 'cb-rail cb-rail-bottom'));
  return { frame, surface };
}

function drawBalls(m, ui, surface) {
  const entries = m.replay?.balls ?? m.balls;
  const elements = entries.map(item => {
    const ball = addBall(ui.node, m.table, item, item.id === 'cue');
    const seat = ui.player(item.owner);
    if (seat) ball.style.setProperty('--ball-color', wildlingColor(seat));
    return ball;
  });
  surface.append(...elements);
  if (!m.replay) {
    m.balls.forEach(({ x, y }, i) => position(elements[i], x, y, m.table));
    return elements;
  }
  const { at, frames, duration, interval } = m.replay;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function draw(time) {
    const elapsed = reducedMotion ? duration : clamp(time, 0, duration);
    const index = elapsed === duration ? frames.length - 1 : Math.min(Math.floor(elapsed / interval), frames.length - 1);
    const frame = frames[index];
    const next = frames[index + 1];
    const step = Math.min(interval, duration - index * interval);
    const mix = next && step > 0 ? clamp((elapsed - index * interval) / step, 0, 1) : 0;
    elements.forEach((ball, i) => {
      ball.hidden = !frame[i];
      if (!frame[i]) return;
      const [x, y] = frame[i];
      const [nextX, nextY] = next?.[i] ?? frame[i];
      position(ball, x + (nextX - x) * mix, y + (nextY - y) * mix, m.table);
    });
  }
  function animate() {
    if (!surface.isConnected) return;
    const elapsed = ui.now() - at;
    draw(elapsed);
    if (!reducedMotion && elapsed < duration) requestAnimationFrame(animate);
  }
  draw(ui.now() - at);
  if (!reducedMotion) requestAnimationFrame(animate);
  return elements;
}

function control(ui, label, run, className = '') {
  const button = ui.node('button', label, className);
  button.type = 'button';
  button.onclick = run;
  return button;
}

function field(ui, title, input) {
  const label = ui.node('label', title, 'cb-field');
  label.append(input);
  return label;
}

function input(ui, type, values) {
  const el = ui.node('input', '');
  el.type = type;
  Object.assign(el, values);
  return el;
}

function ownBallSelect(ui, balls) {
  const select = ui.node('select', '');
  for (const ball of balls) select.append(new Option(`Ball ${ball.id.split('-')[1]}`, ball.id));
  return select;
}

function placement(room, ui, surface, elements, controls, send, draft) {
  const { match: m, me } = room;
  const { width, height, radius, setupDepth } = m.table;
  const side = m.order.indexOf(me);
  const own = m.balls.filter(b => b.owner === me);
  const choose = ownBallSelect(ui, own);
  const x = input(ui, 'number', { min: radius, max: setupDepth - radius, step: 'any', value: '' });
  const y = input(ui, 'number', { min: radius, max: height - radius, step: 'any', value: '' });
  const localX = px => side ? width - px : px;
  function show() {
    const ball = own.find(candidate => candidate.id === choose.value);
    draft.ball = ball.id;
    x.value = String(Math.round(localX(ball.x) * 10) / 10);
    y.value = String(Math.round(ball.y * 10) / 10);
    elements.forEach((el, i) => el.classList.toggle('cb-selected', m.balls[i].id === ball.id));
  }
  if (own.some(ball => ball.id === draft.ball)) choose.value = draft.ball;
  choose.onchange = show;
  show();
  function place(px, py) {
    send('carpet-place', { ball: choose.value, x: localX(px), y: py });
  }
  surface.classList.add('cb-place');
  surface.onclick = event => {
    const index = elements.indexOf(event.target);
    if (index >= 0) {
      if (m.balls[index].owner === me) {
        choose.value = m.balls[index].id;
        show();
      }
      return;
    }
    const bounds = surface.getBoundingClientRect();
    const px = localX((event.clientX - bounds.left) * width / bounds.width);
    if (px < 0 || px > setupDepth) return;
    const py = (event.clientY - bounds.top) * height / bounds.height;
    place(clamp(px, radius, setupDepth - radius), clamp(py, radius, height - radius));
  };
  const placeButton = control(ui, 'Place ball', () => {
    if (x.value !== '' && y.value !== '' && x.reportValidity() && y.reportValidity()) place(x.valueAsNumber, y.valueAsNumber);
  });
  controls.append(
    field(ui, 'Your ball', choose), field(ui, 'Distance from your end', x), field(ui, 'Distance from top', y),
    placeButton, m.ready.includes(me)
      ? control(ui, 'Undo Ready', () => send('carpet-unready'))
      : control(ui, 'Ready', () => send('carpet-ready'), 'cb-primary'),
  );
}

function range(ui, title, values, onInput) {
  const slider = input(ui, 'range', values);
  const output = ui.node('output', '');
  const label = field(ui, title, slider);
  label.insertBefore(output, slider);
  function update(value) {
    slider.value = value;
    output.textContent = slider.value;
    onInput(slider.valueAsNumber);
  }
  slider.oninput = () => update(slider.value);
  return { label, update };
}

function shotControls(room, ui, surface, controls, send, draft) {
  const { match: m, me } = room;
  const table = m.table;
  const side = m.order.indexOf(me);
  const direction = side ? -1 : 1;
  const cueX = side ? table.width + table.radius : -table.radius;
  const cue = addBall(ui.node, table, { id: 'cue' }, true);
  const guide = ui.node('span', '', 'cb-aim-guide');
  surface.append(guide, cue);
  function aim() {
    position(cue, cueX, draft.y, table);
    position(guide, cueX, draft.y, table);
    guide.style.width = `${14 + draft.power * 0.27}%`;
    guide.style.transform = `rotate(${side ? 180 - draft.angle : draft.angle}deg)`;
  }
  const sliders = [
    range(ui, 'Cue position', { min: table.radius, max: table.height - table.radius, step: 1, value: draft.y },
      value => { draft.y = value; aim(); }),
    range(ui, 'Aim angle', { min: -80, max: 80, step: 1, value: draft.angle },
      value => { draft.angle = value; aim(); }),
    range(ui, 'Strength %', { min: 0, max: 100, step: 1, value: draft.power },
      value => { draft.power = value; aim(); }),
  ];
  sliders.forEach(({ update }, i) => update([draft.y, draft.angle, draft.power][i]));
  let drag;
  surface.classList.add('cb-throw');
  surface.onpointerdown = event => {
    if (event.button !== 0 || drag) return;
    surface.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  surface.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    const scale = table.width / surface.clientWidth;
    const dx = (event.clientX - drag.x) * direction * scale;
    const dy = (event.clientY - drag.y) * scale;
    if (Math.hypot(dx, dy) < 10) return;
    sliders[1].update(Math.round(clamp(Math.atan2(dy, Math.max(1, dx)) * 180 / Math.PI, -80, 80)));
    sliders[2].update(Math.round(clamp(Math.hypot(dx, dy) / 4, 0, 100)));
  };
  surface.onlostpointercapture = () => { drag = null; };
  controls.append(...sliders.map(slider => slider.label), control(ui, 'Throw cue',
    () => send('carpet-throw', { y: draft.y, angle: draft.angle, strength: draft.power / 100 }), 'cb-primary'));
}

function forfeit(room, ui, send) {
  const menu = ui.node('details', '', 'cb-forfeit');
  const choose = ownBallSelect(ui, room.match.balls.filter(ball => ball.owner === room.me));
  const confirmation = input(ui, 'checkbox', {});
  const remove = control(ui, 'Forfeit ball', () => send('carpet-forfeit', { ball: choose.value }));
  remove.disabled = true;
  confirmation.onchange = () => { remove.disabled = !confirmation.checked; };
  menu.append(ui.node('summary', 'Forfeit own ball'));
  const fields = ui.node('div', '', 'cb-controls');
  fields.append(field(ui, 'Your ball', choose), field(ui, 'I intend to remove this ball', confirmation), remove);
  menu.append(fields);
  return menu;
}

function queues(room, ui, send) {
  const { match: m, me } = room;
  const area = ui.node('div', '', 'cb-queues');
  m.queues.forEach((queue, index) => {
    const side = ui.node('div', '', 'cb-queue');
    const title = endNames[index] + ' line';
    side.append(ui.node('strong', title));
    if (queue.length) {
      const line = ui.node('ol', '', 'cb-queue-wildlings');
      line.setAttribute('aria-label', title + ' in waiting order');
      for (const id of queue) {
        const seat = ui.player(id);
        const entry = ui.node('li', '', 'cb-queue-wildling');
        if (seat?.appearance) entry.append(wildling(seat.appearance));
        entry.append(ui.node('span', nameOf(ui, id)));
        line.append(entry);
      }
      side.append(line);
    } else side.append(ui.node('span', 'Open'));
    if (m.legalActions.includes('carpet-line')) side.append(control(ui, `Join ${title}`, () => send('carpet-line', { side: index })));
    if (queue.includes(me)) side.append(control(ui, 'Leave line', () => send('carpet-leave-line')));
    area.append(side);
  });
  return area;
}

function statusText(room, ui) {
  const { match: m, me } = room;
  if (m.phase === 'finished') {
    if (m.result?.type === 'draw') return 'Handshake draw.';
    if (m.result?.type === 'departure') return `${nameOf(ui, m.result.winner)} wins after their opponent left.`;
    if (m.result?.winner) return `${nameOf(ui, m.result.winner)} wins the match.`;
    return 'The match ended when the players left.';
  }
  if (m.stage === 'setup') {
    const intro = m.result?.type === 'tie' ? `The ${m.result.amount}-ball round tied. ` : '';
    return intro + (m.ready.includes(me) ? 'Ready. Waiting for your opponent.'
      : m.order.includes(me) ? 'Arrange your balls inside your shaded end and confirm Ready.' : 'Both players are arranging their balls.');
  }
  if (m.stage === 'settling') return `${nameOf(ui, m.replay.thrower)} threw the cue. Waiting for the balls to settle.`;
  if (m.stage === 'extension') return 'The last round tied. The host can resume with seven balls per side.';
  if (m.stage === 'reply') return m.actor === me
    ? 'Final reply. Clear the other side to tie the round.'
    : `${nameOf(ui, m.actor)} has the final reply.`;
  return m.actor === me ? 'Your throw. Drag to aim or use the sliders.' : `${nameOf(ui, m.actor)} is lining up a throw.`;
}

function score(room, ui, id, index) {
  const { match: m, me } = room;
  const side = ui.node('div', '', 'cb-end');
  side.dataset.side = index;
  const seat = ui.player(id);
  if (seat) side.style.setProperty('--seat-color', wildlingColor(seat));
  const name = m.departed.includes(id) ? 'Seat open' : nameOf(ui, id) + (me === id ? ' (you)' : '');
  const balls = m.counts[id];
  const throws = m.throws[id];
  side.append(ui.node('span', endNames[index], 'cb-end-color'), ui.node('strong', name));
  side.append(ui.node('small', `${balls} ${balls === 1 ? 'ball' : 'balls'} · ${throws} ${throws === 1 ? 'throw' : 'throws'}`));
  if (m.stage === 'setup' && m.ready.includes(id)) side.append(ui.node('small', 'Ready'));
  return side;
}

export function carpetball(room, ui) {
  const { match: m, me, host } = room;
  const { $, node } = ui;
  const center = $('center');
  const key = `${room.selection}/${m.turn}`;
  let draft = drafts.get(center);
  if (draft?.key !== key) {
    draft = { key, y: Math.round(m.table.height / 2), angle: 0, power: 75 };
    drafts.set(center, draft);
  }
  const send = (type, data) => ui.request({ type, turn: m.turn, ...data });
  const wrap = node('section', '', 'carpetball');
  const header = node('div', '', 'cb-header');
  header.append(score(room, ui, m.order[0], 0), node('span', `${m.amount} balls per side`, 'cb-format'),
    score(room, ui, m.order[1], 1));
  const { frame, surface } = boardView(m, node);
  const elements = drawBalls(m, ui, surface);
  wrap.append(header, frame);
  if (m.lastThrow && m.stage !== 'settling') {
    const balls = m.lastThrow.exits.filter(exit => exit.id !== 'cue').length;
    const cue = m.lastThrow.exits.find(exit => exit.id === 'cue');
    const summary = `${nameOf(ui, m.lastThrow.thrower)}’s last throw removed ${balls} colored ${balls === 1 ? 'ball' : 'balls'}.`;
    const cueResult = cue ? cue.type === 'trough' ? ' The cue went into a trough.' : ' The cue went off the table.' : '';
    wrap.append(node('p', summary + cueResult, 'cb-shot-result'));
  }
  if (room.players.length > 2 || m.departed.length || m.queues.some(queue => queue.length)) wrap.append(queues(room, ui, send));
  center.append(wrap);
  $('status').textContent = statusText(room, ui);
  const controls = node('div', '', 'cb-controls');
  if (m.legalActions.includes('carpet-place')) placement(room, ui, surface, elements, controls, send, draft);
  if (m.legalActions.includes('carpet-throw')) shotControls(room, ui, surface, controls, send, draft);
  if (m.stage === 'extension' && me === host) {
    controls.append(control(ui, 'Start seven-ball tiebreak', () => send('carpet-extension'), 'cb-primary'));
  }
  if (m.phase === 'finished' && me === host) {
    const winner = m.winners[0];
    const hasSeats = m.order.every((id, index) => (!m.departed.includes(id) && room.players.some(player => player.id === id))
      || m.queues[index].some(id => room.players.some(player => player.id === id)));
    if (hasSeats) controls.append(control(ui, winner ? 'Start next match' : 'Start new match', () => send('carpet-next-match'), 'cb-primary'));
    else controls.append(node('span', 'A spectator can join the open side’s line to start the next match.'));
  }
  if (controls.childNodes.length) $('answers').append(controls);
  if (m.legalActions.includes('carpet-forfeit')) $('answers').append(forfeit(room, ui, send));
}
