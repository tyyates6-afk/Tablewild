import { deck, discard, draw } from './deck.js';
import { colors, games } from './catalog.js';
import { requireMove } from './validation.js';

const ranks = ['1','2','3','4','5','6','7','8','Flip','Leap','Surge'];
const faces = colors.flatMap(color => [...ranks, ...ranks].map(rank => ({ color, rank })));
for (let i = 0; i < 6; i++) faces.push({ color: null, rank: 'Prism' });

function fits(card, pile) {
  const face = faces[card];
  return !face.color || face.color === pile.color || face.rank === faces[pile.card].rank;
}

function next(m, players) {
  m.order = players.map(p => p.id);
  m.cards = deck([...faces.keys()]);
  m.piles = [];
  for (let i = 0; i < 2; i++) {
    const index = m.cards.stock.findIndex(id => Number(faces[id].rank));
    const [card] = m.cards.stock.splice(index, 1);
    m.piles.push({ card, color: faces[card].color });
  }
  const size = games.find(g => g.id === 'relay').hand;
  m.hands = {};
  for (const id of m.order) {
    m.hands[id] = draw(m.cards, size);
    m.scores[id] ??= 0;
  }
  m.actor = m.order[m.round % m.order.length];
  Object.assign(m, { phase: 'play', turn: crypto.randomUUID(), round: m.round + 1,
    direction: 1, winner: null, advanceAt: null, last: null, passes: 0 });
}

function take(m, id, count) {
  const n = Math.min(count, m.cards.stock.length + m.cards.discard.length);
  m.hands[id].push(...draw(m.cards, n));
  return n;
}

function finish(m, winner, now) {
  m.actor = null;
  m.winner = winner;
  m.phase = winner && ++m.scores[winner] >= 3 ? 'finished' : 'result';
  if (m.phase === 'result') m.advanceAt = now + 5500;
}

function move(m, id, action, now) {
  const hand = m.hands[id];
  const seat = steps => m.order[(m.order.indexOf(id) + m.direction * steps + m.order.length) % m.order.length];
  if (action.type === 'draw') {
    requireMove(!hand.some(c => m.piles.some(p => fits(c, p))), 'Play a matching card first.');
    const count = take(m, id, 1);
    m.last = { id, text: count ? 'drew one' : 'passed' };
    m.passes = count ? 0 : m.passes + 1;
    if (m.passes === m.order.length) return finish(m, null, now);
    m.actor = seat(1);
    return;
  }
  const { card, pile, color } = action;
  requireMove(action.type === 'play' && hand.includes(card) && [0, 1].includes(pile)
    && fits(card, m.piles[pile]), 'Match a color or symbol on one pile.');
  const face = faces[card];
  requireMove(face.color || colors.includes(color), 'Choose a color for your Prism.');
  hand.splice(hand.indexOf(card), 1);
  discard(m.cards, [m.piles[pile].card]);
  m.piles[pile] = { card, color: face.color || color };
  m.passes = 0;
  m.last = { id, text: 'played ' + (face.color || color) + ' ' + face.rank };
  if (!hand.length) return finish(m, id, now);
  if (face.rank === 'Flip') m.direction *= -1;
  if (face.rank === 'Surge') take(m, seat(1), 2);
  m.actor = seat(face.rank === 'Leap' ? 2 : 1);
}

function view(m, id) {
  const { turn, phase, round, actor, direction, winner, last } = m;
  const hand = (m.hands[id] ?? []).map(card => ({
    card, ...faces[card], targets: [0, 1].filter(i => fits(card, m.piles[i])),
  }));
  return { turn, phase, round, actor, direction, winner, last, hand,
    canDraw: actor === id && hand.every(c => !c.targets.length),
    counts: Object.fromEntries(m.order.map(p => [p, m.hands[p].length])),
    piles: m.piles.map(({ card, color }) => ({ rank: faces[card].rank, color })),
  };
}

export const relay = {
  start(room, round, previous) {
    room.match = { round: round - 1, scores: {} };
    for (const { id } of room.players) room.match.scores[id] = previous?.scores[id] ?? 0;
    next(room.match, room.players);
  },
  next, move, view,
};
