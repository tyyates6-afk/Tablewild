import { requireMove } from './validation.js';

export function seated(room, players = room.players) {
  const order = players.map(p => p.id);
  room.match = {
    order, round: 1, turn: crypto.randomUUID(), phase: 'play', actor: null, advanceAt: null,
    hands: Object.fromEntries(order.map(id => [id, []])),
    scores: Object.fromEntries(order.map(id => [id, 0])),
  };
  return room.match;
}

export function publicTurn(m) {
  const { order, turn, round, phase, actor, advanceAt } = m;
  return { order, turn, round, phase, actor, advanceAt };
}

export function finish(m, winners) {
  delete m.drawOffer;
  Object.assign(m, { winners, phase: 'finished', actor: null, advanceAt: null });
}

export function agreeDraw(m, id, action) {
  if (action.type === 'draw-offer') {
    requireMove(!m.drawOffer, 'A draw is already on offer.');
    m.drawOffer = { by: id, id: crypto.randomUUID() };
    return false;
  }
  requireMove(m.drawOffer && m.drawOffer.by !== id && m.drawOffer.id === action.offer, 'There is no draw offer for you to answer.');
  delete m.drawOffer;
  return action.type === 'draw-accept';
}

export function clockwise(m, id, eligible) {
  const i = m.order.indexOf(id) + 1;
  return m.order.slice(i).concat(m.order.slice(0,i)).find(eligible);
}
