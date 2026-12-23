import { shuffled } from './deck.js';
import { face } from './poker-hands.js';
import { seated, publicTurn, finish } from './seats.js';
import { requireMove } from './validation.js';

const standardCards = Array.from({ length: 52 }, (_, card) => card);
const rank = card => card % 13;

function start(room) {
  const m = seated(room, room.players.slice(0, 2));
  const cards = shuffled(standardCards);
  for (const [index, card] of cards.entries()) m.hands[m.order[index % 2]].push(card);
  for (const id of m.order) m.scores[id] = m.hands[id].length;
  Object.assign(m, { stage: 'ready', ready: [], committed: [], pot: [], result: null, winners: [] });
}

function awardPot(m, winner) {
  m.hands[winner].push(...shuffled(m.pot.map(entry => entry.card)));
  m.pot = [];
}

function resolve(m) {
  const cards = m.order.map(id => {
    const hand = m.hands[id];
    if (m.stage === 'war') {
  for (let i = 0; i < 3 && hand.length > 1; i++) {
    m.pot.push({ id, card: hand.shift() });
  }
}
    const card = hand.shift();
    m.pot.push({ id, card });
    return card;
  });
  const difference = rank(cards[0]) - rank(cards[1]);
  const able = m.order.filter(id => m.hands[id].length > 0);
  const result = {
    id: m.turn, cards, count: m.pot.length, winner: null, outcome: 'tie',
  };
  if (difference || able.length === 1) {
    result.winner = difference ? m.order[difference > 0 ? 0 : 1] : able[0];
    result.outcome = difference ? 'win' : 'exhaustion';
    awardPot(m, result.winner);
    if (m.hands[result.winner].length === standardCards.length) finish(m, [result.winner]);
    else {
      m.stage = 'battle';
      m.round++;
    }
  } else if (!able.length) {
    result.outcome = 'draw';
    for (const { id, card } of m.pot) m.hands[id].push(card);
    m.pot = [];
    finish(m, []);
  } else {
    m.stage = 'war';
  }
  for (const id of m.order) m.scores[id] = m.hands[id].length;
  m.result = result;
  m.committed = [];
  m.turn = crypto.randomUUID();
}

function move(m, id, action) {
  requireMove(m.order.includes(id), 'Only the two seated players can play War.');
  requireMove(m.phase === 'play' && action.turn === m.turn, 'That battle has ended.');
  if (m.stage === 'ready') {
    requireMove(action.type === 'ready', 'Both players must be ready before revealing cards.');
    requireMove(!m.ready.includes(id), 'You are already ready.');
    m.ready.push(id);
    if (m.ready.length === m.order.length) {
      m.stage = 'battle';
      m.turn = crypto.randomUUID();
    }
    return;
  }
  requireMove(action.type === 'reveal', 'Choose Reveal card.');
  requireMove(!m.committed.includes(id), 'Your card is already locked in.');
  m.committed.push(id);
  if (m.committed.length === m.order.length) resolve(m);
}

function view(m, id) {
  const legalActions = [];
  if (m.phase === 'play' && m.order.includes(id)) {
    if (m.stage === 'ready' && !m.ready.includes(id)) legalActions.push('ready');
    if (m.stage !== 'ready' && !m.committed.includes(id)) legalActions.push('reveal');
  }
  return {
    ...publicTurn(m), stage: m.stage, ready: m.ready, committed: m.committed, legalActions,
    counts: m.scores, pot: m.pot.length, winners: m.winners,
    result: m.result && { ...m.result, cards: m.result.cards.map(face) },
  };
}

export const war = { start, move, view, simultaneous: true };
