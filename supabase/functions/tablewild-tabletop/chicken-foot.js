import { shuffled } from './deck.js';
import { clockwise, finish, publicTurn, seated } from './seats.js';
import { requireMove } from './validation.js';

const maxPip = 12;
const rackSize = 7;
const tiles = [];
for (let a = 0; a <= maxPip; a++) {
  for (let b = a; b <= maxPip; b++) tiles.push({ id: tiles.length, a, b });
}
const tileIds = tiles.map(tile => tile.id);
const doubles = tiles.filter(tile => tile.a === tile.b);

function attach(m, id, tile, end) {
  const face = tiles[tile];
  const a = end?.pip ?? face.a;
  const b = a === face.a ? face.b : face.a;
  const branches = end ? (a === b ? 3 : 1) : 4;
  m.hands[id].splice(m.hands[id].indexOf(tile), 1);
  m.board.push({ tile, a, b, end: end?.id ?? null });
  if (end) m.ends.splice(m.ends.indexOf(end), 1);
  for (let slot = 0; slot < branches; slot++) {
    m.ends.push({ id: `${tile}:${slot}`, tile, slot, pip: b });
  }
  if (branches > 1) m.forced = { tile, remaining: branches, pip: b };
  else if (m.forced && --m.forced.remaining === 0) m.forced = null;
  m.last = { id, text: end ? `played ${a}–${b}${a === b ? ' · Chicken foot!' : ''}.` : `opened with double ${a}.` };
}

function deal(m) {
  const opener = maxPip + 1 - m.round;
  const openingTile = doubles[opener].id;
  const partialCycle = tiles.length % m.order.length;
  let stock;
  // The pile is drawn from the end. A required double in the short tail would
  // leave unequal racks, so condition the shuffle on a full final draw cycle.
  do stock = shuffled(tileIds);
  while (stock.indexOf(openingTile) < partialCycle);

  Object.assign(m, {
    stock, opener, board: [], ends: [], forced: null, passes: 0, drawn: null,
    openingCycles: 0, phase: 'play', turn: crypto.randomUUID(), advanceAt: null,
  });
  for (const id of m.order) m.hands[id] = [];
  for (let i = 0; i < rackSize; i++) {
    for (const id of m.order) m.hands[id].push(stock.pop());
  }
  let owner = m.order.find(id => m.hands[id].includes(openingTile));
  while (!owner) {
    m.openingCycles++;
    for (const id of m.order) {
      const tile = stock.pop();
      m.hands[id].push(tile);
      if (tile === openingTile) owner = id;
    }
  }
  attach(m, owner, openingTile, null);
  m.actor = clockwise(m, owner, () => true);
}

function legalPlacements(m, id) {
  const ends = m.forced ? m.ends.filter(end => end.tile === m.forced.tile) : m.ends;
  const hand = m.drawn === null ? m.hands[id] : [m.drawn];
  return Object.fromEntries(hand.flatMap(tile => {
    const { a, b } = tiles[tile];
    const matches = ends.filter(end => end.pip === a || end.pip === b).map(end => end.id);
    return matches.length ? [[tile, matches]] : [];
  }));
}

function settle(m, reason, winner, now) {
  const points = {};
  for (const id of m.order) {
    points[id] = m.hands[id].reduce((total, tile) => total + (tile === 0 ? 50 : tiles[tile].a + tiles[tile].b), 0);
    m.scores[id] += points[id];
  }
  m.ledger.push({ opener: m.opener, reason, winner, points });
  if (m.opener === 0) {
    const low = Math.min(...Object.values(m.scores));
    finish(m, m.order.filter(id => m.scores[id] === low));
  } else {
    Object.assign(m, { phase: 'result', actor: null, advanceAt: now + 10000 });
  }
}

function advance(m, id, now) {
  m.drawn = null;
  if (m.passes === m.order.length) settle(m, 'blocked', null, now);
  else m.actor = clockwise(m, id, () => true);
}

function move(m, id, action, now) {
  requireMove(m.phase === 'play' && m.actor === id, 'Wait for your turn.');
  const legal = legalPlacements(m, id);
  if (action.type === 'play') {
    const { tile, end } = action;
    requireMove(Number.isInteger(tile) && legal[tile]?.includes(end), 'Choose a domino and a matching open end.');
    attach(m, id, tile, m.ends.find(branch => branch.id === end));
    m.passes = 0;
    if (!m.hands[id].length) settle(m, 'empty', id, now);
    else advance(m, id, now);
    return;
  }
  requireMove(action.type === 'draw' || action.type === 'pass', 'Choose Play, Draw, or Pass.');
  requireMove(!Object.keys(legal).length, 'Play a matching domino.');
  if (action.type === 'draw') {
    requireMove(m.stock.length, 'The chicken yard is empty.');
    m.drawn = m.stock.pop();
    m.hands[id].push(m.drawn);
    m.last = { id, text: 'drew a domino.' };
    if (Object.keys(legalPlacements(m, id)).length) return;
    if (!m.stock.length) m.passes++;
  } else {
    requireMove(!m.stock.length, 'Draw from the chicken yard first.');
    m.passes++;
    m.last = { id, text: 'passed.' };
  }
  advance(m, id, now);
}

function view(m, id) {
  const { opener, openingCycles, board, ends, forced, scores, ledger, last, winners } = m;
  const acting = m.phase === 'play' && m.actor === id;
  const legal = acting ? legalPlacements(m, id) : {};
  const stuck = acting && !Object.keys(legal).length;
  return {
    ...publicTurn(m), opener, openingCycles, board, ends, forced, scores, ledger, last, winners,
    yard: m.stock.length,
    counts: Object.fromEntries(m.order.map(p => [p, m.hands[p].length])),
    hand: [...(m.hands[id] ?? [])].sort((a, b) => a - b).map(tile => ({ ...tiles[tile] })),
    legal, canDraw: stuck && m.stock.length > 0, canPass: stuck && !m.stock.length,
    drawn: acting ? m.drawn : null,
  };
}

export const chickenFoot = {
  start(room) {
    const m = seated(room, room.players.slice(0, 8));
    m.ledger = [];
    deal(m);
  },
  move,
  view,
  next(m) {
    if (m.phase !== 'result') return;
    m.round++;
    deal(m);
  },
};
