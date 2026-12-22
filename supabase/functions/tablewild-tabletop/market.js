import { rollPair } from './roll.js';
import { shuffled } from './deck.js';
import { requireMove } from './validation.js';

const track = [
  ['Launch','corner'], ['Ferry','property','Harbor'], ['Orchard','property','Harbor'],
  ['Dispatch','event'], ['Marina','property','Harbor'], ['West Rail','rail','Rail'],
  ['Nursery','property','Gardens'], ['Waterworks','utility','Utility'], ['Florist','property','Gardens'], ['Arbor','property','Gardens'],
  ['Depot','corner'], ['Gallery','property','Arts'], ['Studio','property','Arts'],
  ['Service Fee','fee'], ['Theater','property','Arts'], ['North Rail','rail','Rail'],
  ['Mill','property','Works'], ['Dispatch','event'], ['Forge','property','Works'], ['Foundry','property','Works'],
  ['Town Square','corner'], ['Café','property','Commons'], ['Arcade','property','Commons'],
  ['Grant','event'], ['Bazaar','property','Commons'], ['East Rail','rail','Rail'],
  ['Pier','property','Waterfront'], ['Power Grid','utility','Utility'], ['Lighthouse','property','Waterfront'], ['Permit Fee','fee'],
  ['Overlook','corner'], ['Library','property','Heights'], ['Observatory','property','Heights'],
  ['Grant','event'], ['Lantern Walk','property','Heights'], ['South Rail','rail','Rail'],
  ['Service Fee','fee'], ['Skybridge','property','Summit'], ['Dispatch','event'], ['Crown Tower','property','Summit'],
];

function value(lot) { return lot.price + lot.level * 25; }
function rent(m, lot) {
  const partners = m.lots.filter(p => p.owner === lot.owner && p.district === lot.district).length - 1;
  return 12 + lot.level * 12 + partners * 8;
}
function wealth(m, id) {
  return m.scores[id] + m.lots.filter(p => p.owner === id).reduce((n,p) => n + value(p), 0);
}

function begin(m, id) {
  m.actor = id;
  m.scores[id] += 25;
  m.stage = 'roll';
  m.turn = crypto.randomUUID();
  m.advanceAt = null;
  m.bids = {};
  m.offer = null;
}

function endTurn(m) {
  m.advanceAt = null;
  m.offer = null;
  m.bids = {};
  m.turn = crypto.randomUUID();
  const next = (m.order.indexOf(m.actor) + 1) % m.order.length;
  if (!next && m.round >= 8) {
    m.phase = 'finished';
    m.stage = 'final';
    m.actor = null;
    const best = Math.max(...m.order.map(id => wealth(m, id)));
    m.winners = m.order.filter(id => wealth(m, id) === best);
    return;
  }
  if (!next) m.round++;
  begin(m, m.order[next]);
}

function start(room) {
  const order = room.players.map(p => p.id);
  const m = room.match = {
    round: 1, order, phase: 'play', winners: [], last: null,
    positions: {}, hands: {}, scores: {},
    lots: track.map(([name, kind, district],i) => ({
      name, kind, district, price: district ? 55 + Math.floor(i / 5) * 10 : 0, owner: null, level: 0,
    })),
  };
  for (const [i,id] of order.entries()) {
    m.positions[id] = 0;
    m.scores[id] = 180;
    m.hands[id] = []; // Active seats, distinct from players watching until the next game.
  }
  begin(m, order[0]);
}

function resolve(m) {
  const lot = m.lots[m.positions[m.actor]];
  if (m.stage === 'auction') {
    // The traveler wins tied bids, followed by seats in clockwise order.
    const index = m.order.indexOf(m.actor);
    const order = m.order.slice(index).concat(m.order.slice(0,index));
    const high = Math.max(0,...Object.values(m.bids));
    if (high) {
      const buyer = order.find(id => m.bids[id] === high);
      lot.owner = buyer;
      m.scores[buyer] -= high;
      m.last = { id: buyer, text: 'won ' + lot.name + ' for ' + high };
    } else m.last = { id: m.actor, text: 'closed the auction without a bid' };
  } else if (m.stage === 'offer') {
    m.last = { id: m.actor, text: 'had an offer expire' };
  }
  endTurn(m);
}

function move(m, id, action, now) {
  requireMove(m.phase === 'play' && m.order.includes(id), 'Wait for the next game.');
  const { type, amount } = action;
  const lot = m.lots[m.positions[m.actor]];
  if (m.stage === 'auction') {
    requireMove(type === 'bid' && m.bids[id] == null && Number.isInteger(amount)
      && amount >= 0 && amount <= m.scores[id], 'Submit one bid within your balance.');
    m.bids[id] = amount;
    if (Object.keys(m.bids).length === m.order.length) resolve(m);
    return;
  }
  if (m.stage === 'offer') {
    requireMove(id === lot.owner && ['accept','decline'].includes(type), 'Only the owner can answer.');
    if (type === 'accept') {
      m.scores[id] += m.offer;
      m.scores[m.actor] -= m.offer;
      lot.owner = m.actor;
      m.last = { id: m.actor, text: 'took over ' + lot.name + ' for ' + m.offer };
    } else m.last = { id, text: 'declined the offer for ' + lot.name };
    return endTurn(m);
  }
  requireMove(id === m.actor, 'Wait for your turn.');
  if (m.stage === 'roll' || m.stage === 'route') {
    requireMove(type === 'travel', 'Roll the dice to move.');
    const dice = rollPair(m, id);
    const steps = dice[0] + dice[1];
    const index = m.positions[id] = (m.positions[id] + steps) % m.lots.length;
    const target = m.lots[index];
    m.last = { id, text: 'rolled ' + dice.join(' + ') + ' = ' + steps + ' and visited ' + target.name };
    if (target.kind && !target.district) {
      m.stage = 'stop';
      if (target.kind === 'event') {
        const amount = target.name === 'Grant' ? 20 : shuffled([10, 20, 30])[0];
        m.scores[id] += amount;
        m.last.text += ' · collected ' + amount;
      } else if (target.kind === 'fee') {
        const amount = Math.min(15, m.scores[id]);
        m.scores[id] -= amount;
        m.last.text += ' · paid ' + amount;
      }
    } else if (!target.owner) m.stage = 'sale';
    else if (target.owner === id) m.stage = 'develop';
    else {
      const fee = Math.min(m.scores[id], rent(m, target));
      m.scores[id] -= fee;
      m.scores[target.owner] += fee;
      m.last.text += ' · paid ' + fee + ' rent';
      m.stage = 'visit';
    }
    m.turn = crypto.randomUUID();
    return;
  }
  if (m.stage === 'sale' && type === 'auction') {
    m.stage = 'auction';
    m.turn = crypto.randomUUID();
    m.advanceAt = now + 20000;
    return;
  }
  if (m.stage === 'visit' && type === 'offer') {
    requireMove(Number.isInteger(amount) && amount > 0 && amount <= m.scores[id], 'Offer a whole amount within your balance.');
    m.offer = amount;
    m.stage = 'offer';
    m.turn = crypto.randomUUID();
    m.advanceAt = now + 25000;
    return;
  }
  if (m.stage === 'sale' && type === 'decline') {
    m.last = { id, text: 'declined ' + lot.name };
  } else if (m.stage === 'sale' && type === 'buy' && m.scores[id] >= lot.price) {
    lot.owner = id;
    m.scores[id] -= lot.price;
    m.last = { id, text: 'bought ' + lot.name + ' for ' + lot.price };
  } else if (m.stage === 'develop' && type === 'upgrade' && m.scores[id] >= 35
    && (lot.kind === 'property' ? lot.level < 5 : !lot.kind && lot.level < 2)) {
    lot.level++;
    m.scores[id] -= 35;
    m.last = { id, text: 'upgraded ' + lot.name };
  } else requireMove(type === 'end' && m.stage !== 'sale', 'Choose an available action.');
  endTurn(m);
}

function leave(m, id) {
  const i = m.order.indexOf(id);
  const owner = m.lots[m.positions[m.actor]].owner;
  for (const lot of m.lots) {
    if (lot.owner === id) Object.assign(lot, { owner: null, level: 0 });
  }
  delete m.hands[id];
  delete m.positions[id];
  delete m.scores[id];
  delete m.bids[id];
  if (m.last?.id === id) m.last = null;
  if (m.actor === id) {
    m.order.splice(i, 1);
    if (i === m.order.length) {
      m.actor = m.order.at(-1);
      endTurn(m);
    } else begin(m, m.order[i]);
  } else {
    m.order.splice(i, 1);
    if (owner === id && ['visit', 'offer'].includes(m.stage)) endTurn(m);
    else if (m.stage === 'auction' && Object.keys(m.bids).length === m.order.length) resolve(m);
  }
}

function view(m, id) {
  const { round, phase, turn, stage, actor, positions, last, offer, advanceAt, winners, order } = m;
  return {
    round, phase, turn, stage: stage === 'route' ? 'roll' : stage, actor, positions, last, offer, advanceAt, winners, order, rolls: m.rolls ?? [],
    lots: m.lots.map(p => ({ ...p, rent: p.owner ? rent(m,p) : 0, value: value(p) })),
    wealth: Object.fromEntries(order.map(p => [p,wealth(m,p)])),
    bid: m.bids[id] ?? null, submitted: Object.keys(m.bids).length,
  };
}

export const market = { start, move, next: resolve, leave, view, simultaneous: true };
