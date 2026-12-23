import test from 'node:test';
import assert from 'node:assert/strict';
import { airHockey } from '../supabase/functions/tablewild-tabletop/air-hockey.js';
import { createRoom, updateRoom } from '../supabase/functions/tablewild-tabletop/room.js';
import { handler } from '../supabase/functions/tablewild-tabletop/service.js';

const players = ['left', 'right', 'watcher'].map(id => ({ id }));
const context = { host: 'left', players: players.map(player => player.id) };

function match() {
  const room = { players };
  airHockey.start(room, 1, null, 1000);
  return room.match;
}

function input(m, id, now, { x, y } = m.mallets[m.order.indexOf(id)] ?? { x: 100, y: 100 }) {
  airHockey.move(m, id, { type: 'air-input', turn: m.turn, x, y }, now, context);
}

function advanceServe(m) {
  while (m.stage === 'serve') airHockey.next(m, players, m.advanceAt);
}

function openPlay(m = match()) {
  input(m, 'left', 1015);
  input(m, 'right', 1025);
  advanceServe(m);
  assert.equal(m.stage, 'live');
  return m;
}

function sendPuck(m, side, y, vy = 0, distance = 22) {
  const { width, puckSpeed } = airHockey.view(m, 'watcher').table;
  m.puck = { x: side === 1 ? width - distance : distance, y, vx: side === 1 ? puckSpeed : -puckSpeed, vy };
  airHockey.next(m, players, m.advanceAt);
}

test('both seated heartbeats open play and observers receive a public snapshot', () => {
  const m = match();
  const view = airHockey.view(m, 'watcher');
  assert.deepEqual(view.order, ['left', 'right']);
  assert.deepEqual(view.connected, [false, false]);
  assert.deepEqual(view.legalActions, []);
  assert.equal(view.stage, 'paused');
  assert.equal(view.advanceAt, null);
  assert.equal(Object.hasOwn(view, 'targets'), false);
  assert.throws(() => input(m, 'watcher', 1002), /seated/);
  input(m, 'left', 1005);
  assert.equal(m.stage, 'paused');
  assert.deepEqual(airHockey.view(m, 'left').connected, [true, false]);
  const turn = m.turn;
  input(m, 'right', 1010);
  assert.equal(m.stage, 'serve');
  assert.deepEqual(airHockey.view(m, 'right').connected, [true, true]);
  advanceServe(m);
  assert.equal(m.stage, 'live');
  assert.equal(m.turn, turn);
});

test('racing player inputs share a turn and only steer the sender at a bounded speed within their own half', () => {
  const m = openPlay();
  const { width, height, malletRadius, malletSpeed } = airHockey.view(m, 'left').table;
  const initial = m.mallets.map(({ x, y }) => ({ x, y }));
  const turn = m.turn;
  const at = m.physicsAt;
  input(m, 'left', at, { x: width, y: 0 });
  input(m, 'right', at, { x: 0, y: height });
  assert.deepEqual(m.mallets.map(({ x, y }) => ({ x, y })), initial);
  const next = m.advanceAt;
  airHockey.next(m, players, next);
  assert.equal(m.turn, turn);
  assert.ok(m.mallets[0].x > initial[0].x && m.mallets[0].y < initial[0].y);
  assert.ok(m.mallets[1].x < initial[1].x && m.mallets[1].y > initial[1].y);
  m.mallets.forEach((mallet, side) => {
    assert.ok(Math.hypot(mallet.x - initial[side].x, mallet.y - initial[side].y) <= malletSpeed * (next - at) / 1000 + 1e-6);
    assert.ok(Math.hypot(mallet.vx, mallet.vy) <= malletSpeed + 1e-6);
  });
  for (let i = 0; i < 12; i++) airHockey.next(m, players, m.advanceAt);
  assert.ok(Math.abs(m.mallets[0].x - (width / 2 - malletRadius)) < 1e-6);
  assert.ok(Math.abs(m.mallets[0].y - malletRadius) < 1e-6);
  assert.ok(Math.abs(m.mallets[1].x - (width / 2 + malletRadius)) < 1e-6);
  assert.ok(Math.abs(m.mallets[1].y - (height - malletRadius)) < 1e-6);
  for (const x of [NaN, Infinity, -1, width + 1, '100']) {
    assert.throws(() => input(m, 'left', m.physicsAt, { x, y: 100 }), /target/);
  }
});

test('a fast puck collides with a moving mallet and the impulse cannot exceed the puck speed cap', () => {
  const m = openPlay();
  const { puckRadius, malletRadius, puckSpeed } = airHockey.view(m, 'left').table;
  const left = m.mallets[0];
  m.puck = { x: left.x + puckRadius + malletRadius + 6, y: left.y, vx: -puckSpeed, vy: 0 };
  input(m, 'left', m.physicsAt, { x: left.x + 180, y: left.y });
  airHockey.next(m, players, m.advanceAt);
  assert.ok(m.puck.x > m.mallets[0].x + puckRadius + malletRadius);
  assert.ok(m.puck.vx > 0);
  assert.ok(Math.hypot(m.puck.vx, m.puck.vy) <= puckSpeed + 1e-6);
  assert.deepEqual(m.scores, { left: 0, right: 0 });
});

test('rails and the far goal lip bounce shots outside the clear mouth; either open goal scores for the opposing seat', () => {
  const m = openPlay();
  const { width, height, goalWidth, puckRadius } = airHockey.view(m, 'left').table;
  sendPuck(m, 1, 40);
  assert.equal(m.puck.vx < 0, true);
  sendPuck(m, 0, 55);
  assert.equal(m.puck.vx > 0, true);
  sendPuck(m, 1, (height + goalWidth) / 2 - puckRadius - 1, 1000, puckRadius);
  assert.equal(m.puck.vx < 0, true);
  assert.deepEqual(m.scores, { left: 0, right: 0 });

  const lastTurn = m.turn;
  sendPuck(m, 1, height / 2);
  assert.notEqual(m.turn, lastTurn);
  assert.deepEqual(m.scores, { left: 1, right: 0 });
  assert.deepEqual(m.lastGoal, { player: 'left', goal: 'right' });
  assert.equal(m.stage, 'serve');
  assert.ok(m.puck.x > width / 2);
  assert.throws(() => airHockey.move(m, 'right', { type: 'air-input', turn: lastTurn, x: 800, y: 225 }, m.physicsAt), /point has ended/);
  advanceServe(m);
  sendPuck(m, 0, height / 2);
  assert.deepEqual(m.scores, { left: 1, right: 1 });
  assert.deepEqual(m.lastGoal, { player: 'right', goal: 'left' });
});

test('catch-up is capped, a long inactive gap freezes play, and JSON restoration resumes the same point', () => {
  const m = openPlay();
  const { width, height, puckSpeed } = airHockey.view(m, 'left').table;
  m.puck = { x: width / 2, y: 40, vx: 800, vy: 0 };
  const at = m.physicsAt;
  airHockey.next(m, players, at + 700);
  assert.ok(m.puck.x - width / 2 <= 800 * 0.15 + 1e-6);
  m.puck = { x: width - 30, y: height / 2, vx: puckSpeed, vy: 0 };
  const savedPuck = { ...m.puck };
  airHockey.next(m, players, at + 4000);
  assert.equal(m.stage, 'paused');
  assert.deepEqual(m.puck, savedPuck);
  assert.deepEqual(m.scores, { left: 0, right: 0 });
  assert.equal(m.advanceAt, null);
  const restored = JSON.parse(JSON.stringify(m));
  assert.deepEqual(airHockey.view(restored, 'right'), airHockey.view(m, 'right'));
  input(restored, 'left', at + 4010);
  assert.deepEqual(airHockey.view(restored, 'watcher').connected, [true, false]);
  input(restored, 'right', at + 4100);
  assert.equal(restored.stage, 'live');
  assert.equal(restored.turn, m.turn);
  assert.deepEqual(restored.puck, savedPuck);
  airHockey.next(restored, players, restored.advanceAt);
  assert.deepEqual(restored.scores, { left: 1, right: 0 });
});

test('polls keep the table responsive but one missing player heartbeat pauses the puck', () => {
  const m = openPlay();
  const before = m.turn;
  const first = m.advanceAt;
  for (let at = first; at < first + 2000; at += 50) {
    input(m, 'left', at);
    airHockey.next(m, players, at);
  }
  assert.equal(m.stage, 'paused');
  assert.deepEqual(airHockey.view(m, 'watcher').connected, [true, false]);
  assert.equal(m.turn, before);
  assert.deepEqual(m.scores, { left: 0, right: 0 });
});

test('the seventh goal finishes the match and both seats must approve a clean rematch', () => {
  const m = openPlay();
  const { height, winningScore } = airHockey.view(m, 'left').table;
  for (let goal = 1; goal <= winningScore; goal++) {
    sendPuck(m, 1, height / 2);
    assert.equal(m.scores.left, goal);
    if (goal === winningScore) break;
    input(m, 'left', m.physicsAt + 10);
    input(m, 'right', m.physicsAt + 10);
    advanceServe(m);
  }
  assert.equal(m.phase, 'finished');
  assert.equal(m.advanceAt, null);
  assert.deepEqual(m.winners, ['left']);
  assert.deepEqual(m.result, { type: 'win', winner: 'left' });
  const action = { type: 'air-rematch', turn: m.turn };
  const now = m.physicsAt + 100;
  assert.throws(() => airHockey.move(m, 'watcher', action, now, context), /seated/);
  airHockey.move(m, 'right', action, now, context);
  airHockey.move(m, 'right', action, now, context);
  assert.deepEqual(m.rematchReady, ['right']);
  assert.equal(m.phase, 'finished');
  airHockey.move(m, 'left', action, now, context);
  assert.deepEqual(m.scores, { left: 0, right: 0 });
  assert.deepEqual(m.rematchReady, []);
  assert.equal(m.round, 1);
  assert.equal(m.stage, 'paused');
  assert.notEqual(m.turn, action.turn);
});

test('an explicit departure ends the match and the host can seat a replacement', () => {
  const m = openPlay();
  airHockey.roomLeave(m, 'right', m.physicsAt);
  assert.deepEqual(m.result, { type: 'departure', winner: 'left' });
  assert.deepEqual(airHockey.view(m, 'right').legalActions, []);
  const action = { type: 'air-rematch', turn: m.turn };
  const afterDeparture = { host: 'left', players: ['left', 'watcher'] };
  assert.throws(() => airHockey.move(m, 'watcher', action, m.physicsAt, afterDeparture), /host/);
  airHockey.move(m, 'left', action, m.physicsAt, afterDeparture);
  assert.deepEqual(m.order, ['left', 'watcher']);
  assert.deepEqual(m.scores, { left: 0, watcher: 0 });
  assert.deepEqual(m.departed, []);
});

test('the room handler retries overlapping inputs and advances play for a spectator sync', async t => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const state = createRoom('account:left', { game: 'air-hockey', name: 'Left' }, now);
  updateRoom(state, 'account:right', { type: 'join', name: 'Right' }, now);
  updateRoom(state, 'account:watcher', { type: 'join', name: 'Watcher' }, now);
  updateRoom(state, 'account:left', { type: 'start', selection: state.selection }, now);
  let row = { state, revision: 0 };
  let reads = 0;
  let conflicts = 0;
  let race = null;
  const api = handler({
    async read() {
      const snapshot = structuredClone(row);
      const pending = race;
      if (pending) {
        reads++;
        if (reads === 2) {
          race = null;
          pending.release();
        }
        await pending.ready;
      }
      return snapshot;
    },
    async commit(code, revision, updated) {
      if (revision !== row.revision) {
        conflicts++;
        return false;
      }
      row = { state: updated, revision: revision + 1 };
      return true;
    },
  }, async authorization => ({ id: authorization.slice(7) }));
  const turn = row.state.match.turn;
  const request = (seat, action) => api(new Request('https://tablewild.test/', {
    method: 'POST', headers: { authorization: `Bearer ${seat}` },
    body: JSON.stringify({ code: 'AIRHOCKEY2', turn, ...action }),
  }));
  const steer = (seat, x, y) => request(seat, { type: 'air-input', x, y });
  async function raceInputs() {
    const { promise, resolve } = Promise.withResolvers();
    race = { ready: promise, release: resolve };
    reads = 0;
    const responses = await Promise.all([steer('left', 190, 80), steer('right', 780, 395)]);
    assert.deepEqual(responses.map(response => response.status), [200, 200]);
  }

  now += 10;
  await raceInputs();
  assert.equal(row.state.match.stage, 'serve');
  assert.equal(conflicts, 1);
  for (let tick = 0; tick < 25 && row.state.match.stage === 'serve'; tick++) {
    now = row.state.match.advanceAt;
    const response = await request('watcher', { type: 'sync' });
    assert.equal(response.status, 200);
    const { match: m } = await response.json();
    assert.deepEqual(m.legalActions, []);
  }
  assert.equal(row.state.match.stage, 'live');
  await raceInputs();
  assert.equal(conflicts, 2);
  assert.deepEqual(row.state.match.targets, [{ x: 190, y: 80 }, { x: 780, y: 395 }]);
  now = row.state.match.advanceAt;
  const response = await request('watcher', { type: 'sync' });
  const { match: moved } = await response.json();
  assert.equal(moved.turn, turn);
  assert.ok(moved.mallets[0].y < 240);
  assert.ok(moved.mallets[1].y > 240);
  assert.equal(Object.hasOwn(moved, 'targets'), false);
  assert.equal((await steer('watcher', 190, 80)).status, 400);
});
