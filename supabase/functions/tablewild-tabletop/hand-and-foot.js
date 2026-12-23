import { deck, draw, shuffled } from './deck.js';
import { face } from './poker-hands.js';
import { clockwise, finish, publicTurn, seated } from './seats.js';
import { requireMove } from './validation.js';
import { handAndFootCapacity } from './catalog.js';

const standardPackSize = 52;
const cardsPerPile = 11;
const cardsPerSeat = 2 * cardsPerPile;
const estimateBonus = 50;
const winningScore = 10000;
const jokerCount = 2;
const packSize = standardPackSize + jokerCount;
const rankPoints = {
  Joker: 50, A: 20, K: 10, Q: 10, J: 10, 10: 10, 9: 10, 8: 10,
  7: 5, 6: 5, 5: 5, 4: 5, 2: 20,
};

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function handAndFootCardFace(cardId) {
  requireMove(isCount(cardId), 'Use a valid card ID.');
  const packIndex = cardId % packSize;
  return packIndex >= standardPackSize ? { rank: 'Joker', suit: null } : face(packIndex);
}

export function handAndFootDeckCount(playerCount) {
  return Math.max(7, playerCount + 1);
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
  if (score <= 3000) return 50;
  if (score <= 5000) return 90;
  if (score <= 7000) return 120;
  return 150;
}

export function handAndFootBookPoints({ clean, dirty }) {
  requireMove(isCount(clean) && isCount(dirty), 'Use whole-number book counts.');
  return clean * 500 + dirty * 300;
}

export function meetsHandAndFootBookRequirement({ clean, dirty }) {
  requireMove(isCount(clean) && isCount(dirty), 'Use whole-number book counts.');
  return clean >= 2 && dirty >= 2;
}

export function handAndFootMatchOutcome(teamScores) {
  requireMove(Array.isArray(teamScores) && teamScores.length === 2
    && Number.isSafeInteger(teamScores[0]) && Number.isSafeInteger(teamScores[1]), 'Use two whole-number team scores.');
  const qualifyingTeams = [0, 1].filter(index => teamScores[index] >= winningScore);
  const tie = qualifyingTeams.length === 2 && teamScores[0] === teamScores[1];
  const winner = qualifyingTeams.length < 2 ? qualifyingTeams[0] ?? null
    : tie ? null : teamScores[0] > teamScores[1] ? 0 : 1;
  return { qualifyingTeams, winner, tie };
}

function privateStack() {
  const random = crypto.getRandomValues(new Uint8Array(50));
  const size = 37 + random[0] % 12;
  const scale = 0.94 + random[1] / 255 * 0.12;
  const boundaries = [0];
  for (let i = 0; i < size; i++) {
    const thickness = (3.5 + random[i + 2] / 255) * scale;
    boundaries.push(boundaries.at(-1) + thickness);
  }
  return boundaries;
}

function dealSeat(match, id) {
  match.hands[id] = draw(match.pile, cardsPerPile);
  match.feet[id] = draw(match.pile, cardsPerPile);
}

function start(room, teams, settings) {
  const order = room.players.map(({ id }) => id);
  requireMove(order.length >= 2 && order.length <= handAndFootCapacity && order.length % 2 === 0,
    'Hand and Foot needs an even number of players from two to ' + handAndFootCapacity + '.');
  requireMove(Array.isArray(teams) && teams.length === 2
    && teams.every(team => Array.isArray(team) && team.length === order.length / 2),
    'Assign players to two equal teams.');
  const assigned = new Set(teams.flat());
  requireMove(assigned.size === order.length && [...assigned].every(id => order.includes(id)),
    'Assign every seated player to exactly one team.');
  const { estimate = true, negativeScores = false } = settings ?? {};
  requireMove(typeof estimate === 'boolean' && typeof negativeScores === 'boolean', 'Choose valid match settings.');
  const m = seated(room);
  m.teams = teams.map(team => [...team]);
  m.teamScores = [0, 0];
  m.deckCount = handAndFootDeckCount(order.length);
  m.settings = { estimate, negativeScores };
  m.first = m.order[0];
  m.result = null;
  setupRound(m);
  return m;
}

function setupRound(m) {
  const empty = () => Object.fromEntries(m.order.map(id => [id, []]));
  Object.assign(m, {
    phase: 'setup', actor: null, step: null, turn: crypto.randomUUID(),
    opened: [false, false], melds: [[], []],
    pile: deck(Array.from({ length: m.deckCount * packSize }, (_, id) => id)), stocks: [],
    hands: empty(), feet: empty(), cuts: {}, bonuses: [0, 0], onFoot: [],
    stacks: m.settings.estimate ? Object.fromEntries(m.order.map(id => [id, privateStack()])) : null,
  });
  if (!m.stacks) {
    for (const id of m.order) dealSeat(m, id);
    beginPlay(m);
  }
}

function splitStock(m, cards) {
  m.stocks = [[], []];
  cards.forEach((card, index) => m.stocks[index % 2].push(card));
}

function beginPlay(m) {
  splitStock(m, m.pile.stock.splice(0));
  m.phase = 'play';
  beginTurn(m, m.first);
}

function confirmCut(m, id, action) {
  requireMove(m.phase === 'setup' && m.order.includes(id) && m.stacks && Object.hasOwn(m.stacks, id),
    'This seat has no stack left to cut.');
  requireMove(action.type === 'hand-foot-cut' && action.turn === m.turn
    && Number.isInteger(action.cut) && action.cut >= 0 && action.cut <= 1000, 'Choose a valid cut line.');
  const boundaries = m.stacks[id];
  const line = boundaries.at(-1) * action.cut / 1000;
  const count = boundaries.reduce((closest, edge, index) =>
    Math.abs(edge - line) < Math.abs(boundaries[closest] - line) ? index : closest, 0);
  const bonus = count === cardsPerSeat ? estimateBonus : 0;
  m.cuts[id] = { count, bonus };
  m.bonuses[teamOf(m, id)] += bonus;
  delete m.stacks[id];
  dealSeat(m, id);
  if (!Object.keys(m.stacks).length) beginPlay(m);
}

const teamOf = (m, id) => m.teams.findIndex(team => team.includes(id));
const values = cards => handAndFootCardPoints(cards.map(handAndFootCardFace));

function bookCounts(melds) {
  const books = { clean: 0, dirty: 0 };
  for (const meld of melds) {
    if (meld.cards.length !== 7) continue;
    const dirty = meld.cards.some(card => isHandAndFootWild(handAndFootCardFace(card)));
    books[dirty ? 'dirty' : 'clean']++;
  }
  return books;
}

function validatedMeld(cards) {
  requireMove(cards.length >= 3 && cards.length <= 7, 'Melds contain three to seven cards.');
  const faces = cards.map(handAndFootCardFace);
  const naturals = faces.filter(card => !isHandAndFootWild(card));
  const rank = naturals[0]?.rank;
  requireMove(rank && rank !== '3' && naturals.every(card => card.rank === rank)
    && naturals.length > faces.length - naturals.length,
  'Use one natural rank other than threes, with more naturals than wilds.');
  return { rank, cards };
}

function planMelds(m, id, groups, top) {
  requireMove(Array.isArray(groups) && groups.length > 0, 'Choose at least one meld.');
  const team = teamOf(m, id);
  const melds = [...m.melds[team]];
  const available = new Set(m.hands[id]);
  if (top !== undefined) available.add(top);
  const used = [];
  for (const group of groups) {
    requireMove(Array.isArray(group?.cards) && group.cards.length > 0, 'Choose cards for every meld.');
    for (const card of group.cards) {
      requireMove(available.delete(card), 'Use each available card only once.');
      used.push(card);
    }
    if (group.meld === undefined) melds.push(validatedMeld([...group.cards]));
    else {
      const index = group.meld;
      requireMove(Number.isInteger(index) && index >= 0 && index < m.melds[team].length, 'Choose an existing team meld.');
      melds[index] = validatedMeld([...melds[index].cards, ...group.cards]);
    }
  }
  if (!m.opened[team]) {
    const minimum = handAndFootOpeningMinimum(m.teamScores[team]);
    requireMove(values(used) >= minimum, 'Your opening melds must total at least ' + minimum + ' points.');
  }
  const hand = m.hands[id].filter(card => available.has(card));
  return { team, melds, hand, used };
}

function canPickup(m, id) {
  const team = teamOf(m, id);
  if (m.pile.discard.length < 5 || !m.opened[team]) return false;
  const { rank } = handAndFootCardFace(m.pile.discard.at(-1));
  if (rank === '3' || rank === '2' || rank === 'Joker') return false;
  if (m.melds[team].some(meld => meld.rank === rank && meld.cards.length < 7)) return true;
  const hand = m.hands[id].map(handAndFootCardFace);
  const naturals = hand.filter(card => card.rank === rank).length;
  return naturals >= 2 || (naturals === 1 && hand.some(isHandAndFootWild));
}

function pickupFoot(m, id) {
  m.hands[id] = m.feet[id];
  m.feet[id] = [];
  m.onFoot.push(id);
}

function recycle(m) {
  const cards = shuffled([...m.stocks.flat(), ...m.pile.discard]);
  m.pile.discard = [];
  if (cards.length < 3) m.stocks = [cards, []];
  else splitStock(m, cards);
}

function beginTurn(m, id) {
  m.actor = id;
  m.step = 'draw';
  if (!m.hands[id].length && m.feet[id].length) pickupFoot(m, id);
  if (m.stocks.every(stock => stock.length === 1)) {
    m.stocks = [m.stocks.flat(), []];
  }
  if (m.stocks.some(stock => stock.length >= 2) || canPickup(m, id)) return;
  recycle(m);
  if (!m.stocks.some(stock => stock.length >= 2)) scoreRound(m, null);
}

function scoreRound(m, out) {
  const scores = m.teams.map((team, index) => {
    const melds = m.melds[index];
    const meldPoints = values(melds.flatMap(meld => meld.cards));
    const bookPoints = handAndFootBookPoints(bookCounts(melds));
    const penalty = team.flatMap(id => [...m.hands[id], ...m.feet[id]])
      .reduce((sum, id) => sum + Math.abs(handAndFootCardValue(handAndFootCardFace(id))), 0);
    const bonus = m.bonuses[index];
    const change = meldPoints + bookPoints + bonus - penalty;
    const total = m.teamScores[index] + change;
    return { meldPoints, bookPoints, penalty, bonus, change, total: m.settings.negativeScores ? total : Math.max(0, total) };
  });
  m.teamScores = scores.map(score => score.total);
  m.teams.forEach((team, index) => team.forEach(id => { m.scores[id] = m.teamScores[index]; }));
  const outcome = handAndFootMatchOutcome(m.teamScores);
  m.result = { out, round: m.round, scores, winner: outcome.winner, tie: outcome.tie };
  m.step = null;
  if (outcome.qualifyingTeams.length) finish(m, outcome.tie ? m.order : m.teams[outcome.winner]);
  else Object.assign(m, { phase: 'result', actor: null });
}

function drawTurn(m, id, action) {
  if (action.type === 'hand-foot-stock') {
    const index = action.stock;
    requireMove(Number.isInteger(index) && m.stocks[index]?.length >= 2, 'Choose a stock pile with two cards.');
    m.hands[id].push(...m.stocks[index].splice(-2));
  } else {
    requireMove(action.type === 'hand-foot-pickup' && canPickup(m, id), 'The middle pile cannot be picked up.');
    const top = m.pile.discard.at(-1);
    const plan = planMelds(m, id, [action.group], top);
    requireMove(plan.used.includes(top), 'Play the top discard immediately.');
    const picked = m.pile.discard.splice(-5);
    picked.pop();
    m.hands[id] = [...plan.hand, ...picked];
    m.melds[plan.team] = plan.melds;
  }
  m.step = 'meld';
}

function meldTurn(m, id, groups) {
  const plan = planMelds(m, id, groups);
  const empty = plan.hand.length === 0;
  const goingOut = empty && !m.feet[id].length;
  requireMove(!goingOut || meetsHandAndFootBookRequirement(bookCounts(plan.melds)),
    'Your team needs two clean and two dirty books before you can go out.');
  m.melds[plan.team] = plan.melds;
  m.opened[plan.team] = true;
  m.hands[id] = plan.hand;
  if (goingOut) scoreRound(m, id);
  else if (empty) pickupFoot(m, id);
}

function discardTurn(m, id, card) {
  requireMove(m.hands[id].includes(card), 'Choose a card from your hand to discard.');
  const goingOut = m.hands[id].length === 1 && !m.feet[id].length;
  requireMove(!goingOut || meetsHandAndFootBookRequirement(bookCounts(m.melds[teamOf(m, id)])),
    'Your team needs two clean and two dirty books before you can go out.');
  m.hands[id] = m.hands[id].filter(id => id !== card);
  m.pile.discard.push(card);
  if (isHandAndFootWild(handAndFootCardFace(card))) recycle(m);
  if (goingOut) scoreRound(m, id);
  else beginTurn(m, clockwise(m, id, () => true));
}

function move(m, id, action, _now, { host = m.order[0] } = {}) {
  requireMove(action.turn === m.turn, 'That turn has ended.');
  if (m.phase === 'result') {
    requireMove(action.type === 'hand-foot-next' && host === id, 'The host starts the next round.');
    m.round++;
    m.first = clockwise(m, m.first, () => true);
    setupRound(m);
    return;
  }
  if (m.phase === 'setup') return confirmCut(m, id, action);
  requireMove(m.phase === 'play' && m.actor === id, 'Wait for your turn.');
  if (m.step === 'draw') drawTurn(m, id, action);
  else if (action.type === 'hand-foot-meld') meldTurn(m, id, action.groups);
  else {
    requireMove(action.type === 'hand-foot-discard', 'Meld cards or discard one to end the turn.');
    discardTurn(m, id, action.card);
  }
  m.turn = crypto.randomUUID();
}

function view(m, id) {
  const turn = publicTurn(m);
  const hand = m.order.includes(id) ? m.hands[id] : [];
  const stack = m.stacks?.[id];
  return {
    ...turn,
    order: [...turn.order],
    teams: m.teams.map(team => [...team]),
    teamScores: [...m.teamScores],
    deckCount: m.deckCount,
    jokersPerDeck: jokerCount,
    stockCount: m.pile.stock.length + m.stocks.reduce((sum, stock) => sum + stock.length, 0),
    stocks: m.stocks.map(stock => stock.length),
    discard: m.pile.discard.length ? { id: m.pile.discard.at(-1), ...handAndFootCardFace(m.pile.discard.at(-1)) } : null,
    discardCount: m.pile.discard.length,
    canPickup: m.phase === 'play' && m.step === 'draw' && m.actor === id && canPickup(m, id),
    step: m.step,
    opened: [...m.opened],
    openingMinimums: m.teamScores.map(handAndFootOpeningMinimum),
    melds: m.melds.map(melds => melds.map(({ rank, cards }) => ({ rank, cards: cards.map(handAndFootCardFace) }))),
    books: m.melds.map(bookCounts),
    bonuses: [...m.bonuses],
    negativeScores: m.settings.negativeScores,
    result: m.phase === 'result' || m.phase === 'finished' ? m.result : null,
    onFoot: m.onFoot.includes(id),
    counts: Object.fromEntries(m.order.map(seat => [seat, { hand: m.hands[seat].length, foot: m.feet[seat].length }])),
    hand: hand.map(cardId => ({ id: cardId, ...handAndFootCardFace(cardId) })),
    estimateEnabled: Boolean(m.stacks),
    estimate: stack ? { height: Math.round(stack.at(-1)) } : null,
    cut: m.cuts?.[id] ? { ...m.cuts[id] } : null,
    legalActions: stack ? ['hand-foot-cut'] : [],
  };
}

export const handAndFoot = { start, move, view, simultaneous: true };
