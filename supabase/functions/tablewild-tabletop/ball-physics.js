export const BALL_STEP = 1 / 120;

const epsilon = 1e-8;
const edges = [
  ['left', 'x', 'y', -1, 'width'],
  ['right', 'x', 'y', 1, 'width'],
  ['top', 'y', 'x', -1, 'height'],
  ['bottom', 'y', 'x', 1, 'height'],
];

// Coordinates use table units; velocities use table units per second. Kinematic
// discs follow their supplied velocity and transfer impulse without taking it.
export function createBallState(balls) {
  return {
    balls: balls.map(ball => ({ vx: 0, vy: 0, radius: 1, mass: 1, ...ball })),
    exits: [],
    events: [],
    steps: 0,
  };
}

function crossing(x, y, vx, vy, radius) {
  const distance = x * x + y * y - radius * radius;
  const approach = x * vx + y * vy;
  if (approach >= -epsilon) return Infinity;
  if (distance <= epsilon) return 0;
  const speed = vx * vx + vy * vy;
  const discriminant = approach * approach - speed * distance;
  return discriminant > 0 ? distance / (-approach + Math.sqrt(discriminant)) : Infinity;
}

function edgeAction(rule, cross) {
  if (typeof rule === 'string') return { type: rule };
  return rule?.openings?.find(gap => cross >= gap.min && cross <= gap.max) ?? rule ?? { type: 'rail' };
}

function nextContact(balls, limit, options) {
  let selected = null;
  function consider(time, contact) {
    if (time <= limit && (!selected || time < selected.time - epsilon)) selected = { time, ...contact };
  }
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.exit) continue;
    if (!a.kinematic) {
      for (const [side, axis, cross, direction, dimension] of edges) {
        const speed = a['v' + axis];
        if (speed * direction <= epsilon) continue;
        const edge = direction > 0 ? options[dimension] : 0;
        const boundary = edge - direction * a.radius;
        const touchTime = Math.max(0, (boundary - a[axis]) / speed);
        if (touchTime > limit) continue;
        const rule = options.edges?.[side];
        const crossAt = time => a[cross] + a['v' + cross] * time;
        const opening = edgeAction(rule, crossAt(touchTime));
        const type = opening.type ?? 'rail';
        if (type === 'rail' || type === 'trough') {
          consider(touchTime, { a, axis, type, side, boundary, pocket: opening.id });
          continue;
        }
        const clearance = type === 'out' || type === 'off-table' ? a.radius : 0;
        const exitTime = Math.max(0, (edge + direction * clearance - a[axis]) / speed);
        consider(exitTime, { a, type, side, pocket: opening.id });
      }
      for (const { id, x, y, radius, type = 'pocket' } of options.pockets ?? []) {
        const dx = a.x - x;
        const dy = a.y - y;
        const time = dx * dx + dy * dy < radius * radius ? 0 : crossing(dx, dy, a.vx, a.vy, radius);
        consider(time, { a, type, side: 'pocket', pocket: id });
      }
    }
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (b.exit || (a.kinematic && b.kinematic)) continue;
      const time = crossing(b.x - a.x, b.y - a.y, b.vx - a.vx, b.vy - a.vy, a.radius + b.radius);
      consider(time, { a, b, type: 'collision' });
    }
  }
  return selected;
}

function advance(balls, time) {
  for (const ball of balls) {
    if (ball.exit) continue;
    ball.x += ball.vx * time;
    ball.y += ball.vy * time;
  }
}

function bounce(a, b, restitution) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= epsilon) return;
  const x = dx / distance;
  const y = dy / distance;
  const weightA = a.kinematic ? 0 : 1 / a.mass;
  const weightB = b.kinematic ? 0 : 1 / b.mass;
  const impulse = (1 + restitution) * ((a.vx - b.vx) * x + (a.vy - b.vy) * y) / (weightA + weightB);
  a.vx -= impulse * weightA * x;
  a.vy -= impulse * weightA * y;
  b.vx += impulse * weightB * x;
  b.vy += impulse * weightB * y;
}

// Mutates state for one fixed step. Contacts are swept within that step so fast
// balls and driven mallets cannot skip over discs, rail planes, or pockets.
export function stepBalls(state, options) {
  const { balls, exits, events, steps } = state;
  const { restitution = 0.9, railRestitution = restitution, friction = 0, stopSpeed = 0.01 } = options;
  let remaining = BALL_STEP;
  // The cap keeps a densely packed rack from trapping the step in contact resolution.
  for (let count = 0; count < 64 && remaining > epsilon; count++) {
    const contact = nextContact(balls, remaining, options);
    const time = contact?.time ?? remaining;
    advance(balls, time);
    remaining -= time;
    if (!contact) break;
    const { a, b, type, side, axis, boundary, pocket } = contact;
    const at = (steps + 1) * BALL_STEP - remaining;
    if (type === 'collision') {
      bounce(a, b, restitution);
      if (options.trace) events.push({ type, a: a.id, b: b.id, at, ax: a.x, ay: a.y, bx: b.x, by: b.y });
    } else if (type === 'rail') {
      a[axis] = boundary;
      a['v' + axis] *= -railRestitution;
      if (options.trace) events.push({ type, id: a.id, side, at, x: a.x, y: a.y });
    } else {
      a.exit = { id: a.id, type, side, at };
      if (pocket !== undefined) a.exit.pocket = pocket;
      a.vx = a.vy = 0;
      exits.push(a.exit);
      if (options.trace) events.push({ ...a.exit, x: a.x, y: a.y });
    }
  }
  for (const ball of balls) {
    if (ball.exit || ball.kinematic) continue;
    const speed = Math.hypot(ball.vx, ball.vy);
    const nextSpeed = speed - friction * BALL_STEP;
    const factor = nextSpeed > stopSpeed && speed > 0 ? nextSpeed / speed : 0;
    ball.vx *= factor;
    ball.vy *= factor;
  }
  state.steps++;
  return state;
}

const settled = balls => !balls.some(ball => !ball.exit && (ball.vx || ball.vy));
const frame = balls => balls.map(ball => ball.exit ? null : [Math.round(ball.x * 10) / 10, Math.round(ball.y * 10) / 10]);

// Frames share the input disc order. Exited discs occupy a null slot. Omit
// sampleEvery to keep simulation headless, or set it to 4 for 30 fps.
export function simulateBalls(balls, options) {
  const { sampleEvery = 0, maxSteps = 1200 } = options;
  const state = createBallState(balls);
  const frames = sampleEvery ? [frame(state.balls)] : [];
  while (state.steps < maxSteps) {
    stepBalls(state, options);
    const stopped = settled(state.balls);
    if (sampleEvery && (stopped || state.steps === maxSteps || state.steps % sampleEvery === 0)) {
      frames.push(frame(state.balls));
    }
    if (stopped) break;
  }
  return { ...state, frames, settled: settled(state.balls) };
}
