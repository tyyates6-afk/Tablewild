import { deck, discard, draw, shuffled } from './deck.js';
import { face } from './poker-hands.js';
import { requireMove } from './validation.js';
import { seated, publicTurn, finish } from './seats.js';

const pack = () => deck(Array.from({ length: 52 }, (_, i) => i));
const show = card => ({ card, ...face(card) });
const colors = ['red', 'yellow', 'green', 'blue'];
const ranks = ['Skip', 'Reverse', 'Draw Two'];
function colorFace(card) {
  const index = card - 52;
  if (index >= 100) return { card, rank: index < 104 ? 'Wild' : 'Wild Draw Four', color: 'wild' };
  const offset = index % 25;
  const rank = offset === 0 ? 0 : Math.ceil(offset / 2);
  return { card, rank: rank < 10 ? String(rank) : ranks[rank - 10], color: colors[Math.floor(index / 25)] };
}
const fits = (m, card) => face(card).rank === '8' || face(card).rank === face(m.top).rank || face(card).suit === m.suit;
function colorFits(m, card, hand) {
  const { color, rank } = colorFace(card);
  if (rank === 'Wild Draw Four') return !hand.some(c => colorFace(c).color === m.suit);
  return color === 'wild' || color === m.suit || rank === colorFace(m.top).rank;
}
const available = m => m.cards.stock.length + m.cards.discard.length;

export const eights = {
  start(room) {
    const m = seated(room);
    m.colorDeck = Boolean(room.powerups);
    m.cards = m.colorDeck ? deck(Array.from({ length: 108 }, (_, i) => i + 52)) : pack();
    m.actor = m.order[0];
    m.powerups = room.powerups;
    m.direction = 1;
    m.passes = 0;
    const index = m.cards.stock.findIndex(c => m.colorDeck ? /^\d$/.test(colorFace(c).rank) : face(c).rank !== '8');
    [m.top] = m.cards.stock.splice(index, 1);
    m.suit = m.colorDeck ? colorFace(m.top).color : face(m.top).suit;
    for (const id of m.order) m.hands[id] = draw(m.cards, m.colorDeck || m.order.length === 2 ? 7 : 5);
  },
  move(m, id, action) {
    const hand = m.hands[id];
    const playable = card => m.colorDeck ? colorFits(m, card, hand) : fits(m, card);
    let steps = 1;
    const next = distance => m.order[(m.order.indexOf(id) + distance * m.direction + m.order.length) % m.order.length];
    if (action.type === 'draw') {
      requireMove(!hand.some(playable), 'Play a matching card.');
      const before = hand.length;
      while (available(m) && !hand.some(playable)) {
        hand.push(...draw(m.cards));
        if (m.colorDeck) break;
      }
      const count = hand.length - before;
      m.last = { id, text: count ? 'drew ' + count : 'passed' };
      if (hand.some(playable)) return;
      m.passes = m.colorDeck && count ? 0 : m.passes + 1;
      if (m.passes >= m.order.length) {
        const fewest = Math.min(...m.order.map(p => m.hands[p].length));
        return finish(m, m.order.filter(p => m.hands[p].length === fewest));
      }
    } else {
      const { card, suit } = action;
      requireMove(action.type === 'play' && hand.includes(card) && playable(card), m.colorDeck ? 'Choose a playable color or symbol.' : 'Match the rank or suit.');
      const { rank, color, suit: printedSuit } = m.colorDeck ? colorFace(card) : face(card);
      const wild = m.colorDeck ? color === 'wild' : rank === '8';
      requireMove(!wild || (m.colorDeck ? colors : [...'♣♦♥♠']).includes(suit), m.colorDeck ? 'Choose a color.' : 'Choose a suit.');
      hand.splice(hand.indexOf(card),1);
      discard(m.cards,[m.top]);
      m.top = card;
      m.suit = wild ? suit : color ?? printedSuit;
      m.passes = 0;
      m.last = { id, text: m.colorDeck ? 'played ' + rank + ' · ' + m.suit : wild ? 'chose ' + suit : 'played ' + rank + m.suit };
      if (m.colorDeck) {
        if (rank === 'Reverse') {
          m.direction *= -1;
          if (m.order.length === 2) steps = 2;
        }
        if (rank === 'Skip') steps = 2;
        if (rank === 'Draw Two' || rank === 'Wild Draw Four') {
          const count = Math.min(rank === 'Draw Two' ? 2 : 4, available(m));
          m.hands[next(1)].push(...draw(m.cards, count));
          steps = 2;
        }
      }
      if (!hand.length) return finish(m,[id]);
      if (m.powerups && !m.colorDeck) {
        if (rank === 'Q') {
          m.direction *= -1;
          m.last.text += ' · Reversed';
        }
        if (rank === 'J') {
          steps = 2;
          m.last.text += ' · Skip';
        }
        if (rank === '2') {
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
    const cards = m.hands[id] || [];
    const hand = cards.map(c => m.colorDeck
      ? { ...colorFace(c), playable: colorFits(m, c, cards) }
      : { ...show(c), playable: fits(m,c) });
    return { ...publicTurn(m), hand, colorDeck: m.colorDeck, top: m.colorDeck ? colorFace(m.top) : face(m.top), suit: m.suit, last: m.last,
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
