import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  handAndFoot, handAndFootBookPoints, handAndFootCardFace, handAndFootCardPoints, handAndFootCardValue,
  handAndFootMatchOutcome, handAndFootOpeningMinimum, isHandAndFootWild, meetsHandAndFootBookRequirement,
} from '../supabase/functions/tablewild-tabletop/hand-and-foot.js';

function table(playerCount) {
  const players = Array.from({ length: playerCount }, (_, index) => ({ id: `seat-${index}` }));
  const teams = [0, 1].map(team => players.filter((_, index) => index % 2 === team).map(player => player.id));
  return { room: { players }, teams };
}

function cardIds(m) {
  return [
    ...m.pile.stock, ...m.pile.discard,
    ...Object.values(m.hands).flat(), ...Object.values(m.feet).flat(),
  ];
}

test('Hand and Foot deals two eleven-card piles to each of ten seats and conserves every card', () => {
  const { room, teams } = table(10);
  const settings = { deckCount: 7, jokersPerDeck: 2 };
  const cardCount = 7 * 54;
  const m = handAndFoot.start(room, teams, settings);
  assert.equal(room.match, m);
  assert.equal(m.phase, 'setup');
  assert.equal(m.actor, null);
  assert.equal(m.advanceAt, null);
  assert.deepEqual(m.order, room.players.map(player => player.id));
  assert.deepEqual(m.teams, teams);
  assert.deepEqual(m.teamScores, [0, 0]);
  assert.equal(m.pile.stock.length, cardCount - 220);
  assert.deepEqual(m.pile.discard, []);
  for (const id of m.order) {
    assert.equal(m.hands[id].length, 11);
    assert.equal(m.feet[id].length, 11);
  }
  const ids = cardIds(m).sort((a, b) => a - b);
  assert.deepEqual(ids, Array.from({ length: cardCount }, (_, id) => id));
  const faces = ids.map(id => handAndFootCardFace(id, settings.jokersPerDeck));
  assert.equal(faces.filter(card => card.rank === 'Joker').length, 14);
  assert.equal(faces.filter(isHandAndFootWild).length, 42);
  const ordinary = faces.filter(card => card.rank !== 'Joker');
  assert.equal(new Set(ordinary.map(card => `${card.rank}${card.suit}`)).size, 52);
});

test('Hand and Foot setup requires two equal teams and explicit deck and joker counts', () => {
  const { room, teams } = table(10);
  const settings = { deckCount: 5, jokersPerDeck: 0 };
  const badTeams = [
    [teams[0]],
    [teams[0].slice(1), teams[1]],
    [teams[0], [teams[0][0], ...teams[1].slice(1)]],
    [teams[0], ['spectator', ...teams[1].slice(1)]],
  ];
  for (const invalid of badTeams) assert.throws(() => handAndFoot.start(room, invalid, settings), /assign/i);
  for (const playerCount of [0, 1, 3, 9, 11, 12]) {
    const { room, teams } = table(playerCount);
    assert.throws(() => handAndFoot.start(room, teams, settings), /even number/);
  }
  for (const invalid of [undefined, {}, { deckCount: 7 }, { jokersPerDeck: 2 }, { deckCount: 0, jokersPerDeck: 2 },
    { deckCount: 7, jokersPerDeck: -1 }, { deckCount: 7.5, jokersPerDeck: 2 }]) {
    assert.throws(() => handAndFoot.start(room, teams, invalid), /deck count/);
  }
  assert.throws(() => handAndFoot.start(room, teams, { deckCount: 4, jokersPerDeck: 2 }), /too few cards/);
  assert.equal(room.match, undefined);
  const m = handAndFoot.start(room, teams, settings);
  assert.equal(m.deckCount, 5);
  assert.equal(m.jokersPerDeck, 0);
  assert.equal(m.pile.stock.length, 40);
  for (const playerCount of [2, 4, 6, 8]) {
    const { room, teams } = table(playerCount);
    assert.equal(handAndFoot.start(room, teams, settings).order.length, playerCount);
  }
});

test('only the viewer’s hand is visible after restoring a ten-seat setup', () => {
  const { room, teams } = table(10);
  handAndFoot.start(room, teams, { deckCount: 7, jokersPerDeck: 2 });
  const m = JSON.parse(JSON.stringify(room.match));
  for (const id of [...m.order, 'spectator']) {
    const view = handAndFoot.view(m, id);
    const cards = (m.hands[id] ?? []).map(cardId => ({
      id: cardId, ...handAndFootCardFace(cardId, m.jokersPerDeck),
    }));
    const { order, teams, teamScores, deckCount, jokersPerDeck, turn, phase, round, actor, advanceAt } = m;
    const counts = Object.fromEntries(order.map(seat => [seat, { hand: 11, foot: 11 }]));
    assert.deepEqual(view, {
      order, teams, teamScores, deckCount, jokersPerDeck, turn, phase, round, actor, advanceAt, counts,
      stockCount: m.pile.stock.length, hand: cards, legalActions: [],
    });
  }
  const viewer = m.order[0];
  const view = handAndFoot.view(m, viewer);
  view.order.pop();
  view.teams[0].pop();
  view.teamScores[0] = 10000;
  view.hand[0].id = -1;
  assert.deepEqual(m, room.match);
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

test('opening minimums cover each confirmed endpoint and leave other scores unresolved', () => {
  const minimums = [[-10, null], [-1, null], [0, 50], [3000, 50], [3001, 90], [5000, 90],
    [5001, 120], [7000, 120], [7001, 150], [10000, 150], [10001, null]];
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

test('the match outcome waits for a ruling when both tallied totals reach 10,000', () => {
  assert.deepEqual(handAndFootMatchOutcome([9999, -100]), { qualifyingTeams: [], winner: null });
  assert.deepEqual(handAndFootMatchOutcome([10000, 9999]), { qualifyingTeams: [0], winner: 0 });
  assert.deepEqual(handAndFootMatchOutcome([9999, 10001]), { qualifyingTeams: [1], winner: 1 });
  assert.deepEqual(handAndFootMatchOutcome([10000, 10001]), { qualifyingTeams: [0, 1], winner: null });
  assert.deepEqual(handAndFootMatchOutcome([10000, 10000]), { qualifyingTeams: [0, 1], winner: null });
  assert.throws(() => handAndFootMatchOutcome([10000]), /two whole-number/);
});
