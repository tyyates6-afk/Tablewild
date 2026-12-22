import { shuffled } from './deck.js';
import { seated, publicTurn, finish, clockwise } from './seats.js';
import { requireMove } from './validation.js';

const die = () => 1 + Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 2**32 * 6);
const realms = [
  'Icewatch','The Fells','Wyrmrest','Ash Crag','Hollow','Moonfen',
  'Mistvale','Oakheart','Greyrock','Stag Pass','Eld Keep','Frostbay',
  'Sea Gate','Feywood','Sunspire','Thornfell','Old Yew','Emberfall',
  'Saltmarsh','Lion Tor','Dunwall','Ironroot','Red Peak','Starhold',
];
const terrain = ['keep','peaks','forest','peaks','forest','marsh',
  'marsh','forest','peaks','peaks','keep','marsh',
  'keep','forest','keep','peaks','forest','forest',
  'marsh','peaks','keep','forest','peaks','keep'];

function counts(m) {
  return Object.fromEntries(m.order.map(id => [id,m.lands.filter(l => l.owner === id).length]));
}

function begin(m,id) {
  m.actor = id;
  m.moves = 3;
  m.reserve = 2 + Math.floor(m.scores[id]/4);
}

function start(room) {
  const m = seated(room);
  const deal = shuffled(Array.from({length:24},(_,i) => m.order[i % m.order.length]));
  m.lands = deal.map((owner,i) => ({ owner, troops: 3, name: realms[i], terrain: terrain[i] }));
  m.scores = counts(m);
  begin(m,m.order[0]);
}

function advance(m) {
  const next = clockwise(m,m.actor,p => m.scores[p] > 0);
  if (m.order.indexOf(next) <= m.order.indexOf(m.actor)) {
    if (m.round >= 10) {
      const best = Math.max(...Object.values(m.scores));
      return finish(m,m.order.filter(p => m.scores[p] === best));
    }
    m.round++;
  }
  begin(m,next);
}

function move(m,id,a) {
  const { from, to, type } = a;
  if (type === 'end') return advance(m);
  requireMove(Number.isInteger(to) && m.lands[to], 'Select a province.');
  const target = m.lands[to];
  if (m.reserve) {
    requireMove(type === 'reinforce' && target.owner === id, 'Reinforce one of your provinces.');
    target.troops++;
    m.reserve--;
    return;
  }
  const source = m.lands[from];
  requireMove(type === 'march' && Number.isInteger(from) && source?.owner === id && source.troops > 1
    && Math.abs(from%6-to%6) + Math.abs(Math.floor(from/6)-Math.floor(to/6)) === 1,
    'Choose a connected neighbor and leave a guard behind.');
  const amount = source.troops - 1;
  if (target.owner === id) {
    source.troops = 1;
    target.troops += amount;
    m.last = { id, text: 'marched from ' + source.name + ' to ' + target.name };
  } else {
    const attack = die(), defense = die();
    const bonus = target.terrain === 'keep' ? 1 : 0;
    const won = attack + amount > defense + target.troops + bonus;
    if (won) {
      source.troops = 1;
      target.owner = id;
      target.troops = Math.max(1,amount-1);
      m.scores = counts(m);
    } else source.troops -= Math.ceil(amount/2);
    m.last = { id, text: (won ? 'captured ' : 'was repelled at ') + target.name + ' · Dice ' + attack + ' vs ' + defense + (bonus ? ' + 1 keep' : '') };
    if (m.scores[id] >= 13) return finish(m,[id]);
  }
  if (--m.moves === 0) advance(m);
}

export const conquest = { start, move, view(m) {
  return { ...publicTurn(m), lands: m.lands, reserve: m.reserve, moves: m.moves, winners: m.winners, last: m.last };
} };
