import { deck, discard, draw, shuffled } from './deck.js';
import { clockwise, finish, publicTurn, seated } from './seats.js';
import { requireMove } from './validation.js';
import { purrgatoryCards } from './purrgatory-cards.js';

const reactionTime = 15000;
const burialTime = 25000;
const cards = (kind, count) => Array.from({ length: count }, (_, i) => `${kind}-${i}`);
const kindOf = card => card.split('-')[0];
const ghost = (m, id) => Object.hasOwn(m.bound, id);
const rotate = m => { m.turn = crypto.randomUUID(); };
const around = (m, id) => {
  const index = m.order.indexOf(id);
  return m.order.slice(index + 1).concat(m.order.slice(0, index));
};

function start(room) {
  const players = room.players.slice(0, 5);
  const n = players.length;
  requireMove(n >= 2, 'Purrgatory needs at least two players.');
  const m = seated(room, players);
  m.alive = [...m.order];
  m.bound = {};
  m.actor = m.order[0];
  m.event = null;
  m.omen = [];
  m.rift = null;
  m.bury = null;
  const supplies = deck(Object.keys(purrgatoryCards)
    .filter(kind => kind !== 'rift' && kind !== 'ward')
    .flatMap(kind => cards(kind, kind === 'wake' ? n : kind === 'toll' ? n + 1 : n + 2)));
  m.order.forEach((id, i) => { m.hands[id] = [`ward-${i}`, ...draw(supplies, 4)]; });
  m.cards = deck([...supplies.stock, 'ward-extra', ...cards('rift', n - 1)]);
}

function winIfLast(m) {
  if (m.alive.length > 1) return false;
  m.rift = m.bury = null;
  m.omen = [];
  finish(m, [...m.alive]);
  rotate(m);
  return true;
}

function endTurn(m, from) {
  m.rift = m.bury = null;
  m.omen = [];
  if (winIfLast(m)) return;
  m.actor = clockwise(m, from, id => m.alive.includes(id));
  m.phase = 'play';
  m.advanceAt = null;
  m.round++;
  rotate(m);
}

function spend(m, id, card) {
  const hand = m.hands[id];
  hand.splice(hand.indexOf(card), 1);
  discard(m.cards, [card]);
}

function openBurial(m, id, card, from, resume, now) {
  m.rift = null;
  m.bury = { id, card, from, resume };
  m.actor = id;
  m.phase = 'bury';
  m.advanceAt = now + burialTime;
  rotate(m);
}

function buryRift(m, depth) {
  const { id, card, from, resume } = m.bury;
  m.cards.stock.splice(m.cards.stock.length - depth, 0, card);
  m.event = Object.hasOwn(m.hands, id) ? { kind: 'buried', id } : { kind: 'buried' };
  m.bury = null;
  if (!resume) return endTurn(m, from);
  m.phase = 'play';
  m.actor = from;
  m.advanceAt = null;
  rotate(m);
}

function eligible(m) {
  if (!m.rift) return [];
  const { id } = m.rift;
  return [id, ...around(m, id).filter(seat => ghost(m, seat))];
}

function resolveRift(m, now) {
  const { id, card, responses } = m.rift;
  const rescuer = eligible(m).find(seat => responses[seat]);
  if (rescuer) {
    const used = responses[rescuer];
    spend(m, rescuer, used);
    m.event = { kind: 'rescued', id: rescuer, target: id, card: kindOf(used) };
    return openBurial(m, rescuer, card, id, false, now);
  }
  m.bound[id] = card;
  m.alive = m.alive.filter(seat => seat !== id);
  m.event = { kind: 'ghosted', id };
  endTurn(m, id);
}

function drawTurn(m, id, now) {
  // The draw pile contains at least one Rift while two cats live. The discard stays face up.
  requireMove(m.cards.stock.length, 'The draw pile is empty.');
  const [card] = draw(m.cards);
  m.omen = [];
  if (kindOf(card) === 'rift') {
    m.rift = { id, card, responses: {} };
    m.phase = 'rift';
    m.advanceAt = now + reactionTime;
    m.event = { kind: 'rift', id };
    rotate(m);
    return;
  }
  m.hands[id].push(card);
  m.event = { kind: 'drew', id };
  endTurn(m, id);
}

function targetsOf(m, id, kind) {
  if (kind === 'wake') return m.order.filter(seat => ghost(m, seat));
  if (kind === 'snare') return m.alive.filter(seat => seat !== id && m.hands[seat].length);
  return [];
}

function canPlay(m, id, kind) {
  if (kind === 'wake' || kind === 'snare') return targetsOf(m, id, kind).length > 0;
  return ['mirror', 'gale', 'step'].includes(kind);
}

function play(m, id, action, now) {
  const { card, target } = action;
  requireMove(action.type === 'play-card' && m.hands[id].includes(card), 'Choose a card from your hand.');
  const kind = kindOf(card);
  requireMove(canPlay(m, id, kind), 'That card cannot be played now.');
  if (kind === 'wake' || kind === 'snare') {
    requireMove(targetsOf(m, id, kind).includes(target), 'Choose an eligible target.');
  }
  spend(m, id, card);
  m.event = { kind: 'played', id, card: kind };
  if (kind === 'wake') {
    const rift = m.bound[target];
    delete m.bound[target];
    m.alive = m.order.filter(seat => seat === target || m.alive.includes(seat));
    m.omen = [];
    m.event = { kind: 'revived', id, target };
    return openBurial(m, id, rift, id, true, now);
  }
  if (kind === 'step') return endTurn(m, id);
  if (kind === 'mirror') m.omen = m.cards.stock.slice(-3).reverse().map(kindOf);
  if (kind === 'gale') {
    m.cards.stock = shuffled(m.cards.stock);
    m.omen = [];
  }
  if (kind === 'snare') {
    const hand = m.hands[target];
    const [stolen] = shuffled(hand);
    m.hands[id].push(...hand.splice(hand.indexOf(stolen), 1));
    m.event.target = target;
  }
  rotate(m);
}

function move(m, id, action, now) {
  requireMove(Object.hasOwn(m.hands, id) && m.phase !== 'finished', 'You can play in the next game.');
  if (m.phase === 'rift') {
    requireMove(now < m.advanceAt && eligible(m).includes(id) && !Object.hasOwn(m.rift.responses, id),
      'You cannot respond to this Rift now.');
    const kind = id === m.rift.id ? 'ward' : 'toll';
    requireMove(action.type === 'pass-rift' || (action.type === 'rescue-rift'
      && m.hands[id].includes(action.card) && kindOf(action.card) === kind), 'Play an eligible rescue or pass.');
    m.rift.responses[id] = action.type === 'pass-rift' ? null : action.card;
    if (eligible(m).every(seat => Object.hasOwn(m.rift.responses, seat))) resolveRift(m, now);
    return;
  }
  if (m.phase === 'bury') {
    requireMove(now < m.advanceAt && id === m.bury.id && action.type === 'bury-rift'
      && Number.isInteger(action.depth) && action.depth >= 0 && action.depth <= m.cards.stock.length,
    'Choose a valid slot to bury the Rift.');
    return buryRift(m, action.depth);
  }
  requireMove(m.phase === 'play' && id === m.actor && m.alive.includes(id), 'Wait for your turn.');
  if (action.type === 'draw') return drawTurn(m, id, now);
  return play(m, id, action, now);
}

function next(m, _players, now) {
  if (m.advanceAt == null || now < m.advanceAt) return;
  if (m.phase === 'rift') resolveRift(m, now);
  if (m.phase === 'bury' && now >= m.advanceAt) {
    const [depth] = shuffled(Array.from({ length: m.cards.stock.length + 1 }, (_, i) => i));
    buryRift(m, depth);
  }
}

function leave(m, id, now) {
  if (!Object.hasOwn(m.hands, id) || m.phase === 'finished') return;
  delete m.hands[id];
  delete m.bound[id];
  m.alive = m.alive.filter(seat => seat !== id);
  if (m.event?.id === id || m.event?.target === id) m.event = null;
  if (winIfLast(m)) return;
  if (m.phase === 'rift') {
    if (m.rift.id === id) {
      m.event = null;
      return endTurn(m, id);
    }
    delete m.rift.responses[id];
    if (eligible(m).every(seat => Object.hasOwn(m.rift.responses, seat))) resolveRift(m, now);
    return;
  }
  if (m.phase === 'bury' && m.bury.id === id) {
    m.bury.resume = false;
    m.advanceAt = now;
    return next(m, [], now);
  }
  if (m.phase === 'play' && m.actor === id) {
    m.event = null;
    return endTurn(m, id);
  }
  rotate(m);
}

function view(m, id) {
  const { order, ...turn } = publicTurn(m);
  const seatedOrder = order.filter(seat => Object.hasOwn(m.hands, seat));
  const yourTurn = m.phase === 'play' && m.actor === id;
  const mayReact = eligible(m).includes(id);
  const responded = mayReact && Object.hasOwn(m.rift.responses, id);
  const reactionKind = m.rift?.id === id ? 'ward' : 'toll';
  const hand = (m.hands[id] ?? []).map(card => {
    const kind = kindOf(card);
    const playable = yourTurn && canPlay(m, id, kind);
    return { card, kind, playable, targets: playable ? targetsOf(m, id, kind) : [],
      rescue: mayReact && !responded && kind === reactionKind };
  });
  return {
    ...turn, order: seatedOrder, alive: [...m.alive], ghosts: seatedOrder.filter(seat => ghost(m, seat)),
    counts: Object.fromEntries(seatedOrder.map(seat => [seat, m.hands[seat].length])),
    hand, drawCount: m.cards.stock.length, discardCount: m.cards.discard.length,
    discard: m.cards.discard.length ? kindOf(m.cards.discard.at(-1)) : null,
    event: m.event ? { ...m.event } : null, winners: [...(m.winners ?? [])],
    threatened: m.rift?.id ?? null,
    reaction: mayReact ? { canRespond: !responded, responded } : null,
    burial: m.bury?.id === id ? { slots: m.cards.stock.length + 1 } : null,
    omen: yourTurn ? [...m.omen] : [],
  };
}

export const purrgatory = { start, move, view, next, leave, simultaneous: true };
