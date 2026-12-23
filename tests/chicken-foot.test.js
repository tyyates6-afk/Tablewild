import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';

const game = 'chicken-foot';
const ids = Array.from({ length: 91 }, (_, i) => i);
const tile = (a, b) => 13 * a - a * (a - 1) / 2 + b - a;

function orderStock(fixed) {
  const draws = new Array(91);
  for (const [position, domino] of fixed) draws[position] = domino;
  const other = ids.filter(id => !draws.includes(id));
  for (let i = 0; i < draws.length; i++) draws[i] ??= other.shift();
  const stock = draws.reverse();
  const current = [...ids];
  const random = new Uint32Array(stock.length);
  for (let i = stock.length - 1; i > 0; i--) {
    const j = current.indexOf(stock[i]);
    random[i] = Math.ceil(j * 2 ** 32 / (i + 1));
    [current[i], current[j]] = [current[j], current[i]];
  }
  return random;
}

function scriptDeal(t, ...deals) {
  const stock = deals.map(orderStock);
  t.mock.method(crypto, 'getRandomValues', values => {
    assert.ok(stock.length, 'Unexpected additional shuffle');
    values.set(stock.shift());
    return values;
  });
}

function table(players, spectator = false) {
  const room = createRoom('p0', { game, name: 'Player 0' }, 0);
  for (let i = 1; i < players; i++) {
    updateRoom(room, 'p' + i, { type: 'join', name: 'Player ' + i }, 0);
  }
  updateRoom(room, 'p0', { type: 'start', selection: room.selection }, 0);
  if (spectator) updateRoom(room, 'spectator', { type: 'join', name: 'Spectator' }, 0);
  return room;
}

function seat(room, id = room.match.actor) {
  return room.players.find(player => player.id === id).identity;
}

function action(room, type, payload = {}) {
  return { turn: room.match.turn, type, ...payload };
}

function play(room, type, payload) {
  updateRoom(room, seat(room), action(room, type, payload), 100);
}

function project(room, id = room.match.actor) {
  return viewRoom(room, seat(room, id), 100).match;
}

function conserved(m) {
  assert.deepEqual([...m.stock, ...Object.values(m.hands).flat(), ...m.board.map(r => r.tile)]
    .sort((a, b) => a - b), ids);
}

test('Chicken Foot completes the full draw cycle when the required double turns up', t => {
  const opener = tile(12, 12);
  scriptDeal(t, [[90, opener]], [[29, opener]]);
  const room = table(4);
  const m = room.match;
  assert.equal(m.openingCycles, 1);
  assert.equal(m.last.id, m.order[1]);
  assert.equal(m.actor, m.order[2]);
  assert.deepEqual(m.order.map(id => m.hands[id].length), [8, 7, 8, 8]);
  assert.equal(m.stock.length, 59);
  assert.deepEqual(m.board, [{ tile: opener, a: 12, b: 12, end: null }]);
  assert.equal(m.forced.remaining, 4);
  conserved(m);
});

test('Chicken Foot enforces four starting matches and three matching toes', t => {
  const root = tile(12, 12);
  const middle = tile(7, 7);
  scriptDeal(t, [[0, root]]);
  const room = table(2);
  const m = room.match;
  const [a, b] = m.order;
  m.hands[a] = [tile(8, 12), tile(10, 12), tile(1, 7), tile(3, 7), tile(1, 8)];
  m.hands[b] = [tile(7, 12), tile(9, 12), middle, tile(2, 7), tile(8, 11)];
  play(room, 'play', { tile: tile(7, 12), end: `${root}:0` });
  play(room, 'play', { tile: tile(8, 12), end: `${root}:1` });
  assert.throws(() => play(room, 'play', { tile: middle, end: `${tile(7, 12)}:0` }), /matching open end/);
  play(room, 'play', { tile: tile(9, 12), end: `${root}:2` });
  play(room, 'play', { tile: tile(10, 12), end: `${root}:3` });
  assert.equal(m.forced, null);
  play(room, 'play', { tile: middle, end: `${tile(7, 12)}:0` });
  assert.equal(m.forced.remaining, 3);
  assert.deepEqual(project(room).legal[tile(1, 7)], [`${middle}:0`, `${middle}:1`, `${middle}:2`]);
  assert.throws(() => play(room, 'play', { tile: tile(1, 8), end: `${tile(8, 12)}:0` }), /matching open end/);
  play(room, 'play', { tile: tile(1, 7), end: `${middle}:0` });
  assert.throws(() => play(room, 'play', { tile: tile(2, 7), end: `${middle}:0` }), /matching open end/);
  play(room, 'play', { tile: tile(2, 7), end: `${middle}:1` });
  play(room, 'play', { tile: tile(3, 7), end: `${middle}:2` });
  assert.equal(m.forced, null);
  play(room, 'play', { tile: tile(8, 11), end: `${tile(8, 12)}:0` });
  assert.equal(m.phase, 'result');
  assert.equal(m.ledger[0].winner, b);
  assert.deepEqual(m.ledger[0].points, { [a]: 9, [b]: 0 });
});

test('Chicken Foot draws one when stuck and scores a blocked round with double blank as 50', t => {
  const root = tile(12, 12);
  scriptDeal(t, [[0, root]]);
  const room = table(2);
  const m = room.match;
  const [a, b] = m.order;
  m.hands[a] = [tile(0, 0), tile(3, 4)];
  m.hands[b] = [tile(2, 3)];
  m.stock = [tile(6, 12)];
  assert.throws(() => play(room, 'pass'), /Draw from/);
  play(room, 'draw');
  assert.equal(m.actor, b);
  assert.equal(project(room).drawn, tile(6, 12));
  assert.equal(project(room, a).drawn, null);
  assert.throws(() => play(room, 'draw'), /Play a matching domino/);
  play(room, 'play', { tile: tile(6, 12), end: `${root}:0` });
  assert.ok(project(room).canPass);
  play(room, 'pass');
  assert.equal(m.phase, 'play');
  play(room, 'pass');
  assert.equal(m.phase, 'result');
  assert.deepEqual(m.ledger[0], { opener: 12, reason: 'blocked', winner: null, points: { [a]: 57, [b]: 5 } });
});

test('Chicken Foot hides all other racks and the stock, restores on reconnect and rejects replays', t => {
  const root = tile(12, 12);
  scriptDeal(t, [[0, root], [1, tile(5, 12)]]);
  const room = table(2, true);
  const m = room.match;
  const [a, b] = m.order;
  const actor = project(room);
  const bystander = viewRoom(room, 'spectator', 100).match;
  assert.deepEqual(bystander.hand, []);
  assert.deepEqual(bystander.legal, {});
  assert.deepEqual(project(room, a).legal, {});
  for (const view of [actor, bystander, project(room, a)]) {
    assert.ok(!Object.hasOwn(view, 'stock') && !Object.hasOwn(view, 'hands'));
    assert.equal(view.yard, m.stock.length);
  }
  const turn = action(room, 'play', { tile: tile(5, 12), end: `${root}:0` });
  assert.throws(() => updateRoom(room, 'spectator', turn, 100), /Wait for your turn/);
  assert.throws(() => play(room, 'play', { tile: '5', end: `${root}:0` }), /matching open end/);
  updateRoom(room, seat(room, b), { type: 'join' }, 100);
  assert.deepEqual(project(room, b), actor);
  updateRoom(room, seat(room, b), turn, 100);
  assert.throws(() => updateRoom(room, seat(room, b), turn, 100), /round has ended/);
  conserved(m);
});

test('Chicken Foot progresses through thirteen rounds and preserves every domino', () => {
  const room = table(8);
  const m = room.match;
  for (let round = 1; round <= 13; round++) {
    assert.equal(m.round, round);
    assert.equal(m.opener, 13 - round);
    let steps = 0;
    while (m.phase === 'play') {
      assert.ok(steps++ < 200, 'Round should settle');
      const current = project(room);
      const [choice] = Object.entries(current.legal);
      if (choice) play(room, 'play', { tile: +choice[0], end: choice[1][0] });
      else play(room, current.canDraw ? 'draw' : 'pass');
      conserved(m);
    }
    assert.equal(m.ledger.length, round);
    if (round < 13) updateRoom(room, 'p0', { type: 'sync' }, m.advanceAt);
  }
  assert.equal(m.phase, 'finished');
  assert.equal(m.advanceAt, null);
  assert.deepEqual(m.winners, m.order.filter(id => m.scores[id] === Math.min(...Object.values(m.scores))));
  for (const id of m.order) assert.equal(m.scores[id], m.ledger.reduce((sum, row) => sum + row.points[id], 0));
});
