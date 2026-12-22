import { shuffled } from './deck.js';
import { seated, publicTurn, finish, clockwise } from './seats.js';
import { requireMove } from './validation.js';

const cells = Array.from({length:49},(_,i) => i);
const lengths = [3,2,2];
function line(start, length, vertical) {
  if (!cells.includes(start)) return [];
  const result = Array.from({length}, (_,i) => start + i * (vertical ? 7 : 1));
  return result.at(-1) < 49 && (vertical || start%7 + length <= 7) ? result : [];
}
function arrange() {
  const ships = [];
  for (const length of lengths) {
    const options = cells.flatMap(c => [line(c,length,true),line(c,length,false)])
      .filter(arr => arr.length && arr.every(c => !ships.flat().includes(c)));
    ships.push(shuffled(options)[0]);
  }
  return ships;
}
function start(room) {
  const m = seated(room);
  m.phase = 'setup';
  m.ready = [];
  m.ships = {};
  m.shots = {};
  m.scans = {};
  for (const id of m.order) {
    m.ships[id] = arrange();
    m.shots[id] = [];
    m.scans[id] = [];
  }
}

function remaining(m,id) {
  return m.ships[id].flat().filter(c => !m.shots[id].includes(c)).length;
}

function move(m,id,action) {
  const { type, target, cell } = action;
  requireMove(m.order.includes(id), 'Wait for a new match.');
  if (m.phase === 'setup') {
    requireMove(!m.ready.includes(id), 'Your fleet is locked.');
    if (type === 'shuffle') m.ships[id] = arrange();
    else if (type === 'place') {
      const n = action.ship;
      requireMove([0,1,2].includes(n), 'Choose a ship.');
      const ship = line(cell,lengths[n],action.vertical === true);
      requireMove(ship.length && m.ships[id].every((s,i) => i === n || !s.some(c => ship.includes(c))),
        'Ships must fit the grid without overlapping.');
      m.ships[id][n] = ship;
    } else {
      requireMove(type === 'ready','Arrange or lock your ships.');
      m.ready.push(id);
      if (m.ready.length === m.order.length) {
        m.actor = m.order[0];
        m.phase = 'play';
        m.turn = crypto.randomUUID();
      }
    }
    return;
  }
  requireMove(m.phase === 'play' && id === m.actor && target !== id && m.order.includes(target)
    && remaining(m,target) && cells.includes(cell), 'Select a rival fleet and a square.');
  if (type === 'sonar') {
    requireMove(m.scans[id].length < 2, 'Both sonar charges have been used.');
    const count = m.ships[target].flat().filter(c => Math.abs(c%7-cell%7) <= 1
      && Math.abs(Math.floor(c/7)-Math.floor(cell/7)) <= 1).length;
    m.scans[id].push({ target, cell, count });
    m.last = { id, text: 'used sonar' };
  } else {
    requireMove(type === 'fire' && !m.shots[target].includes(cell), 'Choose an untried square.');
    m.shots[target].push(cell);
    const ship = m.ships[target].find(s => s.includes(cell));
    const sunk = ship?.every(c => m.shots[target].includes(c));
    m.last = { id, text: (sunk ? 'sank a ship' : ship ? 'hit' : 'missed') + ' at ' + 'ABCDEFG'[cell%7] + (Math.floor(cell/7)+1) };
  }
  m.round++;
  m.turn = crypto.randomUUID();
  const alive = m.order.filter(p => remaining(m,p));
  if (alive.length === 1) return finish(m,alive);
  m.actor = clockwise(m,id,p => alive.includes(p));
}

function view(m,id) {
  return { ...publicTurn(m), ready: m.ready, last: m.last, winners: m.winners, scans: m.scans[id] || [],
    waters: Object.fromEntries(m.order.map(p => [p, {
      remaining: remaining(m,p), ships: p === id || m.phase === 'finished' ? m.ships[p] : [],
      shots: m.shots[p].map(c => ({ cell: c, hit: m.ships[p].flat().includes(c) })),
    }])) };
}
export const fleet = { start, move, view, simultaneous: true };
