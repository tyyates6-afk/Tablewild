import { appendRoll, rollD6 } from './roll.js';
import { shuffled } from './deck.js';
import { seated, publicTurn, finish, clockwise } from './seats.js';
import { requireMove } from './validation.js';
import { connected, territories } from './world-map.js';

import { NEUTRAL, ownedRoute, QUICK_ROUNDS, QUICK_TARGET, reinforcement } from './conquest-rules.js';

const classicArmies = [40, 35, 30, 25, 20, 18, 16];

export function battleLosses(attack, defense) {
  const attacking = [...attack].sort((a, b) => b - a);
  const defending = [...defense].sort((a, b) => b - a);
  let attacker = 0, defender = 0;
  for (let i = 0; i < Math.min(attacking.length, defending.length); i++) {
    if (attacking[i] > defending[i]) defender++;
    else attacker++;
  }
  return { attacker, defender };
}

function begin(m, id) {
  m.actor = id;
  m.stage = 'reinforce';
  m.income = reinforcement(m.lands, id);
  m.reserve = m.income.total;
}

function start(room) {
  const m = seated(room);
  m.order = shuffled(m.order);
  m.mode = room.conquestMode === 'quick' ? 'quick' : 'classic';
  m.stage = 'draft';
  m.actor = m.order[0];
  m.drafted = 0;
  m.draftLimit = m.order.length === 2 ? 28 : territories.length;
  const armies = m.mode === 'quick' ? Math.ceil(m.draftLimit / m.order.length) + 4
    : classicArmies[m.order.length - 2];
  m.setupReserves = Object.fromEntries(m.order.map(id => [id, armies]));
  m.lands = territories.map(({ name }) => ({ owner: null, troops: 0, name }));
}

function draft(m, id, land) {
  requireMove(land.owner === null, 'Choose an unclaimed territory.');
  land.owner = id;
  land.troops = 1;
  m.setupReserves[id]--;
  m.scores[id]++;
  m.drafted++;
  if (m.drafted < m.draftLimit) {
    const { length } = m.order;
    const offset = m.drafted % length;
    m.actor = m.order[Math.floor(m.drafted / length) % 2 ? length - 1 - offset : offset];
    return;
  }
  for (const territory of m.lands) {
    if (territory.owner === null) Object.assign(territory, { owner: NEUTRAL, troops: 2 });
  }
  m.stage = 'setup';
  setupTurn(m, m.order[0]);
}

function setupTurn(m, id) {
  m.actor = id;
  m.placement = Math.min(2, m.setupReserves[id]);
}

function quantity(value, min, max) {
  requireMove(Number.isInteger(value) && value >= min && value <= max, 'Choose an amount from ' + min + ' to ' + max + '.');
  return value;
}

function advance(m) {
  const next = clockwise(m, m.actor, id => m.scores[id] > 0);
  if (m.order.indexOf(next) <= m.order.indexOf(m.actor)) {
    if (m.mode === 'quick' && m.round >= QUICK_ROUNDS) {
      const best = Math.max(...Object.values(m.scores));
      return finish(m, m.order.filter(id => m.scores[id] === best));
    }
    m.round++;
  }
  begin(m, next);
}

function attack(m, id, { from, to, amount }) {
  const source = m.lands[from], target = m.lands[to];
  requireMove(Number.isInteger(from) && Number.isInteger(to) && source?.owner === id && source.troops > 1
    && target?.owner && target.owner !== id && connected(m.lands.length, from, to),
  'Attack a neighboring enemy from a territory with at least two troops.');
  const count = quantity(amount, 1, Math.min(3, source.troops - 1));
  const responder = target.owner === NEUTRAL ? m.order.find(player => player !== id) : target.owner;
  m.battle = { from, to, attacker: id, defender: target.owner, count };
  m.stage = 'defend';
  m.actor = responder;
}

function defend(m, amount) {
  const { from, to, attacker, defender, count } = m.battle;
  const source = m.lands[from], target = m.lands[to];
  const defenseCount = quantity(amount, 1, Math.min(2, target.troops));
  const attackDice = rollD6(count), defenseDice = rollD6(defenseCount);
  const losses = battleLosses(attackDice, defenseDice);
  source.troops -= losses.attacker;
  target.troops -= losses.defender;
  const captured = target.troops === 0;
  m.last = appendRoll(m, {
    from, to, losses, captured,
    attack: { player: attacker, dice: attackDice },
    defense: { player: defender, dice: defenseDice },
  });
  m.actor = attacker;
  m.stage = captured ? 'capture' : 'attack';
  if (!captured) m.battle = null;
}

function capture(m, id, amount) {
  const { from, to, count, defender } = m.battle;
  const source = m.lands[from], target = m.lands[to];
  const troops = quantity(amount, count, source.troops - 1);
  source.troops -= troops;
  target.owner = id;
  target.troops = troops;
  m.scores[id]++;
  if (defender !== NEUTRAL) m.scores[defender]--;
  m.rolls.at(-1).occupied = troops;
  m.last = m.rolls.at(-1);
  m.battle = null;
  m.stage = 'attack';
  const remaining = m.order.filter(player => m.scores[player] > 0);
  if (remaining.length === 1 || (m.mode === 'quick' && m.scores[id] >= QUICK_TARGET)) finish(m, [id]);
}

// Active boards from the previous release keep their land, troops and turn.
// Their original ten-round victory target maps to Quick Conquest.
function upgrade(m) {
  if (m.stage) return m;
  const { moves, ...board } = m;
  return { ...board, mode: 'quick', stage: m.reserve ? 'reinforce' : 'attack',
    income: m.actor ? reinforcement(m.lands, m.actor) : null };
}

function move(m, id, action) {
  if (!m.stage) Object.assign(m, upgrade(m));
  const { type, to, from, amount } = action;
  const target = Number.isInteger(to) ? m.lands[to] : null;
  if (m.stage === 'draft' && type === 'draft' && target) return draft(m, id, target);
  if ((m.stage === 'setup' || m.stage === 'reinforce') && type === 'reinforce') {
    requireMove(target?.owner === id, 'Choose one of your territories.');
    const settingUp = m.stage === 'setup';
    const troops = quantity(amount, 1, settingUp ? m.placement : m.reserve);
    target.troops += troops;
    if (settingUp) {
      m.setupReserves[id] -= troops;
      m.placement -= troops;
      if (!m.placement) {
        const next = clockwise(m, id, player => m.setupReserves[player] > 0);
        if (next) setupTurn(m, next);
        else begin(m, m.order[0]);
      }
    } else if (!(m.reserve -= troops)) m.stage = 'attack';
    return;
  }
  if (m.stage === 'attack' && type === 'attack') return attack(m, id, action);
  if (m.stage === 'defend' && type === 'defend') return defend(m, amount);
  if (m.stage === 'capture' && type === 'capture') return capture(m, id, amount);
  if (m.stage === 'attack' && type === 'fortify-phase') {
    m.stage = 'fortify';
    return;
  }
  if (m.stage === 'fortify' && type === 'end') return advance(m);
  if (m.stage === 'fortify' && type === 'fortify') {
    requireMove(Number.isInteger(from) && target && ownedRoute(m.lands, id, from, to),
      'Choose two of your territories connected through friendly land.');
    const source = m.lands[from];
    const troops = quantity(amount, 1, source.troops - 1);
    source.troops -= troops;
    target.troops += troops;
    m.last = { from, to, troops, player: id };
    return advance(m);
  }
  requireMove(false, 'That action is unavailable in this phase.');
}

export const conquest = { start, move, view(match) {
  const m = upgrade(match);
  const { lands, mode, stage, reserve, placement, setupReserves, drafted, draftLimit, income, battle, winners, last } = m;
  return { ...publicTurn(m), lands, mode, stage, reserve, placement, setupReserves, drafted, draftLimit,
    income, battle, winners, last, rolls: m.rolls ?? [] };
} };
