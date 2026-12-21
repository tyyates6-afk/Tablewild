import { shuffled } from './deck.js';
import { face } from './poker-hands.js';
import { requireMove } from './validation.js';

const rankAt = turn => face((turn + 11) % 13).rank;

function start(room) {
  const order = room.players.map(p => p.id);
  const hands = Object.fromEntries(order.map(id => [id, []]));
  shuffled(Array.from({ length: 52 }, (_, id) => id)).forEach((card, i) => {
    hands[order[i % order.length]].push(card);
  });
  room.match = {
    order, hands, scores: {}, actor: order[0], round: 1, phase: 'play', turn: crypto.randomUUID(),
    pile: [], claim: null, verdict: null, winner: null, advanceAt: null,
  };
}

function resolve(m, challenger = null) {
  const { id, cards, rank } = m.claim;
  if (challenger) {
    const bluff = cards.some(card => face(card).rank !== rank);
    const loser = bluff ? id : challenger;
    m.verdict = { id, challenger, loser, bluff, rank, cards: cards.map(face), count: m.pile.length };
    m.hands[loser].push(...m.pile);
    m.pile = [];
  }
  m.turn = crypto.randomUUID();
  m.advanceAt = null;
  m.claim = null;
  if (!m.hands[id].length) {
    m.winner = id;
    m.phase = 'finished';
    m.actor = null;
  } else {
    m.actor = m.order[(m.order.indexOf(id) + 1) % m.order.length];
    m.round++;
    m.phase = 'play';
  }
}

function move(m, id, action, now) {
  const hand = m.hands[id];
  requireMove(hand, 'You can play in the next game.');
  if (m.phase === 'challenge') {
    requireMove(id !== m.claim.id && !m.claim.passed.includes(id), 'You cannot challenge this claim.');
    if (action.type === 'challenge') return resolve(m, id);
    requireMove(action.type === 'pass', 'Challenge or pass.');
    m.claim.passed.push(id);
    if (m.claim.passed.length === m.order.length - 1) resolve(m);
    return;
  }
  const { cards } = action;
  requireMove(m.phase === 'play' && id === m.actor && action.type === 'claim-rank'
    && Array.isArray(cards) && cards.length >= 1 && cards.length <= 4
    && new Set(cards).size === cards.length && cards.every(card => hand.includes(card)),
    'Select one to four different cards on your turn.');
  m.hands[id] = hand.filter(card => !cards.includes(card));
  m.pile.push(...cards);
  m.claim = { id, cards, rank: rankAt(m.round), passed: [] };
  m.actor = null;
  m.phase = 'challenge';
  m.turn = crypto.randomUUID();
  m.advanceAt = now + 15000;
  m.verdict = null;
}

function view(m, id) {
  const { round, phase, turn, actor, winner, verdict, advanceAt, claim } = m;
  return {
    round, phase, turn, actor, winner, verdict, advanceAt, rank: rankAt(round), pile: m.pile.length,
    claim: claim && { id: claim.id, count: claim.cards.length },
    canChallenge: !!(claim && m.hands[id] && id !== claim.id && !claim.passed.includes(id)),
    counts: Object.fromEntries(m.order.map(p => [p, m.hands[p].length])),
    hand: [...(m.hands[id] || [])].sort((a,b) => (a+1)%13 - (b+1)%13 || a-b)
      .map(card => ({ card, ...face(card) })),
  };
}

export const lier = { start, move, view, next: m => resolve(m), simultaneous: true };
