import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';
import {
  handAndFoot, handAndFootBookPoints, handAndFootCardFace, handAndFootCardPoints, handAndFootCardValue,
  handAndFootDeckCount, handAndFootMatchOutcome, handAndFootOpeningMinimum, isHandAndFootWild, meetsHandAndFootBookRequirement,
} from '../supabase/functions/tablewild-tabletop/hand-and-foot.js';

function table(playerCount) {
  const players = Array.from({ length: playerCount }, (_, index) => ({ id: `seat-${index}` }));
  const teams = [0, 1].map(team => players.filter((_, index) => index % 2 === team).map(player => player.id));
  return { room: { players }, teams };
}

function cardIds(m) {
  return [
    ...m.pile.stock, ...m.pile.discard,
    ...m.stocks.flat(), ...m.melds.flatMap(team => team.flatMap(meld => meld.cards)),
    ...Object.values(m.hands).flat(), ...Object.values(m.feet).flat(),
  ];
}

test('Hand and Foot deals two eleven-card piles to each of ten seats and conserves every card', () => {
  const { room, teams } = table(10);
  const settings = { estimate: false };
  const cardCount = 11 * 54;
  const m = handAndFoot.start(room, teams, settings);
  assert.equal(room.match, m);
  assert.equal(m.phase, 'play');
  assert.equal(m.actor, m.order[0]);
  assert.equal(m.advanceAt, null);
  assert.deepEqual(m.order, room.players.map(player => player.id));
  assert.deepEqual(m.teams, teams);
  assert.deepEqual(m.teamScores, [0, 0]);
  assert.equal(m.stocks.flat().length, cardCount - 220);
  assert.deepEqual(m.pile.discard, []);
  for (const id of m.order) {
    assert.equal(m.hands[id].length, 11);
    assert.equal(m.feet[id].length, 11);
  }
  const ids = cardIds(m).sort((a, b) => a - b);
  assert.deepEqual(ids, Array.from({ length: cardCount }, (_, id) => id));
  const faces = ids.map(handAndFootCardFace);
  assert.equal(faces.filter(card => card.rank === 'Joker').length, 22);
  assert.equal(faces.filter(isHandAndFootWild).length, 66);
  const ordinary = faces.filter(card => card.rank !== 'Joker');
  assert.equal(new Set(ordinary.map(card => `${card.rank}${card.suit}`)).size, 52);
});

test('Hand and Foot validates equal teams and scales decks by seat count', () => {
  const { room, teams } = table(10);
  const settings = { deckCount: 5, jokersPerDeck: 0, estimate: false };
  const badTeams = [
    [teams[0]],
    [teams[0].slice(1), teams[1]],
    [teams[0], [teams[0][0], ...teams[1].slice(1)]],
    [teams[0], ['spectator', ...teams[1].slice(1)]],
  ];
  for (const invalid of badTeams) assert.throws(() => handAndFoot.start(room, invalid, settings), /assign/i);
  for (const playerCount of [0, 1, 3, 9, 11, 19, 21, 22]) {
    const { room, teams } = table(playerCount);
    assert.throws(() => handAndFoot.start(room, teams, settings), /even number/);
  }
  assert.throws(() => handAndFoot.start(room, teams, { negativeScores: 'yes' }), /settings/);
  assert.equal(room.match, undefined);
  const m = handAndFoot.start(room, teams, settings);
  assert.equal(m.deckCount, 11);
  assert.equal(handAndFoot.view(m, m.actor).jokersPerDeck, 2);
  for (const [playerCount, packs] of [[2, 7], [4, 7], [6, 7], [8, 9], [10, 11], [14, 15], [20, 21]]) {
    const { room, teams } = table(playerCount);
    const match = handAndFoot.start(room, teams, settings);
    assert.equal(match.order.length, playerCount);
    assert.equal(cardIds(match).length, packs * 54);
  }
  assert.equal(handAndFootDeckCount(14), 15);
  assert.equal(handAndFootDeckCount(20), 21);
});

test('only the viewer’s hand is visible after restoring a ten-seat setup', () => {
  const { room, teams } = table(10);
  handAndFoot.start(room, teams, { deckCount: 7, jokersPerDeck: 2, estimate: false });
  const m = JSON.parse(JSON.stringify(room.match));
  for (const id of [...m.order, 'spectator']) {
    const view = handAndFoot.view(m, id);
    assert.deepEqual(view.hand, (m.hands[id] ?? []).map(cardId => ({ id: cardId, ...handAndFootCardFace(cardId) })));
    assert.ok(view.stocks.every(Number.isInteger));
    for (const hidden of ['pile', 'feet', 'hands', 'stacks']) assert.equal(Object.hasOwn(view, hidden), false);
  }
  const viewer = m.order[0];
  const view = handAndFoot.view(m, viewer);
  view.order.pop();
  view.teams[0].pop();
  view.teamScores[0] = 10000;
  view.hand[0].id = -1;
  assert.deepEqual(m, room.match);
});

test('ten-seat room defaults to private estimation, awards a cut once and deals only after confirmation', () => {
  const room = createRoom('guest0', { game: 'hand-and-foot', name: 'Seat 0' }, 1);
  const join = i => updateRoom(room, 'guest' + i, { type: 'join', name: 'Seat ' + i }, 1);
  for (let i = 1; i < 9; i++) join(i);
  const start = { type: 'start', selection: room.selection, settings: { deckCount: 7, jokersPerDeck: 2 } };
  assert.throws(() => updateRoom(room, 'guest0', start, 1), /even number/);
  join(9);
  assert.throws(() => updateRoom(room, 'guest0', { type: 'switch', selection: room.selection, game: 'war' }, 1), /extra seats/);
  updateRoom(room, 'guest0', start, 1);
  const m = room.match;
  const [first, second] = m.order;
  assert.deepEqual(m.teams.map(team => team.length), [5, 5]);
  assert.equal(m.pile.stock.length, 594);
  const a = viewRoom(room, 'guest0', 1).match;
  const observer = handAndFoot.view(m, 'late-viewer');
  assert.deepEqual(Object.keys(a.estimate), ['height']);
  assert.deepEqual(a.hand, []);
  assert.equal(a.cut, null);
  assert.equal(observer.estimate, null);
  assert.deepEqual(observer.legalActions, []);
  assert.equal(Object.hasOwn(a, 'stacks'), false);
  assert.throws(() => updateRoom(room, 'guest0', { type: 'hand-foot-cut', turn: m.turn, cut: 1001 }, 1), /valid cut/);
  const boundaries = m.stacks[first];
  const exact = Math.round(1000 * boundaries[22] / boundaries.at(-1));
  const confirm = { type: 'hand-foot-cut', turn: m.turn, cut: exact };
  updateRoom(room, 'guest0', confirm, 1);
  assert.throws(() => updateRoom(room, 'guest0', confirm, 1), /no stack left/);
  assert.deepEqual(m.bonuses, [50, 0]);
  const restored = JSON.parse(JSON.stringify(room));
  const mine = viewRoom(restored, 'guest0', 2).match;
  const theirs = viewRoom(restored, 'guest1', 2).match;
  assert.deepEqual(mine.cut, { count: 22, bonus: 50 });
  assert.equal(mine.estimate, null);
  assert.equal(mine.hand.length, 11);
  assert.equal(theirs.cut, null);
  assert.deepEqual(theirs.hand, []);
  assert.equal(Object.hasOwn(mine, 'feet'), false);
  assert.equal(m.feet[first].length, 11);
  assert.equal(m.feet[second].length, 0);
  for (let i = 1; i < 10; i++) {
    updateRoom(room, 'guest' + i, { ...confirm, cut: 0 }, 2);
    assert.deepEqual(viewRoom(room, 'guest' + i, 2).match.cut, { count: 0, bonus: 0 });
  }
  assert.deepEqual(m.bonuses, [50, 0]);
  assert.equal(m.stocks.flat().length, 374);
  assert.equal(new Set(cardIds(m)).size, 594);
  assert.ok(m.order.every(id => m.hands[id].length === 11 && m.feet[id].length === 11));
});

test('only Hand and Foot admits twenty seats and large games hand off through the entire roster', () => {
  const war = createRoom('p0', { game: 'war', name: 'Seat 0' }, 0);
  for (let i = 1; i < 8; i++) updateRoom(war, 'p' + i, { type: 'join', name: 'Seat ' + i }, 0);
  assert.throws(() => updateRoom(war, 'p8', { type: 'join', name: 'Seat 8' }, 0), /full/);

  for (const size of [14, 20]) {
    const room = createRoom('p0', { game: 'hand-and-foot', name: 'Seat 0' }, 0);
    const join = i => updateRoom(room, 'p' + i, { type: 'join', name: 'Seat ' + i }, 0);
    for (let i = 1; i < size; i++) join(i);
    if (size === 20) assert.throws(() => join(20), /full/);
    const start = { type: 'start', selection: room.selection, settings: { estimate: false } };
    updateRoom(room, 'p0', start, 0);
    assert.deepEqual(room.match.teams.map(team => team.length), [size / 2, size / 2]);
    assert.equal(cardIds(room.match).length, (size + 1) * 54);
    for (let i = 0; i < size; i++) {
      const identity = 'p' + i;
      const viewer = viewRoom(room, identity, i);
      const other = viewRoom(room, 'p' + ((i + 1) % size), i);
      assert.equal(viewer.match.actor, viewer.me);
      assert.equal(other.match.actor, viewer.me);
      assert.equal(viewer.match.hand.length, 11);
      const draw = { type: 'hand-foot-stock', stock: i % 2, turn: viewer.match.turn };
      assert.throws(() => updateRoom(room, 'p' + ((i + 1) % size), draw, i), /wait/i);
      updateRoom(room, identity, draw, i);
      assert.throws(() => updateRoom(room, identity, draw, i), /ended/);
      const active = viewRoom(room, identity, i).match;
      assert.equal(active.hand.length, 13);
      updateRoom(room, identity, { type: 'hand-foot-discard', turn: active.turn, card: active.hand[0].id }, i);
    }
    assert.equal(viewRoom(room, 'p0', size).match.actor, room.players[0].id);
    assert.equal(new Set(cardIds(room.match)).size, (size + 1) * 54);
  }
});

test('card values and wild classification cover every rank and both three colors', () => {
  const values = [
    ['A', '♠', 20], ['K', '♠', 10], ['Q', '♠', 10], ['J', '♠', 10],
    ['10', '♠', 10], ['9', '♠', 10], ['8', '♠', 10],
    ['7', '♠', 5], ['6', '♠', 5], ['5', '♠', 5], ['4', '♠', 5],
    ['2', '♠', 20], ['Joker', null, 50], ['3', '♦', -100], ['3', '♥', -100], ['3', '♣', -10], ['3', '♠', -10],
  ];
  const cards = values.map(([rank, suit, points]) => {
    const card = { rank, suit };
    assert.equal(handAndFootCardValue(card), points);
    assert.equal(isHandAndFootWild(card), rank === '2' || rank === 'Joker');
    return card;
  });
  assert.equal(handAndFootCardPoints(cards), -50);
  assert.equal(handAndFootCardPoints([]), 0);
  assert.throws(() => handAndFootCardValue({ rank: '3', suit: null }), /valid suit/);
  assert.throws(() => handAndFootCardValue({ rank: 'toString' }), /valid card rank/);
});

test('opening minimums cover every tier including negative scores', () => {
  const minimums = [[-10, 50], [-1, 50], [0, 50], [3000, 50], [3001, 90], [5000, 90],
    [5001, 120], [7000, 120], [7001, 150], [10000, 150]];
  for (const [score, opening] of minimums) assert.equal(handAndFootOpeningMinimum(score), opening);
  assert.throws(() => handAndFootOpeningMinimum(3000.5), /whole-number/);
});

test('completed books contribute their confirmed points and both kinds are required to go out', () => {
  assert.equal(handAndFootBookPoints({ clean: 0, dirty: 0 }), 0);
  assert.equal(handAndFootBookPoints({ clean: 1, dirty: 0 }), 500);
  assert.equal(handAndFootBookPoints({ clean: 0, dirty: 1 }), 300);
  assert.equal(handAndFootBookPoints({ clean: 2, dirty: 3 }), 1900);
  assert.equal(meetsHandAndFootBookRequirement({ clean: 1, dirty: 3 }), false);
  assert.equal(meetsHandAndFootBookRequirement({ clean: 3, dirty: 1 }), false);
  assert.equal(meetsHandAndFootBookRequirement({ clean: 2, dirty: 2 }), true);
  assert.equal(meetsHandAndFootBookRequirement({ clean: 4, dirty: 3 }), true);
  assert.throws(() => handAndFootBookPoints({ clean: -1, dirty: 1 }), /whole-number/);
  assert.throws(() => meetsHandAndFootBookRequirement({ clean: 1.5, dirty: 2 }), /whole-number/);
});

test('when both teams cross 10,000 the higher total wins and equal totals tie', () => {
  assert.deepEqual(handAndFootMatchOutcome([9999, -100]), { qualifyingTeams: [], winner: null, tie: false });
  assert.deepEqual(handAndFootMatchOutcome([10000, 9999]), { qualifyingTeams: [0], winner: 0, tie: false });
  assert.deepEqual(handAndFootMatchOutcome([9999, 10001]), { qualifyingTeams: [1], winner: 1, tie: false });
  assert.deepEqual(handAndFootMatchOutcome([10000, 10001]), { qualifyingTeams: [0, 1], winner: 1, tie: false });
  assert.deepEqual(handAndFootMatchOutcome([10000, 10000]), { qualifyingTeams: [0, 1], winner: null, tie: true });
  assert.throws(() => handAndFootMatchOutcome([10000]), /two whole-number/);
});

const rankIds = (rankIndex, count, start = 0) => Array.from({ length: count }, (_, i) => (i + start) * 54 + rankIndex);
const aces = rankIds(12, 8);
const kings = rankIds(11, 8);
const queens = rankIds(10, 8);
const jacks = rankIds(9, 8);
const wilds = rankIds(0, 6);

function play(settings = {}) {
  const { room, teams } = table(2);
  const m = handAndFoot.start(room, teams, { estimate: false, ...settings });
  const [a, b] = m.order;
  return {
    m, a, b,
    move(id, type, data = {}) {
      handAndFoot.move(m, id, { type: 'hand-foot-' + type, turn: m.turn, ...data });
    },
  };
}

test('opening is atomic, threes cannot meld, and books require a natural majority', () => {
  const { m, a, move } = play();
  m.step = 'meld';
  m.teamScores[0] = 3001;
  m.hands[a] = [...aces, ...kings, ...wilds, 1, 14, 27];
  const attempt = cards => move(a, 'meld', { groups: [{ cards }] });
  assert.throws(() => attempt(aces.slice(0, 3)), /90/);
  assert.throws(() => attempt([1, 14, 27]), /other than threes/);
  assert.throws(() => attempt([aces[0], ...wilds.slice(0, 2)]), /more naturals than wilds/);
  assert.throws(() => attempt(aces), /three to seven/);
  assert.throws(() => attempt([aces[0], aces[0], aces[1]]), /once/);
  assert.deepEqual(m.melds[0], []);
  move(a, 'meld', { groups: [{ cards: aces.slice(0, 3) }, { cards: kings.slice(0, 3) }] });
  assert.equal(m.opened[0], true);
  move(a, 'meld', { groups: [{ meld: 0, cards: aces.slice(3, 7) }, { meld: 1, cards: [kings[3], ...wilds.slice(0, 3)] }] });
  assert.deepEqual(handAndFoot.view(m, a).books[0], { clean: 1, dirty: 1 });
  assert.throws(() => move(a, 'meld', { groups: [{ meld: 0, cards: [aces[7]] }] }), /three to seven/);
});

test('middle pickup needs an opened team, five cards and an immediate legal top meld', () => {
  const { m, a, b, move } = play();
  m.pile.discard = [3, 4, 5, 6, kings[0]];
  m.hands[a] = [kings[1], kings[2], wilds[0]];
  const pickup = cards => move(a, 'pickup', { group: { cards } });
  const legal = [kings[0], kings[1], kings[2]];
  assert.throws(() => pickup(legal), /cannot be picked up/);
  m.opened[0] = true;
  m.pile.discard.push(14);
  assert.equal(handAndFoot.view(m, a).canPickup, false);
  assert.throws(() => pickup(legal), /cannot be picked up/);
  m.pile.discard.pop();
  assert.equal(handAndFoot.view(m, a).canPickup, true);
  assert.equal(handAndFoot.view(m, b).canPickup, false);
  assert.throws(() => pickup([kings[1], kings[2], wilds[0]]), /top discard immediately/);
  assert.throws(() => pickup([kings[0], 3, 4]), /available/);
  pickup(legal);
  assert.deepEqual(m.melds[0][0].cards, legal);
  assert.deepEqual(m.hands[a], [wilds[0], 3, 4, 5, 6]);
  assert.equal(m.pile.discard.length, 0);
  m.pile.discard = [7, 8, 9];
  const stockBefore = m.stocks.flat();
  move(a, 'discard', { card: wilds[0] });
  assert.deepEqual(m.pile.discard, []);
  assert.deepEqual(m.stocks.flat().sort((x, y) => x - y), [...stockBefore, 7, 8, 9, wilds[0]].sort((x, y) => x - y));
  assert.equal(m.actor, b);
  const count = m.hands[b].length;
  move(b, 'stock', { stock: 1 });
  assert.equal(m.hands[b].length, count + 2);
});

test('melding the last hand card opens the foot immediately, discarding it waits a turn', () => {
  const first = play();
  const { m, a, move } = first;
  m.step = 'meld';
  m.hands[a] = aces.slice(0, 3);
  const foot = [...m.feet[a]];
  move(a, 'meld', { groups: [{ cards: m.hands[a] }] });
  assert.deepEqual(m.hands[a], foot);
  assert.equal(m.actor, a);
  assert.equal(m.step, 'meld');
  assert.equal(handAndFoot.view(m, a).onFoot, true);

  const second = play();
  const sealed = [...second.m.feet[second.a]];
  second.m.step = 'meld';
  second.m.hands[second.a] = [14];
  second.move(second.a, 'discard', { card: 14 });
  assert.equal(second.m.actor, second.b);
  assert.deepEqual(second.m.hands[second.a], []);
  assert.deepEqual(second.m.feet[second.a], sealed);
  second.move(second.b, 'stock', { stock: 0 });
  second.move(second.b, 'discard', { card: second.m.hands[second.b][0] });
  assert.equal(second.m.actor, second.a);
  assert.equal(second.m.step, 'draw');
  assert.deepEqual(second.m.hands[second.a], sealed);
});

function endgame(options) {
  const state = play(options);
  const { m, a, b } = state;
  m.step = 'meld';
  m.opened[0] = true;
  m.hands[a] = [14];
  m.feet[a] = [];
  m.onFoot = [a];
  m.hands[b] = [27, 1, aces[0]];
  m.feet[b] = [13];
  m.melds[0] = [
    { rank: 'K', cards: kings.slice(0, 7) }, { rank: 'Q', cards: queens.slice(0, 7) },
    { rank: 'J', cards: [...jacks.slice(0, 4), ...wilds.slice(0, 3)] },
  ];
  return state;
}

test('going out needs both book types, scores threes once and applies the locked score floor', () => {
  for (const negativeScores of [false, true]) {
    const { m, a, b, move } = endgame({ negativeScores });
    assert.throws(() => move(a, 'discard', { card: 14 }), /two clean and two dirty/);
    assert.deepEqual(m.pile.discard, []);
    m.melds[0].push({ rank: 'A', cards: [...aces.slice(1, 7), wilds[3]] });
    m.bonuses[0] = 50;
    move(a, 'discard', { card: 14 });
    assert.equal(m.phase, 'result');
    assert.equal(m.result.out, a);
    assert.equal(m.result.scores[0].bookPoints, 1600);
    assert.equal(m.result.scores[0].bonus, 50);
    assert.equal(m.result.scores[1].penalty, 150);
    assert.equal(m.teamScores[1], negativeScores ? -150 : 0);
    assert.throws(() => move(b, 'next'), /host/);
    move(a, 'next', { settings: { negativeScores: !negativeScores } });
    assert.equal(m.round, 2);
    assert.equal(m.actor, b);
    assert.equal(m.settings.negativeScores, negativeScores);
  }
});

test('a round ends the match on a higher simultaneous crossing or an exact tie', () => {
  for (const tie of [false, true]) {
    const { m, a, b, move } = endgame();
    m.melds[0].push({ rank: 'A', cards: [...aces.slice(1, 7), wilds[3]] });
    m.melds[1].push({ rank: '4', cards: rankIds(2, 7) });
    m.teamScores = [8110, tie ? 9705 : 9710];
    move(a, 'discard', { card: 14 });
    assert.equal(m.phase, 'finished');
    assert.equal(m.result.tie, tie);
    assert.deepEqual(m.winners, tie ? [a, b] : [b]);
    assert.ok(m.teamScores.every(score => score >= 10000));
  }
});

test('a teammate can go out by melding their last foot card without partner permission', () => {
  const { room, teams } = table(4);
  const m = handAndFoot.start(room, teams, { estimate: false });
  const [a, , partner] = m.order;
  const ready = endgame().m.melds[0];
  m.melds[0] = [
    ...ready, { rank: 'A', cards: [...aces.slice(1, 7), wilds[3]] }, { rank: '4', cards: rankIds(2, 3) },
  ];
  m.opened[0] = true;
  m.step = 'meld';
  m.onFoot = [a];
  m.hands[a] = [rankIds(2, 1, 3)[0]];
  m.feet[a] = [];
  const partnerCount = m.hands[partner].length;
  handAndFoot.move(m, a, { type: 'hand-foot-meld', turn: m.turn, groups: [{ meld: 4, cards: [...m.hands[a]] }] });
  assert.equal(m.phase, 'result');
  assert.equal(m.result.out, a);
  assert.equal(m.hands[partner].length, partnerCount);
});
