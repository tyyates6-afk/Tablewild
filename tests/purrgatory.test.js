import { test } from 'node:test';
import assert from 'node:assert/strict';
import { purrgatory } from '../supabase/functions/tablewild-tabletop/purrgatory.js';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';

function table(n = 3) {
  const room = { players: Array.from({ length: n }, (_, i) => ({ id: 'cat' + i })) };
  purrgatory.start(room);
  return room.match;
}

const move = (m, id, type, args = {}, now = 100) => purrgatory.move(m, id, { type, ...args }, now);
const view = (m, id) => purrgatory.view(m, id);

function ghostByDraw(m, id, rift) {
  m.cards.stock.push(rift);
  move(m, id, 'draw');
  const deadline = m.advanceAt;
  purrgatory.next(m, [], deadline);
  assert.ok(view(m, id).ghosts.includes(id));
}

test('deals private hands with unique IDs, reserves Rifts, and seats only the first five', () => {
  for (let count = 2; count <= 6; count++) {
    const m = table(count);
    assert.equal(m.order.length, Math.min(count, 5));
    const dealt = Object.values(m.hands).flat();
    assert.ok(!dealt.some(card => card.startsWith('rift-')));
    assert.equal(m.cards.stock.filter(card => card.startsWith('rift-')).length, m.order.length - 1);
    assert.equal(new Set([...dealt, ...m.cards.stock]).size, dealt.length + m.cards.stock.length);
    for (const id of m.order) {
      assert.equal(m.hands[id].length, 5);
      assert.equal(m.hands[id].filter(card => card.startsWith('ward-')).length, 1);
    }
    const spectator = view(m, 'cat5');
    assert.deepEqual(spectator.hand, []);
    assert.ok(!('cards' in spectator) && !('hands' in spectator) && !('bound' in spectator));
    assert.deepEqual(Object.values(spectator.counts), m.order.map(() => 5));
  }
  assert.throws(() => table(1), /at least two/i);
});

test('a duel uses the private Ward insertion and ends as soon as the next cat falls', () => {
  const m = table(2);
  m.cards.stock = ['step-test', 'rift-0'];
  const startToken = m.turn;
  assert.throws(() => move(m, 'cat1', 'draw'), /your turn/i);
  move(m, 'cat0', 'draw');
  assert.equal(m.phase, 'rift');
  assert.notEqual(m.turn, startToken);
  assert.equal(view(m, 'cat1').reaction, null);
  const riftToken = m.turn;
  assert.throws(() => move(m, 'cat1', 'rescue-rift', { card: 'ward-1' }), /cannot respond/i);
  move(m, 'cat0', 'rescue-rift', { card: 'ward-0' });
  assert.notEqual(m.turn, riftToken);
  assert.equal(view(m, 'cat0').burial.slots, 2);
  assert.equal(view(m, 'cat1').burial, null);
  assert.throws(() => move(m, 'cat1', 'bury-rift', { depth: 0 }), /valid slot/i);
  assert.throws(() => move(m, 'cat0', 'bury-rift', { depth: 2 }), /valid slot/i);
  const token = m.turn;
  move(m, 'cat0', 'bury-rift', { depth: 0 });
  assert.notEqual(m.turn, token);
  const opponent = JSON.stringify(view(m, 'cat1'));
  assert.ok(!opponent.includes('rift-0') && !opponent.includes('depth'));
  assert.equal(m.actor, 'cat1');
  move(m, 'cat1', 'draw');
  move(m, 'cat1', 'pass-rift');
  assert.deepEqual(view(m, 'cat1').winners, ['cat0']);
  assert.deepEqual(view(m, 'cat1').ghosts, ['cat1']);
  assert.equal(view(m, 'cat1').hand.length, 5);
  assert.equal(m.phase, 'finished');
});

test('a living cat returns a chosen ghost with the same hand and continues after privately burying its Rift', () => {
  const m = table(4);
  m.cards.stock = ['gale-test', 'step-test'];
  ghostByDraw(m, 'cat0', 'rift-0');
  const original = [...m.hands.cat0];
  ghostByDraw(m, 'cat1', 'rift-1');
  m.hands.cat2.push('wake-test');
  assert.deepEqual(view(m, 'cat2').hand.find(card => card.card === 'wake-test').targets, ['cat0', 'cat1']);
  assert.throws(() => move(m, 'cat1', 'draw'), /your turn/i);
  assert.throws(() => move(m, 'cat2', 'play-card', { card: 'wake-test', target: 'cat3' }), /eligible target/i);
  move(m, 'cat2', 'play-card', { card: 'wake-test', target: 'cat0' });
  assert.equal(m.phase, 'bury');
  assert.deepEqual(view(m, 'cat0').alive, ['cat0', 'cat2', 'cat3']);
  assert.deepEqual(view(m, 'cat0').ghosts, ['cat1']);
  assert.deepEqual(m.hands.cat0, original);
  assert.equal(m.bound.cat1, 'rift-1');
  assert.equal(view(m, 'cat0').burial, null);
  move(m, 'cat2', 'bury-rift', { depth: 2 });
  assert.deepEqual(m.cards.stock, ['rift-0', 'gale-test', 'step-test']);
  assert.equal(m.actor, 'cat2');
  move(m, 'cat2', 'draw');
  assert.equal(m.actor, 'cat3');
});

test('simultaneous rescues use Ward priority and then clockwise ghost priority, independent of arrival order', () => {
  const m = table(5);
  m.cards.stock = ['step-test'];
  ghostByDraw(m, 'cat0', 'rift-0');
  ghostByDraw(m, 'cat1', 'rift-1');
  m.hands.cat0.push('toll-early');
  m.hands.cat1.push('toll-late');
  m.cards.stock.push('rift-2');
  move(m, 'cat2', 'draw');
  const token = m.turn;
  move(m, 'cat1', 'rescue-rift', { card: 'toll-late' });
  assert.equal(m.turn, token);
  assert.deepEqual(view(m, 'cat1').reaction, { canRespond: false, responded: true });
  assert.deepEqual(view(m, 'cat0').reaction, { canRespond: true, responded: false });
  assert.throws(() => move(m, 'cat1', 'pass-rift'), /cannot respond/i);
  move(m, 'cat0', 'rescue-rift', { card: 'toll-early' });
  move(m, 'cat2', 'rescue-rift', { card: 'ward-2' });
  assert.equal(m.bury.id, 'cat2');
  assert.ok(m.hands.cat0.includes('toll-early') && m.hands.cat1.includes('toll-late'));
  move(m, 'cat2', 'bury-rift', { depth: 0 });
  move(m, 'cat3', 'draw');
  move(m, 'cat1', 'rescue-rift', { card: 'toll-late' });
  move(m, 'cat0', 'rescue-rift', { card: 'toll-early' });
  move(m, 'cat3', 'pass-rift');
  assert.equal(m.bury.id, 'cat0');
  assert.ok(!m.hands.cat0.includes('toll-early') && m.hands.cat1.includes('toll-late'));
  purrgatory.next(m, [], m.advanceAt);
  assert.equal(m.actor, 'cat4');
  assert.ok(m.cards.stock.includes('rift-2'));
});

test('Mirror, Gale, Snare and Veil Step obey their private effects and legal turn order', () => {
  const m = table(3);
  m.cards.stock = ['rift-0', 'ward-test', 'gale-test', 'step-test'];
  m.hands.cat0 = ['mirror-test', 'gale-player', 'snare-test', 'step-player'];
  m.hands.cat1 = ['toll-test'];
  m.hands.cat2 = [];
  move(m, 'cat0', 'play-card', { card: 'mirror-test' });
  assert.deepEqual(view(m, 'cat0').omen, ['step', 'gale', 'ward']);
  assert.deepEqual(view(m, 'cat1').omen, []);
  assert.deepEqual(m.cards.stock, ['rift-0', 'ward-test', 'gale-test', 'step-test']);
  assert.throws(() => move(m, 'cat0', 'play-card', { card: 'snare-test', target: 'cat2' }), /eligible target/i);
  move(m, 'cat0', 'play-card', { card: 'snare-test', target: 'cat1' });
  assert.ok(m.hands.cat0.includes('toll-test'));
  assert.ok(!JSON.stringify(view(m, 'cat1')).includes('toll-test'));
  assert.equal(m.hands.cat1.length, 0);
  assert.deepEqual(view(m, 'cat0').omen, ['step', 'gale', 'ward']);
  move(m, 'cat0', 'play-card', { card: 'gale-player' });
  assert.deepEqual([...m.cards.stock].sort(), ['gale-test', 'rift-0', 'step-test', 'ward-test']);
  assert.deepEqual(view(m, 'cat0').omen, []);
  move(m, 'cat0', 'play-card', { card: 'step-player' });
  assert.equal(m.actor, 'cat1');
  assert.equal(m.cards.stock.length, 4);
  assert.equal(view(m, 'cat1').discard, 'step');
});

test('polling resolves reaction and burial deadlines and a rejoin restores only the same seat’s private hand', () => {
  const r = createRoom('owner', { game: 'purrgatory', name: 'Nettle' }, 0);
  updateRoom(r, 'rival', { type: 'join', name: 'Clover' }, 0);
  updateRoom(r, 'owner', { type: 'start', selection: r.selection }, 0);
  updateRoom(r, 'watcher', { type: 'join', name: 'Fern' }, 0);
  const m = r.match;
  m.cards.stock = ['step-test', 'rift-0'];
  const owner = viewRoom(r, 'owner', 0);
  assert.equal(viewRoom(r, 'watcher', 0).match.hand.length, 0);
  updateRoom(r, 'owner', { type: 'join', name: 'Alternate name' }, 0);
  assert.deepEqual(viewRoom(r, 'owner', 0).match.hand, owner.match.hand);
  updateRoom(r, 'owner', { type: 'draw', turn: m.turn }, 100);
  const riftToken = m.turn;
  updateRoom(r, 'owner', { type: 'rescue-rift', card: 'ward-0', turn: riftToken }, 101);
  assert.throws(() => updateRoom(r, 'owner', { type: 'pass-rift', turn: riftToken }, 102), /round has ended/i);
  const burialToken = m.turn;
  const burialDeadline = m.advanceAt;
  assert.equal(viewRoom(r, 'rival', 102).match.burial, null);
  assert.throws(() => move(m, owner.me, 'bury-rift', { depth: 0 }, burialDeadline), /valid slot/i);
  updateRoom(r, 'watcher', { type: 'sync' }, burialDeadline);
  assert.equal(m.phase, 'play');
  assert.throws(() => updateRoom(r, 'owner', { type: 'bury-rift', depth: 0, turn: burialToken }, burialDeadline + 1), /round has ended/i);
  m.cards.stock = ['rift-0'];
  updateRoom(r, 'rival', { type: 'draw', turn: m.turn }, burialDeadline + 2);
  const reactionDeadline = m.advanceAt;
  updateRoom(r, 'watcher', { type: 'sync' }, reactionDeadline);
  assert.equal(m.phase, 'finished');
  assert.deepEqual(viewRoom(r, 'rival', reactionDeadline).match.winners, [owner.me]);
});

test('departures during a live decision leave the remaining cats in a valid phase', () => {
  const m = table(4);
  m.cards.stock = ['rift-1', 'rift-0'];
  move(m, 'cat0', 'draw');
  purrgatory.leave(m, 'cat0', 101);
  assert.equal(m.actor, 'cat1');
  assert.deepEqual(view(m, 'cat2').order, ['cat1', 'cat2', 'cat3']);
  move(m, 'cat1', 'draw');
  move(m, 'cat1', 'rescue-rift', { card: 'ward-1' });
  purrgatory.leave(m, 'cat1', 102);
  assert.equal(m.actor, 'cat2');
  assert.deepEqual(m.cards.stock, ['rift-1']);
  purrgatory.leave(m, 'cat3', 103);
  assert.deepEqual(view(m, 'cat2').winners, ['cat2']);
});
