import { test } from 'node:test';
import assert from 'node:assert/strict';
import { war } from '../supabase/functions/tablewild-tabletop/war.js';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';

const deck = Array.from({ length: 52 }, (_, card) => card);
const players = ['alice', 'bob', 'observer'].map(id => ({ id }));

function table(alice, bob) {
  const room = { players };
  war.start(room);
  if (alice && bob) {
    room.match.hands = { alice: [...alice], bob: [...bob] };
    room.match.scores = { alice: alice.length, bob: bob.length };
  }
  return room.match;
}

function act(m, id, type, turn = m.turn) {
  war.move(m, id, { type, turn });
}

function ready(m) {
  act(m, 'alice', 'ready');
  act(m, 'bob', 'ready');
}

function reveal(m) {
  const turn = m.turn;
  act(m, 'bob', 'reveal', turn);
  assert.equal(m.turn, turn);
  act(m, 'alice', 'reveal', turn);
  assert.notEqual(m.turn, turn);
}

function remaining(...used) {
  return deck.filter(card => !used.includes(card));
}

function conserved(m) {
  const all = [...Object.values(m.hands).flat(), ...m.pot.map(entry => entry.card)];
  assert.deepEqual(all.sort((a, b) => a - b), deck);
  for (const id of m.order) assert.equal(m.scores[id], m.hands[id].length);
}

test('War deals 26 private cards each, rejects duplicate actions and seats only two players', () => {
  const m = table();
  assert.deepEqual(m.order, ['alice', 'bob']);
  assert.deepEqual(m.scores, { alice: 26, bob: 26 });
  conserved(m);
  const readyToken = m.turn;
  assert.throws(() => act(m, 'observer', 'ready'), /seated players/);
  assert.throws(() => act(m, 'alice', 'reveal'), /must be ready/);
  act(m, 'alice', 'ready');
  assert.equal(m.turn, readyToken);
  assert.throws(() => act(m, 'alice', 'ready'), /already ready/);
  assert.deepEqual(war.view(m, 'bob').legalActions, ['ready']);
  act(m, 'bob', 'ready', readyToken);
  assert.notEqual(m.turn, readyToken);
  assert.throws(() => act(m, 'alice', 'reveal', readyToken), /ended/);
  assert.throws(() => act(m, 'observer', 'reveal'), /seated players/);
  act(m, 'alice', 'reveal');
  assert.throws(() => act(m, 'alice', 'reveal'), /already locked/);
  assert.deepEqual(war.view(m, 'observer').legalActions, []);
  assert.deepEqual(war.view(m, 'alice').legalActions, []);
  assert.deepEqual(war.view(m, 'bob').legalActions, ['reveal']);
  conserved(m);
});

test('only resolved ranks are public after reconnecting mid-war', () => {
  const m = table([0, 12, 1], [13, 25, 14, ...remaining(0, 12, 1, 13, 25, 14)]);
  ready(m);
  act(m, 'alice', 'reveal');
  assert.equal(war.view(m, 'observer').result, null);
  assert.deepEqual(war.view(m, 'bob').counts, { alice: 3, bob: 49 });
  act(m, 'bob', 'reveal');
  act(m, 'alice', 'reveal');
  const restored = JSON.parse(JSON.stringify(m));
  for (const id of [...m.order, 'observer']) {
    const view = war.view(restored, id);
    assert.deepEqual(view.result.cards, [{ rank: '2', suit: '♣' }, { rank: '2', suit: '♦' }]);
    assert.deepEqual(view.committed, ['alice']);
    assert.deepEqual(view.legalActions, id === 'bob' ? ['reveal'] : []);
    assert.equal(view.pot, 2);
    for (const key of ['hands', 'stock', 'discard', 'scores']) assert.equal(Object.hasOwn(view, key), false);
  }
  act(restored, 'bob', 'reveal');
  assert.deepEqual(war.view(restored, 'observer').result.cards, [{ rank: '3', suit: '♣' }, { rank: '3', suit: '♦' }]);
  assert.equal(restored.result.outcome, 'exhaustion');
  assert.deepEqual(restored.winners, ['bob']);
  conserved(restored);
});

test('repeated ties add one hidden and one face-up card per seat until the pot is won', () => {
  const alice = [0, 12, 1, 11, 9];
  const bob = [13, 25, 14, 24, 2];
  const m = table(alice, [...bob, ...remaining(...alice, ...bob)]);
  ready(m);
  reveal(m);
  assert.equal(m.stage, 'war');
  assert.equal(m.pot.length, 2);
  conserved(m);
  reveal(m);
  assert.equal(m.round, 1);
  assert.equal(m.stage, 'war');
  assert.equal(m.pot.length, 6);
  conserved(m);
  reveal(m);
  assert.equal(m.stage, 'battle');
  assert.equal(m.round, 2);
  assert.equal(m.pot.length, 0);
  assert.equal(m.result.count, 10);
  assert.equal(m.result.winner, 'alice');
  assert.deepEqual([...m.hands.alice].sort((a, b) => a - b), [...alice, ...bob].sort((a, b) => a - b));
  conserved(m);
});

test('a player can reveal just one remaining card and an ace beats a lower rank', () => {
  const m = table([0, 12], [13, 2, 11, ...remaining(0, 12, 13, 2, 11)]);
  ready(m);
  reveal(m);
  reveal(m);
  assert.equal(m.result.winner, 'alice');
  assert.equal(m.result.outcome, 'win');
  assert.equal(m.result.count, 5);
  assert.equal(m.scores.alice, 5);
  assert.equal(m.phase, 'play');
  conserved(m);
});

test('higher last card collects the whole deck and ends the match', () => {
  const m = table([12, ...remaining(12, 11)], [11]);
  ready(m);
  const turn = m.turn;
  reveal(m);
  assert.equal(m.phase, 'finished');
  assert.deepEqual(m.winners, ['alice']);
  assert.deepEqual(m.scores, { alice: 52, bob: 0 });
  assert.throws(() => act(m, 'alice', 'reveal', turn), /ended/);
  assert.deepEqual(war.view(m, 'alice').legalActions, []);
  conserved(m);
});

test('simultaneous exhaustion ends in a draw and returns all cards to their contributors', () => {
  const alice = deck.filter(card => Math.floor(card / 13) % 2 === 0);
  const bob = deck.filter(card => Math.floor(card / 13) % 2 === 1);
  const m = table(alice, bob);
  ready(m);
  for (let i = 0; i < 14; i++) {
    reveal(m);
    conserved(m);
  }
  assert.equal(m.phase, 'finished');
  assert.equal(m.result.outcome, 'draw');
  assert.equal(m.result.count, 52);
  assert.deepEqual(m.winners, []);
  assert.deepEqual(m.hands, { alice, bob });
  assert.deepEqual(war.view(m, 'bob').legalActions, []);
});

test('the room keeps War seats and pending commitments across joins and reconnects', () => {
  const room = createRoom('host', { game: 'war', name: 'Host' }, 0);
  updateRoom(room, 'rival', { type: 'join', name: 'Rival' }, 0);
  updateRoom(room, 'early', { type: 'join', name: 'Early spectator' }, 0);
  updateRoom(room, 'host', { type: 'start', selection: room.selection }, 0);
  updateRoom(room, 'late', { type: 'join', name: 'Late spectator' }, 0);
  const lobby = viewRoom(room, 'host', 0);
  assert.deepEqual(lobby.players.map(p => p.waiting), [false, false, true, true]);
  const ready = { type: 'ready', turn: lobby.match.turn };
  assert.throws(() => updateRoom(room, 'early', ready, 0), /seated players/);
  updateRoom(room, 'host', ready, 0);
  updateRoom(room, 'rival', ready, 0);
  const reveal = { type: 'reveal', turn: room.match.turn };
  updateRoom(room, 'rival', reveal, 0);

  const restored = JSON.parse(JSON.stringify(room));
  updateRoom(restored, 'rival', { type: 'join' }, 100);
  const spectator = viewRoom(restored, 'late', 100).match;
  const rival = viewRoom(restored, 'rival', 100);
  assert.deepEqual(spectator.committed, [rival.me]);
  assert.equal(spectator.result, null);
  assert.deepEqual(spectator.legalActions, []);
  assert.deepEqual(rival.match.legalActions, []);
  updateRoom(restored, 'host', reveal, 100);
  const resolved = viewRoom(restored, 'late', 100).match;
  assert.equal(resolved.result.cards.length, 2);
  assert.notEqual(resolved.turn, reveal.turn);
  assert.throws(() => updateRoom(restored, 'rival', reveal, 100), /ended/);
  conserved(restored.match);
});
