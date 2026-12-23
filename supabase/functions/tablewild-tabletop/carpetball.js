import { BALL_STEP, simulateBalls } from './ball-physics.js';
import { finish, publicTurn, seated } from './seats.js';
import { requireMove } from './validation.js';

const width = 1000;
const height = 230;
const radius = 17;
const setupDepth = width / 5;
const railInset = 64;
const sampleEvery = 5;
const minimumSpeed = 300;
const maximumSpeed = 1040;
const friction = 300;
const stopSpeed = 3;
const pitch = 2 * radius + 3;
const files = Math.floor(setupDepth / pitch);
const ranks = Math.floor(height / pitch);
const capacity = files * ranks;
const table = { width, height, radius, setupDepth, capacity, railInset };
const sideRail = { type: 'rail', openings: [
  { min: -Infinity, max: railInset, type: 'off-table' },
  { min: width - railInset, max: Infinity, type: 'off-table' },
] };
const rotateTurn = m => { m.turn = crypto.randomUUID(); };
const opponent = (m, id) => m.order[1 - m.order.indexOf(id)];
const queuedSide = (m, id) => m.queues.findIndex(queue => queue.includes(id));
const onTable = (m, id) => m.order.includes(id) && !m.departed.includes(id);

function rack(m, amount) {
  const columns = Math.ceil(amount / ranks);
  return m.order.flatMap((owner, side) => Array.from({ length: amount }, (_, index) => {
    const column = Math.floor(index / ranks);
    const rowSize = Math.min(ranks, amount - column * ranks);
    const x = setupDepth / 2 + (column - (columns - 1) / 2) * pitch;
    return {
      id: `${side}-${index + 1}`, owner, x: side ? width - x : x,
      y: height / 2 + (index % ranks - (rowSize - 1) / 2) * pitch,
    };
  }));
}

function layout(m, amount, starter) {
  m.balls = rack(m, amount);
  Object.assign(m, {
    amount, starter, stage: 'setup', phase: 'play', actor: null, ready: [],
    throws: Object.fromEntries(m.order.map(id => [id, 0])),
    scores: Object.fromEntries(m.order.map(id => [id, amount])),
    reply: null, replay: null, advanceAt: null, winners: [],
  });
}

function start(room) {
  const m = seated(room, room.players.slice(0, 2));
  Object.assign(m, { queues: [[], []], departed: [], result: null, matchNumber: 1, extension: false });
  layout(m, 7, m.order[0]);
}

function place(m, id, { ball: ballId, x, y }) {
  const ball = m.balls.find(candidate => candidate.id === ballId && candidate.owner === id);
  requireMove(ball, 'Choose one of your balls.');
  const localX = id === m.order[0] ? x : width - x;
  requireMove(Number.isFinite(x) && Number.isFinite(y)
    && localX >= radius && localX <= setupDepth - radius && y >= radius && y <= height - radius,
  'Keep the whole ball inside your setup zone.');
  requireMove(!m.balls.some(other => other !== ball && Math.hypot(x - other.x, y - other.y) < 2 * radius),
    'Leave room between the balls.');
  Object.assign(ball, { x, y });
  m.ready = m.ready.filter(player => player !== id);
}

function recount(m) {
  for (const id of m.order) m.scores[id] = 0;
  for (const ball of m.balls) m.scores[ball.owner]++;
}

function win(m, winner, type = 'win') {
  m.result = { type, winner, amount: m.amount };
  m.stage = 'result';
  m.replay = null;
  delete m.pending;
  finish(m, [winner]);
}

function tie(m) {
  m.result = { type: 'tie', amount: m.amount };
  if (!m.extension && m.round === 1) {
    m.round++;
    layout(m, 3, opponent(m, m.starter));
    return;
  }
  const amount = m.amount + 2;
  if (amount > capacity || (!m.extension && m.amount === 7)) {
    Object.assign(m, {
      stage: 'extension', actor: null, reply: null, replay: null, advanceAt: null,
    });
    return;
  }
  m.round++;
  layout(m, amount, opponent(m, m.starter));
}

function adjudicate(m, actor, thrown) {
  const [left, right] = m.order;
  if (m.scores[left] && m.scores[right]) {
    m.stage = 'throw';
    m.actor = thrown ? opponent(m, actor) : actor;
    return;
  }
  const difference = m.throws[left] - m.throws[right];
  if (difference) {
    m.stage = 'reply';
    m.actor = difference > 0 ? right : left;
    m.reply = m.actor;
  } else if (!m.scores[left] && !m.scores[right]) tie(m);
  else win(m, m.scores[left] ? left : right);
}

function launch(m, id, action, now) {
  const { y, angle, strength } = action;
  requireMove(Number.isFinite(y) && y >= radius && y <= height - radius
    && Number.isFinite(angle) && Math.abs(angle) <= 80
    && Number.isFinite(strength) && strength >= 0 && strength <= 1, 'Choose a legal cue position, angle and strength.');
  const direction = id === m.order[0] ? 1 : -1;
  const radians = angle * Math.PI / 180;
  const speed = minimumSpeed + (maximumSpeed - minimumSpeed) * strength;
  const cue = {
    id: 'cue', x: direction === 1 ? -radius : width + radius, y, radius,
    vx: direction * Math.cos(radians) * speed, vy: Math.sin(radians) * speed,
  };
  const physics = simulateBalls([...m.balls.map(ball => ({ ...ball, radius })), cue], {
    width, height,
    edges: { left: 'trough', right: 'trough', top: sideRail, bottom: sideRail },
    friction, stopSpeed, restitution: 0.94, sampleEvery,
    maxSteps: Math.ceil(maximumSpeed / (friction * BALL_STEP)) + 30,
  });
  requireMove(physics.settled, 'That throw could not settle. Try another angle or strength.');
  m.throws[id]++;
  const duration = Math.round(physics.steps * BALL_STEP * 1000);
  m.pending = {
    balls: physics.balls.filter(ball => ball.owner && !ball.exit)
      .map(({ id, owner, x, y }) => ({ id, owner, x, y })),
    exits: physics.exits.map(({ id, type, side }) => ({ id, type, side })),
  };
  m.replay = {
    balls: [...m.balls.map(({ id, owner }) => ({ id, owner })), { id: 'cue' }],
    frames: physics.frames, at: now, interval: sampleEvery * BALL_STEP * 1000, duration,
    thrower: id,
  };
  Object.assign(m, { stage: 'settling', actor: null, advanceAt: now + Math.max(450, duration) });
  rotateTurn(m);
}

function next(m, players, now) {
  if (m.stage !== 'settling' || now < m.advanceAt) return;
  m.balls = m.pending.balls;
  m.lastThrow = { thrower: m.replay.thrower, exits: m.pending.exits };
  m.replay = null;
  m.advanceAt = null;
  delete m.pending;
  recount(m);
  adjudicate(m, m.lastThrow.thrower, true);
  rotateTurn(m);
}

function queue(m, id, action, players) {
  requireMove(players.includes(id) && !onTable(m, id), 'Only spectators can join a line.');
  const current = queuedSide(m, id);
  if (action.type === 'carpet-leave-line') {
    requireMove(current >= 0, 'You are not in line.');
    m.queues[current] = m.queues[current].filter(player => player !== id);
    return;
  }
  requireMove(current < 0, 'Leave your current line before choosing a side.');
  requireMove(action.side === 0 || action.side === 1, 'Choose a side.');
  m.queues[action.side].push(id);
}

function nextSeats(m, players) {
  const winner = m.winners[0];
  return m.order.map((id, side) =>
    (id === winner && players.includes(id) && id)
    || m.queues[side].find(player => players.includes(player) && !onTable(m, player))
    || (players.includes(id) && id)
    || null);
}

function nextMatch(m, players) {
  const order = nextSeats(m, players);
  const winner = m.winners[0];
  requireMove(order.every(Boolean) && new Set(order).size === 2, 'Both sides need a player before the next match.');
  for (let side = 0; side < order.length; side++) {
    m.queues[side] = m.queues[side].filter(id => id !== order[side] && players.includes(id));
  }
  Object.assign(m, {
    order, hands: Object.fromEntries(order.map(id => [id, []])),
    departed: [], matchNumber: m.matchNumber + 1, round: 1, result: null, lastThrow: null, extension: false,
  });
  layout(m, 7, winner === order[0] ? order[1] : order[0]);
  rotateTurn(m);
}

function roomLeave(m, id, now, { players }) {
  m.queues = m.queues.map(queue => queue.filter(player => player !== id));
  if (!onTable(m, id)) return;
  m.departed.push(id);
  delete m.hands[id];
  if (m.phase === 'finished') return;
  const other = opponent(m, id);
  if (players.includes(other)) win(m, other, 'departure');
  else {
    m.stage = 'result';
    m.result = { type: 'abandoned' };
    finish(m, []);
  }
  rotateTurn(m);
}

function move(m, id, action, now, { host, players = m.order } = {}) {
  requireMove(action.turn === m.turn, 'That Carpetball stage has ended.');
  if (action.type === 'carpet-line' || action.type === 'carpet-leave-line') return queue(m, id, action, players);
  if (action.type === 'carpet-next-match') {
    requireMove(id === host && m.phase === 'finished', 'The host can start the next match after this one ends.');
    return nextMatch(m, players);
  }
  if (action.type === 'carpet-extension') {
    requireMove(id === host && m.stage === 'extension' && m.phase === 'play', 'Only the host can start the provisional extension.');
    requireMove(m.amount + 2 <= capacity, 'The next round would exceed this table’s capacity.');
    m.extension = true;
    m.round++;
    layout(m, m.amount + 2, opponent(m, m.starter));
    rotateTurn(m);
    return;
  }
  requireMove(onTable(m, id) && m.phase === 'play', 'Only the two seated players can play this match.');
  if (m.stage === 'setup') {
    if (action.type === 'carpet-place') return place(m, id, action);
    if (action.type === 'carpet-unready') {
      m.ready = m.ready.filter(player => player !== id);
      return;
    }
    requireMove(action.type === 'carpet-ready', 'Arrange your balls and confirm Ready.');
    if (!m.ready.includes(id)) m.ready.push(id);
    if (m.ready.length === 2) {
      Object.assign(m, { stage: 'throw', actor: m.starter });
      rotateTurn(m);
    }
    return;
  }
  requireMove((m.stage === 'throw' || m.stage === 'reply') && m.actor === id,
    'Wait until the table settles and it is your turn.');
  if (action.type === 'carpet-throw') return launch(m, id, action, now);
  requireMove(action.type === 'carpet-forfeit', 'Only the cue can move balls during play. Use Forfeit own ball to remove one deliberately.');
  const ball = m.balls.find(candidate => candidate.id === action.ball && candidate.owner === id);
  requireMove(ball, 'Choose one of your surviving balls to forfeit.');
  m.balls = m.balls.filter(candidate => candidate !== ball);
  recount(m);
  adjudicate(m, id, false);
  rotateTurn(m);
}

function view(m, id) {
  const legalActions = [];
  if (onTable(m, id) && m.phase === 'play') {
    if (m.stage === 'setup') legalActions.push('carpet-place', m.ready.includes(id) ? 'carpet-unready' : 'carpet-ready');
    if (m.actor === id && (m.stage === 'throw' || m.stage === 'reply')) {
      legalActions.push('carpet-throw');
      if (m.scores[id]) legalActions.push('carpet-forfeit');
    }
  }
  if (!onTable(m, id)) legalActions.push(queuedSide(m, id) < 0 ? 'carpet-line' : 'carpet-leave-line');
  return {
    ...publicTurn(m), table, stage: m.stage, amount: m.amount, ready: m.ready, reply: m.reply,
    balls: m.balls, throws: m.throws, counts: m.scores, result: m.result, winners: m.winners,
    replay: m.replay, lastThrow: m.lastThrow, legalActions, queues: m.queues, departed: m.departed,
    extension: m.extension, matchNumber: m.matchNumber,
  };
}

export const carpetball = { start, move, next, view, roomLeave, simultaneous: true };
