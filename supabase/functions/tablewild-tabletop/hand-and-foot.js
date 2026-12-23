import { deck, draw } from './deck.js';
import { face } from './poker-hands.js';
import { publicTurn, seated } from './seats.js';
import { requireMove } from './validation.js';

const standardPackSize = 52;
const cardsPerPile = 11;
const winningScore = 10000;
const maxCardCount = 65536 / Uint32Array.BYTES_PER_ELEMENT;
const rankPoints = {
  Joker: 50, A: 20, K: 10, Q: 10, J: 10, 10: 10, 9: 10, 8: 10,
  7: 5, 6: 5, 5: 5, 4: 5, 2: 20,
};

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

// Each pack has 52 ordinary cards followed by the configured number of jokers.
export function handAndFootCardFace(cardId, jokersPerDeck) {
  requireMove(isCount(cardId) && isCount(jokersPerDeck), 'Use a valid card ID and joker count.');
  const packIndex = cardId % (standardPackSize + jokersPerDeck);
  return packIndex >= standardPackSize ? { rank: 'Joker', suit: null } : face(packIndex);
}

export function isHandAndFootWild({ rank }) {
  return rank === '2' || rank === 'Joker';
}

export function handAndFootCardValue({ rank, suit }) {
  if (rank === '3') {
    requireMove(['♣', '♦', '♥', '♠'].includes(suit), 'Use a valid suit for a three.');
    return suit === '♦' || suit === '♥' ? -100 : -10;
  }
  requireMove(typeof rank === 'string' && Object.hasOwn(rankPoints, rank), 'Use a valid card rank.');
  return rankPoints[rank];
}

export function handAndFootCardPoints(cards) {
  return cards.reduce((points, card) => points + handAndFootCardValue(card), 0);
}

export function handAndFootOpeningMinimum(score) {
  requireMove(Number.isSafeInteger(score), 'Use a whole-number team score.');
  if (score < 0 || score > winningScore) return null;
  if (score <= 3000) return 50;
  if (score <= 5000) return 90;
  if (score <= 7000) return 120;
  return 150;
}

// These helpers accept completed book counts from the eventual meld rules.
export function handAndFootBookPoints({ clean, dirty }) {
  requireMove(isCount(clean) && isCount(dirty), 'Use whole-number book counts.');
  return clean * 500 + dirty * 300;
}

export function meetsHandAndFootBookRequirement({ clean, dirty }) {
  requireMove(isCount(clean) && isCount(dirty), 'Use whole-number book counts.');
  return clean >= 2 && dirty >= 2;
}

// Call after round scores have been tallied. A dual-threshold result needs a ruling.
export function handAndFootMatchOutcome(teamScores) {
  requireMove(Array.isArray(teamScores) && teamScores.length === 2
    && Number.isSafeInteger(teamScores[0]) && Number.isSafeInteger(teamScores[1]), 'Use two whole-number team scores.');
  const qualifyingTeams = [0, 1].filter(index => teamScores[index] >= winningScore);
  return { qualifyingTeams, winner: qualifyingTeams.length === 1 ? qualifyingTeams[0] : null };
}

function start(room, teams, { deckCount, jokersPerDeck } = {}) {
  const order = room.players.map(({ id }) => id);
  requireMove(order.length >= 2 && order.length <= 10 && order.length % 2 === 0,
    'Hand and Foot needs an even number of players from two to ten.');
  requireMove(Array.isArray(teams) && teams.length === 2
    && teams.every(team => Array.isArray(team) && team.length === order.length / 2),
    'Assign players to two equal teams.');
  const assigned = new Set(teams.flat());
  requireMove(assigned.size === order.length && [...assigned].every(id => order.includes(id)),
    'Assign every seated player to exactly one team.');
  requireMove(isCount(deckCount) && deckCount > 0 && isCount(jokersPerDeck),
    'Choose the deck count and the number of jokers per deck.');

  const cardCount = deckCount * (standardPackSize + jokersPerDeck);
  requireMove(cardCount <= maxCardCount, 'The configured deck contains too many cards to shuffle at once.');
  requireMove(cardCount >= 2 * cardsPerPile * order.length, 'The configured deck has too few cards to deal.');
  const pile = deck(Array.from({ length: cardCount }, (_, id) => id));
  const m = seated(room);
  m.phase = 'setup';
  m.teams = teams.map(team => [...team]);
  m.teamScores = [0, 0];
  m.deckCount = deckCount;
  m.jokersPerDeck = jokersPerDeck;
  m.pile = pile;
  for (const id of m.order) m.hands[id] = draw(pile, cardsPerPile);
  m.feet = Object.fromEntries(m.order.map(id => [id, draw(pile, cardsPerPile)]));
  return m;
}

function view(m, id) {
  const turn = publicTurn(m);
  const hand = m.order.includes(id) ? m.hands[id] : [];
  return {
    ...turn,
    order: [...turn.order],
    teams: m.teams.map(team => [...team]),
    teamScores: [...m.teamScores],
    deckCount: m.deckCount,
    jokersPerDeck: m.jokersPerDeck,
    stockCount: m.pile.stock.length,
    counts: Object.fromEntries(m.order.map(seat => [seat, { hand: m.hands[seat].length, foot: m.feet[seat].length }])),
    hand: hand.map(cardId => ({ id: cardId, ...handAndFootCardFace(cardId, m.jokersPerDeck) })),
    legalActions: [],
  };
}

export const handAndFoot = { start, view };
