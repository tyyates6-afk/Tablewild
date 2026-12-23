import { canPlacePoolCue } from '../supabase/functions/tablewild-tabletop/pool-table.js';

export const poolBook = {
  title: 'Eight-Ball Pool',
  setup: 'Two players use a full 15-ball rack. The 8 sits in the center and the rear corners hold one ball from each group. A random draw picks the breaker, who places the cue behind the head string. Other players watch.',
  turn: 'Break without a call. Pocket an object ball legally to keep shooting on an open table. If none drops, four different object balls must reach a rail. On later shots, name a ball and pocket or call Safety. The first legal called pot assigns solids or stripes. Contact your own group first, then sink a ball or drive any ball to a rail. A foul gives your opponent ball in hand. Fouls and the 8 on the break bring up the applicable choices.',
  controls: 'Tap the felt to select a cue position when you have ball in hand, then confirm. Tap again to aim. The position fields and angle and power sliders work with a keyboard. The table uses flat physics with no spin, jumps, or referee calls. Shots unlock when the balls stop.',
  example: 'On an open table, call 12 into Upper middle. If 12 drops there with no foul, you get stripes and take another shot. A called safety passes play even if a ball drops.',
  win: 'Clear your group, then call and legally pocket the 8 on a later shot. An early 8, an 8 in the wrong pocket, or an 8 pocketed with a foul loses the rack. The break has its own spotting and re-rack options.',
  reference: 'https://wpapool.com/wp-content/uploads/2026/10/WPA-Rules-2026-10-21-211.pdf',
  referenceLabel: 'WPA Rules of Play, section 4',
  diagram: [['15', 'Break from behind the line'], ['1–7 / 9–15', 'Clear your group'], ['8', 'Call the winning pocket']],
};

const copies = {
  accept: 'Accept table',
  head: 'Ball in hand behind the line',
  spot: 'Spot the 8 and shoot',
  'spot-head': 'Spot the 8 and take ball in hand',
  rerack: 'Re-rack and break',
  'rerack-other': 'Re-rack for the original breaker',
};
const foulText = {
  scratch: 'Scratch',
  'off-table': 'Ball off the table',
  'head-string': 'Illegal shot from behind the head string',
  'no-contact': 'No object ball contacted',
  'wrong-first': 'Wrong ball contacted first',
  'no-rail': 'No pocket or rail after contact',
};
const eightText = {
  win: 'Legal 8-ball',
  early: '8-ball pocketed before the group was cleared',
  uncalled: '8-ball pocketed without the correct call',
  'off-table': '8-ball off the table',
  foul: '8-ball pocketed on a foul',
};
const colors = ['#e5b425', '#385ced', '#e34044', '#8253b6', '#f27f2b', '#31966a', '#8c2e33', '#22242a'];
const colorNames = ['Yellow', 'Blue', 'Red', 'Purple', 'Orange', 'Green', 'Maroon'];
const frame = 36;
const toRadians = angle => angle * Math.PI / 180;
const roundAngle = angle => Math.round(angle * 10) / 10;
const clip = (number, min, max) => Math.min(max, Math.max(min, number));
const ballLabel = id => id === 8 ? '8 · Black' : id + ' · ' + colorNames[(id - 1) % 8] + (id < 8 ? ' solid' : ' stripe');

function circle(ctx, x, y, radius, fill, stroke = null) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function segment(ctx, x, y, endX, endY, color, width = 1) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(endX, endY);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function tableBase(ctx, table, zone, placing, call) {
  const { width, height, pockets, headString, footSpot } = table;
  ctx.fillStyle = '#41281e';
  ctx.fillRect(-frame, -frame, width + 2 * frame, height + 2 * frame);
  ctx.fillStyle = '#6b432b';
  ctx.fillRect(-frame + 4, -frame + 4, width + 2 * (frame - 4), height + 2 * (frame - 4));
  ctx.fillStyle = '#144b39';
  ctx.fillRect(-10, -10, width + 20, height + 20);
  const felt = ctx.createLinearGradient(0, 0, width * 0.6, height);
  felt.addColorStop(0, '#317454');
  felt.addColorStop(1, '#1c563d');
  ctx.fillStyle = felt;
  ctx.fillRect(0, 0, width, height);
  if (placing) {
    ctx.fillStyle = 'rgba(250, 220, 150, 0.18)';
    ctx.fillRect(0, 0, zone === 'head' ? headString : width, height);
  }
  ctx.setLineDash([6, 8]);
  segment(ctx, headString, 0, headString, height, 'rgba(242, 232, 190, 0.55)', 1.5);
  ctx.setLineDash([]);
  circle(ctx, footSpot.x, footSpot.y, 3, '#dccd99');
  for (let column = 1; column < 8; column++) {
    if (column === 4) continue;
    for (const y of [-24, height + 24]) circle(ctx, width * column / 8, y, 3, '#dda872');
  }
  for (let row = 1; row < 4; row++) {
    for (const x of [-24, width + 24]) circle(ctx, x, height * row / 4, 3, '#dda872');
  }
  for (const pocket of pockets) {
    ctx.lineWidth = call?.pocket === pocket.id ? 4 : 2;
    circle(ctx, pocket.x, pocket.y, pocket.radius, '#111917', call?.pocket === pocket.id ? '#ffd88b' : '#26372d');
  }
}

function drawBall(ctx, ball, radius) {
  const { id, x, y } = ball;
  if (id === 'cue') {
    circle(ctx, x, y, radius, '#fdf5e2', '#d8cdb6');
    circle(ctx, x - radius * 0.28, y - radius * 0.33, radius * 0.27, '#fffdfa');
    return;
  }
  const color = colors[(id - 1) % 8];
  circle(ctx, x, y, radius, id > 8 ? '#f9edda' : color, '#212e28');
  if (id > 8) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(x - radius, y - radius * 0.5, 2 * radius, radius);
    ctx.restore();
  }
  circle(ctx, x, y, radius * 0.61, '#fff8e9');
  ctx.fillStyle = '#202822';
  ctx.font = '700 10px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(id, x, y + 0.5);
}

function drawAim(ctx, cue, balls, table, angle) {
  const { width, height, radius } = table;
  const dx = Math.cos(toRadians(angle));
  const dy = Math.sin(toRadians(angle));
  const wall = (direction, value, size) => Math.abs(direction) < 0.000001 ? Infinity
    : ((direction > 0 ? size - radius : radius) - value) / direction;
  let distance = Math.min(wall(dx, cue.x, width), wall(dy, cue.y, height));
  let target = null;
  for (const ball of balls) {
    if (ball.id === 'cue') continue;
    const x = ball.x - cue.x;
    const y = ball.y - cue.y;
    const along = x * dx + y * dy;
    const offset = x * dy - y * dx;
    if (along < 0 || Math.abs(offset) >= 2 * radius) continue;
    const impact = Math.max(0, along - Math.sqrt(4 * radius ** 2 - offset ** 2));
    if (impact < distance) {
      distance = impact;
      target = ball;
    }
  }
  const x = cue.x + distance * dx;
  const y = cue.y + distance * dy;
  ctx.setLineDash([7, 8]);
  segment(ctx, cue.x, cue.y, x, y, '#fff0bb', 2);
  if (target) {
    segment(ctx, target.x, target.y, target.x + (target.x - x) * 2.5, target.y + (target.y - y) * 2.5,
      '#fff0bb', 2);
  }
  ctx.setLineDash([]);
  ctx.lineWidth = 1.5;
  circle(ctx, x, y, radius, 'rgba(255, 240, 187, 0.16)', '#fff0bb');
}

function replayFrame(replay, now) {
  const { ids, frames, at, interval, time } = replay;
  const elapsed = clip(now - at, 0, time);
  const index = Math.min(frames.length - 2, Math.floor(elapsed / interval));
  const first = frames[Math.max(0, index)];
  const second = frames[index + 1];
  const length = Math.min(interval, time - index * interval);
  const blend = second && length > 0 ? clip((elapsed - index * interval) / length, 0, 1) : 0;
  return ids.flatMap((id, index) => {
    const start = first[index];
    const end = second?.[index];
    if (!start || (!end && blend >= 1)) return [];
    const [x, y] = end ? start.map((value, axis) => value + (end[axis] - value) * blend) : start;
    return [{ id, x, y }];
  });
}

function labelInput(node, label, input) {
  const wrap = node('label', '', 'pool-field');
  wrap.append(node('span', label), input);
  return wrap;
}

function select(node, placeholder, items) {
  const input = node('select');
  const first = node('option', placeholder);
  first.value = '';
  first.disabled = true;
  input.append(first);
  for (const [value, label] of items) {
    const option = node('option', label);
    option.value = value;
    input.append(option);
  }
  input.value = '';
  return input;
}

function createPlacement(ui, m, controls, draft, paint) {
  const { node, button, request } = ui;
  const { radius, width, height } = m.table;
  const fields = node('div', '', 'pool-fields');
  const inputs = {};
  for (const [axis, size] of [['x', width], ['y', height]]) {
    const input = node('input');
    input.type = 'number';
    input.min = radius;
    input.max = axis === 'x' && m.ballInHand === 'head' ? m.table.headString - 0.1 : size - radius;
    input.step = 'any';
    input.inputMode = 'decimal';
    input.value = draft.position[axis];
    input.addEventListener('input', () => {
      draft.position[axis] = input.valueAsNumber;
      refresh();
    });
    inputs[axis] = input;
    fields.append(labelInput(node, axis === 'x' ? 'Cue position across' : 'Cue position down', input));
  }
  const confirm = button(node, 'Place cue ball', () => request({ type: 'pool-place', turn: m.turn, ...draft.position }), true);
  fields.append(confirm);
  const help = node('p', '', 'pool-help');
  help.setAttribute('aria-live', 'polite');
  const validText = m.ballInHand === 'head' ? 'Choose a clear spot to the left of the dashed head string.'
    : 'Choose any clear spot on the felt.';
  const refresh = () => {
    confirm.disabled = !canPlacePoolCue(m.balls, draft.position, m.ballInHand);
    help.textContent = confirm.disabled ? 'This spot is blocked or outside the allowed area.' : validText;
    paint();
  };
  controls.append(help, fields);
  refresh();
  return point => {
    for (const axis of ['x', 'y']) {
      draft.position[axis] = Math.round(point[axis] * 10) / 10;
      inputs[axis].value = draft.position[axis];
    }
    refresh();
  };
}

function createShot(ui, m, controls, draft, paint) {
  const { node, button, request } = ui;
  const fields = node('div', '', 'pool-fields');
  const breaking = m.stage === 'break';
  const power = node('input');
  power.type = 'range';
  power.min = 1;
  power.max = 100;
  power.step = 1;
  power.value = draft.power;
  const angle = node('input');
  angle.type = 'range';
  angle.min = -180;
  angle.max = 180;
  angle.step = 0.1;
  angle.value = draft.angle;
  const powerWrap = labelInput(node, 'Power', power);
  const angleWrap = labelInput(node, 'Aim', angle);
  const angleValue = node('output');
  const powerValue = node('output');
  angleWrap.append(angleValue);
  powerWrap.append(powerValue);
  fields.append(angleWrap, powerWrap);
  const ball = select(node, 'Choose ball', m.callBalls.map(id => [id, ballLabel(id)]));
  const safety = node('option', 'Safety');
  safety.value = 'safety';
  ball.append(safety);
  ball.value = draft.ball;
  const pocket = select(node, 'Choose pocket', m.table.pockets.map(p => [p.id, p.label]));
  pocket.value = draft.pocket;
  if (!breaking) fields.append(labelInput(node, 'Call', ball), labelInput(node, 'Pocket', pocket));
  const action = button(node, breaking ? 'Break' : 'Shoot', () => request({
    type: 'pool-shoot', turn: m.turn, angle: draft.angle, strength: draft.power / 100,
    ...(breaking ? {} : { ball: Number(draft.ball), pocket: draft.pocket, safety: draft.ball === 'safety' }),
  }), true);
  fields.append(action);
  controls.append(node('p', breaking ? 'Aim at the rack and set the power.' : 'Tap the felt to aim. Call a ball and pocket or choose Safety.',
    'pool-help'), fields);
  const refresh = () => {
    angleValue.textContent = draft.angle + '°';
    powerValue.textContent = draft.power + '%';
    angle.setAttribute('aria-valuetext', draft.angle + ' degrees');
    power.setAttribute('aria-valuetext', draft.power + ' percent');
    pocket.disabled = draft.ball === 'safety';
    action.disabled = !breaking && draft.ball !== 'safety' && !(draft.ball && draft.pocket);
    paint();
  };
  angle.addEventListener('input', () => {
    draft.angle = angle.valueAsNumber;
    refresh();
  });
  power.addEventListener('input', () => {
    draft.power = power.valueAsNumber;
    refresh();
  });
  ball.addEventListener('change', () => {
    draft.ball = ball.value;
    refresh();
  });
  pocket.addEventListener('change', () => {
    draft.pocket = pocket.value;
    refresh();
  });
  refresh();
  return point => {
    const cue = m.balls.find(ball => ball.id === 'cue');
    if (!cue) return;
    const dx = point.x - cue.x;
    const dy = point.y - cue.y;
    if (Math.hypot(dx, dy) <= m.table.radius) return;
    draft.angle = angle.value = roundAngle(Math.atan2(dy, dx) * 180 / Math.PI);
    refresh();
  };
}

export function pool(room, ui) {
  const { match: m, me } = room;
  const { $, node, player, button, request, now } = ui;
  const { width, height, radius, headString } = m.table;
  const stage = node('section', '', 'pool-stage');
  const canvas = node('canvas', '', 'pool-table');
  canvas.width = (width + 2 * frame) * 2;
  canvas.height = (height + 2 * frame) * 2;
  canvas.setAttribute('aria-label', 'Eight-ball table with six pockets. The dashed head string is near the left end.');
  const ctx = canvas.getContext('2d');
  const controls = node('div', '', 'pool-controls');
  stage.append(canvas);
  $('center').append(stage);
  const status = $('status');
  const cue = m.balls.find(ball => ball.id === 'cue');
  const place = m.legalActions.includes('pool-place');
  const shoot = m.legalActions.includes('pool-shoot');
  const draft = { place: place && !cue, angle: 0, power: m.stage === 'break' ? 100 : 60, ball: '', pocket: '',
    position: { x: cue?.x ?? headString / 2, y: cue?.y ?? height / 2 } };
  const paint = (balls = m.balls) => {
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, frame * 2, frame * 2);
    const call = m.replay?.call ?? (!draft.place && draft.ball !== 'safety' ? draft : null);
    tableBase(ctx, m.table, m.ballInHand, draft.place, call);
    if (shoot && !draft.place && cue) drawAim(ctx, cue, balls, m.table, draft.angle);
    ctx.lineWidth = 1;
    for (const ball of balls) {
      if (draft.place && ball.id === 'cue') continue;
      if (ball.id === Number(call?.ball)) {
        ctx.lineWidth = 2.5;
        circle(ctx, ball.x, ball.y, radius + 3, '#ffd88b', '#ffd88b');
        ctx.lineWidth = 1;
      }
      drawBall(ctx, ball, radius);
    }
    if (draft.place && Number.isFinite(draft.position.x) && Number.isFinite(draft.position.y)) {
      const valid = canPlacePoolCue(m.balls, draft.position, m.ballInHand);
      const { x, y } = draft.position;
      ctx.lineWidth = 2.5;
      circle(ctx, x, y, radius, 'rgba(255, 247, 216, 0.56)', valid ? '#fff5cb' : '#f6a49d');
    }
  };
  const last = m.lastShot;
  const resultText = last && (last.eight ? eightText[last.eight] : last.foul ? foulText[last.foul]
    : last.illegalBreak ? 'Illegal break · fewer than four object balls reached a rail'
      : last.pocketed.length ? 'Pocketed ' + last.pocketed.map(ball => ball.id).join(', ')
        : last.call?.safety ? 'Safety' : '');
  if (resultText) stage.append(node('p', resultText, 'pool-result'));
  if (m.phase === 'finished') {
    status.textContent = m.winners.length ? player(m.winners[0]).name + ' wins the rack.' : 'The rack ended.';
  } else if (m.replay) {
    const call = m.replay.call;
    const pocket = m.table.pockets.find(p => p.id === call?.pocket);
    const who = m.replay.shooter === me ? 'Your shot' : player(m.replay.shooter).name + ' shoots';
    status.textContent = who + (pocket ? ' · ' + call.ball + ' to ' + pocket.label : call?.safety ? ' · Safety' : '');
    const animate = () => {
      if (!canvas.isConnected) return;
      const time = now();
      paint(replayFrame(m.replay, time));
      if (time < m.replay.at + m.replay.duration) requestAnimationFrame(animate);
    };
    animate();
    return;
  } else {
    const who = me === m.actor ? 'Your turn' : player(m.actor).name + ' to play';
    const label = m.stage === 'break' ? 'Break' : m.stage === 'choice' ? 'Break choice'
      : m.ballInHand === 'head' ? 'Ball in hand behind the line' : m.ballInHand ? 'Ball in hand' : '';
    status.textContent = who + (label ? ' · ' + label : '');
  }
  paint();
  if (m.legalActions.includes('pool-choice')) {
    controls.classList.add('pool-fields');
    controls.append(...m.choices.map((choice, index) => button(node, copies[choice],
      () => request({ type: 'pool-choice', choice, turn: m.turn }), index === 0)));
    $('answers').append(controls);
    return;
  }
  if (!shoot && !place) return;
  let boardAction;
  function drawControls() {
    controls.replaceChildren();
    if (place && shoot) {
      const change = button(node, draft.place ? 'Keep current cue position' : 'Move cue ball', () => {
        draft.place = !draft.place;
        drawControls();
        controls.querySelector('button')?.focus();
      });
      controls.append(change);
    }
    boardAction = draft.place ? createPlacement(ui, m, controls, draft, paint) : createShot(ui, m, controls, draft, paint);
    for (const ball of m.spotBalls) {
      controls.append(button(node, 'Spot ball ' + ball, () => request({ type: 'pool-spot', ball, turn: m.turn })));
    }
  }
  drawControls();
  $('answers').append(controls);
  canvas.classList.add('pool-table-interactive');
  canvas.addEventListener('click', event => {
    const rect = canvas.getBoundingClientRect();
    boardAction({
      x: (event.clientX - rect.left) / rect.width * (width + 2 * frame) - frame,
      y: (event.clientY - rect.top) / rect.height * (height + 2 * frame) - frame,
    });
  });
}
