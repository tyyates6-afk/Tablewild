import { deck, draw } from './deck.js';
import { face } from './poker-hands.js';
import { requireMove } from './validation.js';

const stake = 10;
const isAce = card => card % 13 === 12;
const show = card => face(card % 52);

export function value(cards) {
  let total = 0, aces = 0;
  for (const card of cards) {
    if (isAce(card)) aces++;
    total += isAce(card) ? 1 : Math.min(10, card % 13 + 2);
  }
  return aces && total <= 11 ? total + 10 : total;
}

function finish(m, now) {
  while (value(m.dealer) < 17) m.dealer.push(...draw(m.cards));
  const dealer = value(m.dealer);
  const dealerNatural = dealer === 21 && m.dealer.length === 2;
  for (const [id, hands] of Object.entries(m.hands)) {
    for (const hand of hands) {
      const points = value(hand.cards);
      const natural = hands.length === 1 && points === 21 && hand.cards.length === 2;
      if (points > 21) hand.result = 'Bust';
      else if (natural && !dealerNatural) hand.result = 'Blackjack';
      else if (dealerNatural && !natural) hand.result = 'Lost';
      else if (dealer > 21 || points > dealer) hand.result = 'Won';
      else hand.result = points === dealer ? 'Push' : 'Lost';
      const payout = { Blackjack: 2.5, Won: 2, Push: 1, Lost: 0, Bust: 0 }[hand.result];
      hand.net = (payout - 1) * hand.bet;
      m.scores[id] += payout * hand.bet;
    }
  }
  m.actor = null;
  m.phase = m.round >= 10 || Object.values(m.scores).every(n => n < stake) ? 'finished' : 'result';
  if (m.phase === 'result') m.advanceAt = now + 8500;
}

function proceed(m, now) {
  if (!(m.dealer.length === 2 && value(m.dealer) === 21)) {
    for (const id of m.order) {
      const i = m.hands[id].findIndex(h => !h.stood && value(h.cards) < 21);
      if (i !== -1) {
        m.actor = id;
        m.index = i;
        return;
      }
    }
  }
  finish(m, now);
}

function next(m, players, now = Date.now()) {
  m.cards = deck(Array.from({ length: 52 * 4 }, (_, id) => id));
  m.dealer = draw(m.cards, 2);
  m.order = [];
  m.hands = {};
  for (const { id } of players) {
    m.scores[id] ??= 100;
    if (m.scores[id] < stake) continue;
    m.scores[id] -= stake;
    m.hands[id] = [{ cards: draw(m.cards, 2), bet: stake }];
    m.order.push(id);
  }
  Object.assign(m, { phase: 'play', round: m.round + 1, advanceAt: null, turn: crypto.randomUUID() });
  proceed(m, now);
}

function options(m, id) {
  const hands = m.hands[id];
  const { cards } = hands[m.index];
  const extra = cards.length === 2 && m.scores[id] >= stake;
  return { double: extra, split: extra && hands.length === 1 && cards[0] % 13 === cards[1] % 13 };
}

function move(m, id, { type }, now) {
  const hand = m.hands[id][m.index];
  const legal = options(m, id);
  if (type === 'stand') hand.stood = true;
  else if (type === 'hit') hand.cards.push(...draw(m.cards));
  else if (type === 'double' && legal.double) {
    m.scores[id] -= stake;
    hand.bet *= 2;
    hand.cards.push(...draw(m.cards));
    hand.stood = true;
  } else if (type === 'split' && legal.split) {
    m.scores[id] -= stake;
    m.hands[id] = hand.cards.map(card => ({ cards: [card, ...draw(m.cards)], bet: stake, stood: isAce(card) }));
  } else requireMove(false, 'That action is unavailable for this hand.');
  proceed(m, now);
}

function view(m, id) {
  const { phase, turn, round, actor, index } = m;
  const dealer = phase === 'play' ? m.dealer.slice(0, 1) : m.dealer;
  return {
    phase, turn, round, actor, index, dealer: dealer.map(show), total: value(dealer),
    options: actor === id ? options(m, id) : null,
    hand: (m.hands[id] ?? []).map(h => ({
      cards: h.cards.map(show), total: value(h.cards), bet: h.bet, result: h.result, net: h.net,
    })),
    results: phase === 'play' ? {} : Object.fromEntries(m.order.map(p => [
      p, m.hands[p].reduce((sum,h) => sum + h.net, 0),
    ])),
    winners: phase === 'finished' ? Object.keys(m.scores).filter(p => m.scores[p] === Math.max(...Object.values(m.scores))) : [],
  };
}

export const blackjack = {
  start(room, round, previous) {
    const scores = {};
    for (const { id } of room.players) {
      const refund = previous?.phase === 'play' ? previous.hands[id]?.reduce((s,h) => s+h.bet, 0) : 0;
      scores[id] = (previous?.scores[id] ?? 100) + (refund ?? 0);
    }
    room.match = { scores, round: previous ? previous.round - 1 : 0 };
    next(room.match, room.players);
  },
  next, move, view,
};
