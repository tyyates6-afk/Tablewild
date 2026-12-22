import { shuffled } from './deck.js';
import { seated, publicTurn } from './seats.js';
import { requireMove } from './validation.js';

function begin(m, phase, now) {
  m.phase = phase;
  m.turn = crypto.randomUUID();
  m.votes = {};
  m.advanceAt = now + (phase === 'night' ? 45000 : 90000);
}

function start(room, round, previous, now) {
  const m = seated(room);
  const roles = ['Mafia', 'Doctor'];
  if (m.order.length >= 5) roles.push('Detective');
  if (m.order.length >= 7) roles.push('Mafia');
  m.alive = [...m.order];
  m.roles = {};
  m.reports = {};
  m.chat = [];
  m.events = [];
  for (const id of shuffled(m.order)) m.roles[id] = roles.pop() ?? 'Town';
  begin(m,'night',now);
}

function targets(m,id) {
  if (!m.alive.includes(id) || m.phase === 'finished') return [];
  if (m.phase === 'day') return m.alive.filter(p => p !== id);
  if (m.roles[id] === 'Mafia') return m.alive.filter(p => m.roles[p] !== 'Mafia');
  if (m.roles[id] === 'Doctor') return m.alive;
  if (m.roles[id] === 'Detective') return m.alive.filter(p => p !== id);
  return [];
}

function resolve(m, players, now) {
  const night = m.phase === 'night';
  const votes = {};
  let protectedSeat;
  for (const [id, target] of Object.entries(m.votes)) {
    if (!target) continue;
    if (night && m.roles[id] === 'Doctor') protectedSeat = target;
    else if (night && m.roles[id] === 'Detective') m.reports[target] = m.roles[target] === 'Mafia';
    else votes[target] = (votes[target] || 0) + 1;
  }
  const max = Math.max(0,...Object.values(votes));
  const leaders = Object.keys(votes).filter(p => votes[p] === max);
  const victim = night ? shuffled(leaders)[0] : leaders.length === 1 ? leaders[0] : null;
  const out = victim && victim !== protectedSeat ? victim : null;
  if (out) m.alive = m.alive.filter(p => p !== out);
  m.events.push({ round: m.round, phase: m.phase, out });
  m.events = m.events.slice(-8);
  const count = m.alive.filter(p => m.roles[p] === 'Mafia').length;
  if (!count || count * 2 >= m.alive.length || (!night && m.round === 12)) {
    m.winningSide = !count ? 'Town' : count * 2 >= m.alive.length ? 'Mafia' : 'Draw';
    m.phase = 'finished';
    m.advanceAt = null;
    return;
  }
  if (!night) m.round++;
  begin(m,night ? 'day' : 'night',now);
}

function move(m,id,action,now) {
  requireMove(m.phase !== 'finished' && m.alive.includes(id), 'Only living players may act.');
  if (action.type === 'discuss') {
    const text = typeof action.text === 'string' && action.text.trim();
    requireMove(m.phase === 'day' && text && text.length <= 160, 'Send a short message during the day.');
    m.chat = [...m.chat.slice(-19), { id, text }];
    return;
  }
  requireMove(action.type === 'vote' && !(id in m.votes)
    && (targets(m,id).includes(action.target) || (m.phase === 'day' && action.target === null)), 'Choose an eligible player once.');
  m.votes[id] = action.target;
  if (m.alive.every(p => !targets(m,p).length || p in m.votes)) resolve(m,null,now);
}

function view(m,id) {
  const reveals = Object.fromEntries(m.order.filter(p => m.phase === 'finished' || !m.alive.includes(p)
    || (m.roles[id] === 'Mafia' && m.roles[p] === 'Mafia')).map(p => [p,m.roles[p]]));
  return { ...publicTurn(m), alive: m.alive, events: m.events, role: m.roles[id], reveals,
    reports: m.roles[id] === 'Detective' ? m.reports : {}, chat: m.chat, winningSide: m.winningSide,
    voted: id in m.votes, choices: id in m.votes ? [] : targets(m,id) };
}
export const mafia = { start, next: resolve, move, view, simultaneous: true };
