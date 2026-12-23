import test from 'node:test';
import assert from 'node:assert/strict';
import { carpetball } from '../supabase/functions/tablewild-tabletop/carpetball.js';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';

const players = ['left', 'right', 'one', 'two', 'three'].map(id => ({ id }));
const context = { host: 'left', players: players.map(p => p.id) };

function room() {
  const table = { players: structuredClone(players) };
  carpetball.start(table);
  return table;
}

function action(m, id, type, data = {}, actorContext = context) {
  return carpetball.move(m, id, { type: 'carpet-' + type, turn: m.turn, ...data }, 1000, actorContext);
}

function ready(m) {
  action(m, m.order[0], 'ready');
  action(m, m.order[1], 'ready');
}

function shoot(m, id, y = 115, angle = 0, strength = 1) {
  action(m, id, 'throw', { y, angle, strength });
  assert.equal(m.stage, 'settling');
  carpetball.next(m, players, m.advanceAt);
}

function twoTargets(m) {
  m.balls = [
    { id: '0-1', owner: m.order[0], x: 65, y: 40 },
    { id: '1-1', owner: m.order[1], x: 935, y: 115 },
  ];
  m.scores = Object.fromEntries(m.order.map(id => [id, 1]));
}

function tieRound(m) {
  ready(m);
  twoTargets(m);
  const first = m.actor;
  const second = m.order.find(id => id !== first);
  shoot(m, first, first === m.order[0] ? 115 : 40);
  assert.equal(m.stage, 'reply');
  assert.equal(m.actor, second);
  assert.equal(m.throws[first], 1);
  assert.equal(m.throws[second], 0);
  shoot(m, second, second === m.order[0] ? 115 : 40);
}

test('both players start with seven editable balls in their own fifth', () => {
  const { match: m } = room();
  const { width, height, radius, setupDepth } = carpetball.view(m, 'one').table;
  assert.equal(setupDepth, width / 5);
  assert.deepEqual(m.order, ['left', 'right']);
  assert.deepEqual(m.scores, { left: 7, right: 7 });
  for (const ball of m.balls) {
    const depth = ball.owner === 'left' ? ball.x : width - ball.x;
    assert.ok(depth >= radius && depth <= setupDepth - radius);
    assert.ok(ball.y >= radius && ball.y <= height - radius);
    assert.ok(m.balls.every(other => ball === other || Math.hypot(ball.x - other.x, ball.y - other.y) >= radius * 2));
  }
  assert.throws(() => action(m, 'left', 'place', { ball: '1-1', x: 40, y: 50 }), /your balls/);
  assert.throws(() => action(m, 'one', 'ready'), /seated/);
  assert.throws(() => action(m, 'left', 'place', { ball: '0-1', x: 230, y: 50 }), /setup zone/);
  assert.throws(() => action(m, 'left', 'place', { ball: '0-1', x: m.balls[1].x, y: m.balls[1].y }), /between the balls/);
  const turn = m.turn;
  action(m, 'left', 'ready');
  action(m, 'left', 'place', { ball: '0-1', x: 35, y: 85 });
  assert.deepEqual(m.ready, []);
  assert.equal(m.turn, turn);
  action(m, 'right', 'ready');
  action(m, 'right', 'unready');
  assert.deepEqual(m.ready, []);
  ready(m);
  assert.notEqual(m.turn, turn);
  assert.throws(() => action(m, 'left', 'place', { ball: '0-1', x: 36, y: 85 }), /Only the cue/);
  assert.throws(() => action(m, 'right', 'throw', { y: 100, angle: 0, strength: 1 }), /your turn/);
});

test('settles a throw and preserves replay on reconnect before the final reply', () => {
  const { match: m } = room();
  ready(m);
  twoTargets(m);
  action(m, 'left', 'throw', { y: 115, angle: 0, strength: 1 });
  assert.throws(() => action(m, 'right', 'throw', { y: 40, angle: 0, strength: 1 }), /settles/);
  const restored = JSON.parse(JSON.stringify(m));
  assert.deepEqual(carpetball.view(restored, 'right'), carpetball.view(m, 'right'));
  assert.equal(carpetball.view(restored, 'one').replay.thrower, 'left');
  carpetball.next(restored, players, m.advanceAt - 1);
  assert.equal(restored.stage, 'settling');
  carpetball.next(restored, players, m.advanceAt);
  assert.deepEqual(restored.lastThrow.exits, [{ id: '1-1', type: 'trough', side: 'right' }]);
  assert.equal(restored.stage, 'reply');
  assert.equal(restored.actor, 'right');
  shoot(restored, 'right', 195);
  assert.deepEqual(restored.winners, ['left']);
  assert.deepEqual(restored.throws, { left: 1, right: 1 });
});

test('knocks a colored ball out of a corner gap and waits for both sides to throw', () => {
  const { match: m } = room();
  ready(m);
  twoTargets(m);
  Object.assign(m.balls[0], { x: 30, y: 30 });
  shoot(m, 'left', 115, -61);
  assert.ok(m.lastThrow.exits.some(exit => exit.id === '0-1' && exit.type === 'off-table' && exit.side === 'top'));
  assert.equal(m.scores.left, 0);
  assert.equal(m.actor, 'right');
  assert.equal(m.stage, 'reply');
});

test('ties follow seven, three, five, then repeat seven', () => {
  const { match: m } = room();
  for (const amount of [7, 3, 5, 7, 7, 7]) {
    assert.equal(m.amount, amount);
    tieRound(m);
    assert.equal(m.result.amount, amount);
  }
  assert.equal(m.stage, 'setup');
  assert.equal(m.phase, 'play');
  assert.equal(m.amount, 7);
  assert.deepEqual(m.winners, []);
});

test('a Carpetball handshake requires the opponent to accept the current offer', () => {
  const { match: m } = room();
  const draw = (id, type, offer) => carpetball.move(m, id, { type, offer, turn: m.turn }, 1000, context);
  draw('left', 'draw-offer');
  const offer = m.drawOffer.id;
  assert.throws(() => draw('left', 'draw-accept', offer), /offer/);
  assert.throws(() => draw('one', 'draw-accept', offer), /seated/);
  draw('right', 'draw-decline', offer);
  assert.equal(m.stage, 'setup');
  draw('right', 'draw-offer');
  assert.throws(() => draw('left', 'draw-accept', offer), /offer/);
  draw('left', 'draw-accept', m.drawOffer.id);
  assert.deepEqual(m.winners, []);
  assert.equal(m.result.type, 'draw');
  assert.equal(m.phase, 'finished');
  action(m, 'left', 'next-match');
  assert.equal(m.balls.length, 14);
  assert.equal(m.drawOffer, undefined);
});

test('post-setup edits cannot move or remove a ball and forfeits must name one of your own', () => {
  const { match: m } = room();
  ready(m);
  assert.throws(() => action(m, 'left', 'place', { ball: '0-1', x: 40, y: 40 }), /Only the cue/);
  assert.throws(() => action(m, 'left', 'forfeit', { ball: '1-1' }), /surviving/);
  assert.equal(m.balls.length, 14);
  assert.throws(() => action(m, 'right', 'forfeit', { ball: '1-1' }), /your turn/);
  action(m, 'left', 'forfeit', { ball: '0-1' });
  assert.equal(m.scores.left, 6);
  assert.equal(m.scores.right, 7);
  assert.equal(m.actor, 'left');
  assert.equal(m.throws.left, 0);
});

test('FIFO lines retain the winning side, prune departures and advance once per match', () => {
  const { match: m } = room();
  action(m, 'one', 'line', { side: 1 });
  action(m, 'two', 'line', { side: 1 });
  action(m, 'three', 'line', { side: 0 });
  assert.throws(() => action(m, 'one', 'line', { side: 0 }), /current line/);
  carpetball.roomLeave(m, 'one', 0, { players: context.players.filter(id => id !== 'one') });
  assert.deepEqual(m.queues, [['three'], ['two']]);
  ready(m);
  twoTargets(m);
  shoot(m, 'left');
  shoot(m, 'right', 195);
  const finishedToken = m.turn;
  action(m, 'left', 'next-match');
  assert.deepEqual(m.order, ['left', 'two']);
  assert.deepEqual(m.queues, [['three'], []]);
  assert.equal(m.matchNumber, 2);
  assert.equal(m.starter, 'two');
  assert.throws(() => action(m, 'left', 'next-match', { turn: finishedToken }), /stage has ended/);
  assert.throws(() => action(m, 'left', 'next-match'), /after this one ends/);
  const connected = context.players.filter(id => id !== 'two');
  carpetball.roomLeave(m, 'two', 0, { players: connected });
  assert.deepEqual(m.winners, ['left']);
  assert.throws(() => action(m, 'left', 'next-match', {}, { ...context, players: connected }), /Both sides/);
});

test('room dispatcher keeps a returning seat and rotates one queued spectator after settlement', () => {
  let time = 100;
  let state = createRoom('one', { game: 'carpetball', name: 'Left' }, time);
  function update(identity, type, fields) {
    return updateRoom(state, identity, { type, selection: state.selection, turn: state.match?.turn, ...fields }, time++);
  }
  update('two', 'join', { name: 'Right' });
  update('three', 'join', { name: 'Challenger' });
  update('one', 'start');
  const [left, right, queued] = state.players.map(player => player.id);
  const setupTurn = state.match.turn;
  update('one', 'carpet-ready');
  update('three', 'carpet-line', { side: 1 });
  update('two', 'carpet-ready', { turn: setupTurn });
  twoTargets(state.match);
  update('one', 'carpet-throw', { y: 115, angle: 0, strength: 1 });
  state = JSON.parse(JSON.stringify(state));
  assert.equal(viewRoom(state, 'two', time).me, right);
  assert.equal(viewRoom(state, 'three', time).match.replay.thrower, left);
  time = state.match.advanceAt;
  update('two', 'sync');
  assert.equal(viewRoom(state, 'two', time).match.actor, right);
  update('two', 'carpet-throw', { y: 195, angle: 0, strength: 1 });
  time = state.match.advanceAt;
  update('three', 'sync');
  const resultTurn = state.match.turn;
  update('one', 'carpet-next-match');
  assert.deepEqual(state.match.order, [left, queued]);
  assert.throws(() => update('one', 'carpet-next-match', { turn: resultTurn }), /round has ended/);
  assert.equal(viewRoom(state, 'two', time).players.find(player => player.id === right).waiting, true);
});
