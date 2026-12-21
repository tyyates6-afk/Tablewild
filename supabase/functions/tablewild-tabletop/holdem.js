import { deck, draw } from './deck.js';
import { bestHand, face, settle } from './poker-hands.js';
import { requireMove } from './validation.js';

const blind = 10;
const stack = 1000;
const total = record => Object.values(record).reduce((a,b) => a+b, 0);
const live = m => m.order.filter(id => !m.folded.includes(id));
const able = m => live(m).filter(id => m.scores[id] > 0);

function after(order, seat) {
  const i = order.indexOf(seat) + 1;
  return order.slice(i).concat(order.slice(0, i));
}

function pay(m, id, chips) {
  const amount = Math.min(chips, m.scores[id]);
  m.scores[id] -= amount;
  m.bets[id] += amount;
  m.paid[id] += amount;
}

function next(m, players, now = Date.now()) {
  const seats = players.map(p => p.id);
  for (const id of seats) m.scores[id] ??= stack;
  const order = seats.filter(id => m.scores[id] > 0);
  if (order.length < 2) {
    Object.assign(m, { phase: 'finished', champion: order[0], order, actor: null, advanceAt: null });
    return;
  }
  const dealer = after(seats, m.dealer).find(id => order.includes(id));
  const clockwise = after(order, dealer);
  const small = order.length === 2 ? dealer : clockwise[0];
  const big = order.length === 2 ? clockwise[0] : clockwise[1];
  Object.assign(m, {
    order, dealer, small, big, round: m.round + 1, turn: crypto.randomUUID(),
    phase: 'play', street: 'Preflop', advanceAt: null, champion: null,
    cards: deck(Array.from({ length: 52 }, (_, i) => i)), hands: {}, board: [],
    paid: {}, bets: {}, acted: {}, folded: [], price: blind, increment: blind,
    payouts: {}, reveals: {}, last: null,
  });
  for (const id of order) {
    m.hands[id] = draw(m.cards, 2);
    m.bets[id] = m.paid[id] = 0;
  }
  pay(m, small, blind / 2);
  pay(m, big, blind);
  advance(m, big, now);
}

function finish(m, now) {
  const remaining = live(m);
  const ratings = {};
  if (remaining.length === 1) {
    m.payouts[remaining[0]] = total(m.paid);
  } else {
    for (const id of remaining) {
      ratings[id] = bestHand([...m.board, ...m.hands[id]]);
      m.reveals[id] = { cards: m.hands[id].map(face), name: ratings[id].name };
    }
    for (const { id, chips, refund } of settle(after(m.order, m.dealer), m.paid, ratings)) {
      if (refund) m.scores[id] += chips;
      else m.payouts[id] = (m.payouts[id] ?? 0) + chips;
    }
  }
  for (const [id, chips] of Object.entries(m.payouts)) m.scores[id] += chips;
  const left = m.order.filter(id => m.scores[id] > 0);
  m.actor = null;
  m.phase = left.length === 1 ? 'finished' : 'result';
  if (m.phase === 'finished') m.champion = left[0];
  else m.advanceAt = now + 10000;
}

// Skip folded/all-in seats. With no further betting possible, run out the board.
function advance(m, from, now) {
  while (live(m).length > 1) {
    const active = able(m);
    if (active.length === 1) {
      m.price = Math.max(...live(m).map(id => m.bets[id]));
    }
    const actor = after(m.order, from).find(id => active.includes(id)
      && (m.bets[id] < m.price || (active.length > 1 && m.acted[id] == null)));
    if (actor) {
      m.actor = actor;
      return;
    }
    if (m.board.length === 5) break;
    draw(m.cards); // Burn before each street.
    m.board.push(...draw(m.cards, m.board.length ? 1 : 3));
    m.street = ({ 3: 'Flop', 4: 'Turn', 5: 'River' })[m.board.length];
    m.price = 0;
    m.increment = blind;
    m.acted = {};
    for (const id of m.order) m.bets[id] = 0;
    from = m.dealer;
  }
  finish(m, now);
}

function options(m, id) {
  const max = m.bets[id] + m.scores[id];
  // Short all-ins don't reopen betting until the cumulative increase is a full raise.
  const reopened = m.acted[id] == null || m.price - m.acted[id] >= m.increment;
  return {
    call: Math.min(m.price - m.bets[id], m.scores[id]),
    raise: reopened && max > m.price && able(m).length > 1,
    min: Math.min(max, m.price + m.increment), max,
  };
}

function move(m, id, action, now) {
  const legal = options(m, id);
  let text;
  if (action.type === 'fold') {
    m.folded.push(id);
    text = 'folded';
  } else if (action.type === 'call') {
    pay(m, id, legal.call);
    text = legal.call ? 'called ' + legal.call : 'checked';
  } else {
    const to = action.to;
    requireMove(action.type === 'raise' && legal.raise && Number.isInteger(to)
      && to >= legal.min && to <= legal.max, 'Choose a legal bet total.');
    text = (m.price ? 'raised to ' : 'bet ') + to;
    pay(m, id, to - m.bets[id]);
    m.increment = Math.max(m.increment, to - m.price);
    m.price = to;
  }
  m.last = { id, text };
  m.acted[id] = m.price;
  advance(m, id, now);
}

function view(m, id) {
  const { round, turn, phase, street, dealer, small, big, actor, folded, bets,
    price, payouts, reveals, champion, last } = m;
  return {
    round, turn, phase, street, dealer, small, big, actor, folded, bets, price,
    payouts, reveals, champion, last, pot: total(m.paid),
    board: m.board.map(face), hand: (m.hands[id] ?? []).map(face),
    options: actor === id ? options(m, id) : null,
  };
}

export const holdem = {
  start(room, round, previous) {
    const scores = {};
    for (const { id } of room.players) {
      const refund = previous?.phase === 'play' ? previous.paid[id] ?? 0 : 0;
      scores[id] = (previous?.scores[id] ?? stack) + refund;
    }
    room.match = { round: round - 1, scores, dealer: previous?.dealer, hands: {}, board: [],
      bets: {}, folded: [], paid: {}, reveals: {}, payouts: {}, turn: crypto.randomUUID() };
    next(room.match, room.players);
  },
  next, move, view,
};
