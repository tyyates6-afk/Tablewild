import { deck, discard, draw, shuffled } from './deck.js';
import { face } from './poker-hands.js';
import { requireMove } from './validation.js';
import { seated, publicTurn, finish } from './seats.js';

const pack = () => deck(Array.from({ length: 52 }, (_, i) => i));
const show = card => ({ card, ...face(card) });
const fits = (m, card) => face(card).rank === '8' || face(card).rank === face(m.top).rank || face(card).suit === m.suit;
const available = m => m.cards.stock.length + m.cards.discard.length;

export const eights = {
  start(room) {
    const m = seated(room);
    m.cards = pack();
    m.actor = m.order[0];
    m.powerups = room.powerups;
    m.direction = 1;
    m.passes = 0;
    const index = m.cards.stock.findIndex(c => face(c).rank !== '8');
    [m.top] = m.cards.stock.splice(index, 1);
    m.suit = face(m.top).suit;
    for (const id of m.order) m.hands[id] = draw(m.cards, m.order.length === 2 ? 7 : 5);
  },
  move(m, id, action) {
    const hand = m.hands[id];
    let steps = 1;
    const next = distance => m.order[(m.order.indexOf(id) + distance * m.direction + m.order.length) % m.order.length];
    if (action.type === 'draw') {
      requireMove(!hand.some(c => fits(m,c)), 'Play a matching card.');
      const before = hand.length;
      while (available(m) && !hand.some(c => fits(m,c))) hand.push(...draw(m.cards));
      const count = hand.length - before;
      m.last = { id, text: count ? 'drew ' + count : 'passed' };
      if (hand.some(c => fits(m,c))) return;
      if (++m.passes >= m.order.length) {
        const fewest = Math.min(...m.order.map(p => m.hands[p].length));
        return finish(m, m.order.filter(p => m.hands[p].length === fewest));
      }
    } else {
      const { card, suit } = action;
      requireMove(action.type === 'play' && hand.includes(card) && fits(m, card), 'Match the rank or suit.');
      const wild = face(card).rank === '8';
      requireMove(!wild || [...'♣♦♥♠'].includes(suit), 'Choose a suit.');
      hand.splice(hand.indexOf(card),1);
      discard(m.cards,[m.top]);
      m.top = card;
      m.suit = wild ? suit : face(card).suit;
      m.passes = 0;
      m.last = { id, text: wild ? 'chose ' + suit : 'played ' + face(card).rank + m.suit };
      if (!hand.length) return finish(m,[id]);
      if (m.powerups) {
        if (face(card).rank === 'Q') {
          m.direction *= -1;
          m.last.text += ' · Reversed';
        }
        if (face(card).rank === 'J') {
          steps = 2;
          m.last.text += ' · Skip';
        }
        if (face(card).rank === '2') {
          const count = Math.min(2, available(m));
          m.hands[next(1)].push(...draw(m.cards, count));
          m.last.text += ' · Draw ' + count;
        }
      }
    }
    m.actor = next(steps);
    m.round++;
  },
  view(m,id) {
    const hand = (m.hands[id] || []).map(c => ({ ...show(c), playable: fits(m,c) }));
    return { ...publicTurn(m), hand, top: face(m.top), suit: m.suit, last: m.last,
      winners: m.winners, available: available(m), direction: m.direction,
      counts: Object.fromEntries(m.order.map(p => [p,m.hands[p].length])) };
  },
};

function deal(m, now) {
  m.cards = pack();
  m.passing = {};
  m.grabbed = [];
  m.raceAt = null;
  m.phase = 'play';
  m.turn = crypto.randomUUID();
  m.advanceAt = now + 13000;
  for (const id of m.order) m.hands[id] = m.active.includes(id) ? draw(m.cards,4) : [];
}

function four(hand) {
  return hand.length === 4 && hand.every(c => c % 13 === hand[0] % 13);
}

function beat(m, now) {
  // The dealer receives from the stock. The last seat feeds the discard pile.
  const outgoing = m.active.map(id => {
    const hand = m.hands[id];
    return hand.splice(hand.indexOf(m.passing[id] ?? hand[0]),1)[0];
  });
  discard(m.cards,[outgoing.pop()]);
  outgoing.unshift(...draw(m.cards));
  m.active.forEach((id,i) => m.hands[id].push(outgoing[i]));
  m.passing = {};
  m.turn = crypto.randomUUID();
  m.advanceAt = now + 10000;
}

function eliminate(m,now) {
  const loser = shuffled(m.active.filter(id => !m.grabbed.includes(id)))[0];
  m.last = { id: loser, text: 'missed a spoon' };
  m.active = m.active.filter(id => id !== loser);
  m.hands[loser] = [];
  if (m.active.length === 1) return finish(m,m.active);
  m.phase = 'result';
  m.advanceAt = now + 4200;
  m.turn = crypto.randomUUID();
}

export const spoons = {
  simultaneous: true,
  start(room, round, previous, now) {
    const m = seated(room);
    m.active = [...m.order];
    deal(m,now);
  },
  next(m, players, now) {
    if (m.phase === 'result') {
      m.round++;
      m.active.push(m.active.shift());
      deal(m,now);
    } else if (m.phase === 'race') eliminate(m,now);
    else beat(m,now);
  },
  move(m,id,action,now) {
    requireMove(m.active.includes(id) && ['play','race'].includes(m.phase), 'Wait for the next game.');
    if (action.type === 'grab') {
      requireMove(!m.raceAt || now >= m.raceAt, 'Wait for the countdown.');
      requireMove(!m.grabbed.includes(id) && (m.grabbed.length || four(m.hands[id])), 'You need four of a kind first.');
      if (!m.grabbed.length) {
        m.phase = 'race';
        m.raceAt = now + 3500;
        m.advanceAt = m.raceAt + 12000;
      }
      m.grabbed.push(id);
      if (m.grabbed.length === m.active.length - 1) eliminate(m,now);
      return;
    }
    requireMove(m.phase === 'play' && action.type === 'pass' && m.passing[id] == null
      && m.hands[id].includes(action.card), 'Choose a card to pass.');
    m.passing[id] = action.card;
    if (m.active.every(p => m.passing[p] != null)) beat(m, now);
  },
  view(m,id) {
    return { ...publicTurn(m), active: m.active, raceAt: m.raceAt, grabbed: m.grabbed, winners: m.winners, last: m.last,
      hand: (m.hands[id] ?? []).map(show), passed: m.passing[id] != null,
      canGrab: m.active.includes(id) && !m.grabbed.includes(id)
        && (m.phase === 'race' || (m.phase === 'play' && four(m.hands[id]))),
    };
  },
};
