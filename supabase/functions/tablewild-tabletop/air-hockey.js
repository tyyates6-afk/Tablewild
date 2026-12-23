import { BALL_STEP, createBallState, stepBalls } from './ball-physics.js';
import { finish, publicTurn, seated } from './seats.js';
import { requireMove } from './validation.js';

const table = {
  width: 960, height: 480, goalWidth: 152, puckRadius: 15, malletRadius: 27,
  malletSpeed: 1000, puckSpeed: 2400, winningScore: 7,
};
const { width, height, goalWidth, puckRadius, malletRadius, malletSpeed, puckSpeed } = table;
const stepMs = BALL_STEP * 1000;
const snapshotInterval = 50;
const serveDelay = 950;
const maxSteps = 18;
const maxTickGap = 850;
const heartbeatTimeout = 2500;
const goalMin = (height - goalWidth) / 2 + puckRadius;
const goalMax = (height + goalWidth) / 2 - puckRadius;
const goals = ['left', 'right'];
const goalEdges = Object.fromEntries(goals.map(side => [side, {
  type: 'rail', openings: [{ min: goalMin, max: goalMax, type: 'goal', id: side }],
}]));
const physicsOptions = { width, height, edges: goalEdges, restitution: 0.92, railRestitution: 0.93, friction: 22 };

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const targetInHalf = (side, x, y) => ({
  x: clamp(x, (side ? width / 2 : 0) + malletRadius, (side ? width : width / 2) - malletRadius),
  y: clamp(y, malletRadius, height - malletRadius),
});
const position = ({ x, y }) => ({ x, y });
const isPresent = (seen, now) => seen !== null && now - seen < heartbeatTimeout;
const rotateTurn = m => { m.turn = crypto.randomUUID(); };

function resetPoint(m, now, receivingSide = null) {
  const x = receivingSide === null ? width / 2 : width * (receivingSide ? 0.64 : 0.36);
  m.puck = { x, y: height / 2, vx: 0, vy: 0 };
  m.mallets = [0.18, 0.82].map(fraction => ({ x: width * fraction, y: height / 2, vx: 0, vy: 0 }));
  m.targets = m.mallets.map(position);
  m.snapshotAt = now;
  m.physicsAt = now;
  m.serveAt = now + serveDelay;
  m.advanceAt = now + snapshotInterval;
  m.stage = 'serve';
}

function setup(m, now, order) {
  Object.assign(m, {
    order, round: 1, phase: 'play', winners: [], result: null, lastGoal: null, rematchReady: [],
    departed: [], seen: [null, null], presenceAt: now, hands: Object.fromEntries(order.map(id => [id, []])),
    scores: Object.fromEntries(order.map(id => [id, 0])),
  });
  resetPoint(m, now);
  pause(m, now, 'waiting');
}

function start(room, round, previous, now = Date.now()) {
  const m = seated(room, room.players.slice(0, 2));
  setup(m, now, m.order);
}

function pause(m, now, reason) {
  m.resumeStage = m.stage;
  Object.assign(m, { stage: 'paused', pauseReason: reason, serveAt: null, advanceAt: null, snapshotAt: now, physicsAt: now });
  m.mallets.forEach(mallet => { mallet.vx = mallet.vy = 0; });
  m.targets = m.mallets.map(position);
}

function resume(m, now) {
  m.stage = m.resumeStage;
  m.pauseReason = null;
  m.serveAt = m.stage === 'serve' ? now + serveDelay : null;
  m.advanceAt = now + snapshotInterval;
  m.snapshotAt = m.physicsAt = now;
}

function malletVelocity(mallet, target) {
  const dx = target.x - mallet.x;
  const dy = target.y - mallet.y;
  const elapsed = Math.max(BALL_STEP, Math.hypot(dx, dy) / malletSpeed);
  return { vx: dx / elapsed, vy: dy / elapsed };
}

function score(m, goal, now) {
  const receivingSide = goals.indexOf(goal);
  const winner = m.order[1 - receivingSide];
  m.scores[winner]++;
  m.lastGoal = { player: winner, goal };
  rotateTurn(m);
  if (m.scores[winner] === table.winningScore) {
    m.stage = 'result';
    m.result = { type: 'win', winner };
    m.serveAt = null;
    m.snapshotAt = now;
    finish(m, [winner]);
    return;
  }
  m.round++;
  resetPoint(m, now, receivingSide);
}

function discState({ x, y, vx, vy }) {
  return { x, y, vx, vy };
}

function simulate(m, steps, now) {
  const state = createBallState([
    { ...m.puck, id: 'puck', radius: puckRadius },
    ...m.mallets.map((mallet, side) => ({ ...mallet, id: goals[side], radius: malletRadius, kinematic: true })),
  ]);
  const [puck, ...mallets] = state.balls;
  for (let step = 0; step < steps; step++) {
    for (const [side, mallet] of mallets.entries()) Object.assign(mallet, malletVelocity(mallet, m.targets[side]));
    const { vx, vy } = puck;
    stepBalls(state, physicsOptions);
    const goal = state.exits.pop();
    if (goal) {
      if (puck.y >= goalMin && puck.y <= goalMax) {
        m.puck = discState(puck);
        m.mallets = mallets.map(discState);
        score(m, goal.pocket, now);
        return;
      }
      // A diagonal shot can enter the opening at the rail yet clip its far lip.
      puck.x = goal.side === 'left' ? puckRadius : width - puckRadius;
      puck.vx = (goal.side === 'left' ? 1 : -1) * Math.abs(vx) * physicsOptions.railRestitution;
      puck.vy = vy;
      delete puck.exit;
    }
    const speed = Math.hypot(puck.vx, puck.vy);
    if (speed > puckSpeed) {
      puck.vx *= puckSpeed / speed;
      puck.vy *= puckSpeed / speed;
    }
    m.physicsAt += stepMs;
  }
  m.puck = discState(puck);
  m.mallets = mallets.map(discState);
  m.snapshotAt = m.physicsAt;
}

function advance(m, now) {
  m.presenceAt = now;
  if (m.stage !== 'live' && m.stage !== 'serve') return;
  if (!m.seen.every(seen => isPresent(seen, now))) return pause(m, now, 'connection');
  if (now - m.physicsAt > maxTickGap) return pause(m, now, 'connection');
  if (m.stage === 'serve') {
    if (now < m.serveAt) {
      m.physicsAt = now;
      return;
    }
    m.stage = 'live';
    m.serveAt = null;
    m.snapshotAt = m.physicsAt = now;
  }
  const elapsed = now - m.physicsAt;
  const steps = Math.min(maxSteps, Math.floor(elapsed / stepMs));
  if (steps === maxSteps && elapsed > maxSteps * stepMs) m.physicsAt = now - maxSteps * stepMs;
  if (steps > 0) simulate(m, steps, now);
}

function next(m, players, now) {
  if (!m.advanceAt || now < m.advanceAt) return;
  advance(m, now);
  if (m.advanceAt) m.advanceAt = now + snapshotInterval;
}

function rematch(m, id, now, { host, players }) {
  requireMove(m.phase === 'finished', 'Finish this match before starting another.');
  if (m.departed.length) {
    requireMove(id === host && players.length >= 2, 'The host can reopen the table with two players.');
    const order = m.order.filter(seat => players.includes(seat));
    const replacement = players.find(seat => !order.includes(seat));
    setup(m, now, [...order, replacement].slice(0, 2));
    return rotateTurn(m);
  }
  requireMove(m.order.includes(id), 'Only the seated players can request a rematch.');
  if (!m.rematchReady.includes(id)) m.rematchReady.push(id);
  if (m.rematchReady.length === 2) {
    setup(m, now, m.order);
    rotateTurn(m);
  }
}

function move(m, id, action, now, context = { host: m.order[0], players: m.order }) {
  requireMove(action.turn === m.turn, 'That point has ended.');
  if (action.type === 'air-rematch') return rematch(m, id, now, context);
  const side = m.order.indexOf(id);
  requireMove(side >= 0 && !m.departed.includes(id) && m.phase === 'play', 'Only the two seated players can move a mallet.');
  const { type, x, y } = action;
  requireMove(type === 'air-input' && Number.isFinite(x) && Number.isFinite(y)
    && x >= 0 && x <= width && y >= 0 && y <= height, 'Choose a target on the table.');
  advance(m, now);
  if (action.turn !== m.turn) return;
  m.seen[side] = now;
  if (m.stage === 'paused' && m.seen.every(seen => isPresent(seen, now))) resume(m, now);
  if (m.stage === 'live') m.targets[side] = targetInHalf(side, x, y);
}

function roomLeave(m, id, now) {
  if (!m.order.includes(id) || m.departed.includes(id)) return;
  m.departed.push(id);
  delete m.hands[id];
  if (m.phase === 'finished') return;
  const winner = m.order.find(seat => !m.departed.includes(seat));
  m.result = { type: 'departure', winner };
  m.stage = 'result';
  m.snapshotAt = now;
  m.serveAt = null;
  finish(m, winner ? [winner] : []);
  rotateTurn(m);
}

function view(m, id) {
  const seatedPlayer = m.order.includes(id) && !m.departed.includes(id);
  const legalActions = [];
  if (seatedPlayer && m.phase === 'play') legalActions.push('air-input');
  if (seatedPlayer && m.phase === 'finished' && !m.departed.length && !m.rematchReady.includes(id)) {
    legalActions.push('air-rematch');
  }
  return {
    ...publicTurn(m), table, stage: m.stage, scores: m.scores, winners: m.winners, result: m.result,
    lastGoal: m.lastGoal, puck: m.puck, mallets: m.mallets, snapshotAt: m.snapshotAt, serveAt: m.serveAt,
    pauseReason: m.pauseReason, connected: m.seen.map(seen => isPresent(seen, m.presenceAt)),
    rematchReady: m.rematchReady, departed: m.departed, legalActions,
  };
}

export const airHockey = { start, move, next, view, roomLeave, simultaneous: true };
