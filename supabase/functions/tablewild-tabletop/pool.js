import { BALL_STEP, simulateBalls } from './ball-physics.js';
import { shuffled } from './deck.js';
import { canPlacePoolCue, poolTable } from './pool-table.js';
import { finish, publicTurn, seated } from './seats.js';
import { requireMove } from './validation.js';

const { width, height, radius, headString, footSpot } = poolTable;
const sampleEvery = 6;
const friction = 172;
const maxSpeed = 1920;
const epsilon = 1e-7;
const numbers = Array.from({ length: 15 }, (_, index) => index + 1);
const groupOf = number => number < 8 ? 'solids' : 'stripes';
const otherGroup = group => group === 'solids' ? 'stripes' : 'solids';
const otherPlayer = (m, id) => m.order.find(player => player !== id);
const rotateTurn = m => { m.turn = crypto.randomUUID(); };

function rack(m, actor) {
  const [solid, ...solids] = shuffled(numbers.slice(0, 7));
  const [stripe, ...stripes] = shuffled(numbers.slice(8));
  const corners = shuffled([solid, stripe]);
  const rest = shuffled([...solids, ...stripes]);
  const balls = [];
  // A fraction of a unit of clearance keeps the contact solver stable on the break.
  const spacing = 2 * radius + 0.035;
  for (let row = 0; row < 5; row++) {
    for (let slot = 0; slot <= row; slot++) {
      const id = row === 2 && slot === 1 ? 8
        : row === 4 && (slot === 0 || slot === 4) ? corners.pop()
          : rest.pop();
      balls.push({ id, x: footSpot.x + row * spacing * Math.sqrt(3) / 2, y: footSpot.y + (slot - row / 2) * spacing });
    }
  }
  balls.push({ id: 'cue', x: headString / 2, y: height / 2 });
  Object.assign(m, {
    actor, stage: 'break', balls, ballInHand: 'head', offTable: [],
    groups: Object.fromEntries(m.order.map(id => [id, null])), choices: [], replay: null, advanceAt: null,
  });
}

function start(room) {
  const m = seated(room, room.players.slice(0, 2));
  requireMove(m.order.length === 2, 'Pool requires two players.');
  m.winners = [];
  m.lastShot = null;
  // A neutral draw replaces the opening lag on the digital table.
  rack(m, shuffled(m.order)[0]);
}

function remaining(m) {
  const counts = { solids: 0, stripes: 0 };
  for (const { id } of m.balls) {
    if (id !== 'cue' && id !== 8) counts[groupOf(id)]++;
  }
  return counts;
}

function openEight(m, counts) {
  return ['solids', 'stripes'].some(group =>
    !counts[group] && !m.offTable.some(id => groupOf(id) === group));
}

function playableBalls(m, actor) {
  const group = m.groups[actor];
  const counts = remaining(m);
  const eight = group ? !counts[group] : openEight(m, counts);
  return m.balls.filter(({ id }) => {
    if (id === 'cue') return false;
    if (id === 8) return eight;
    return group ? !eight && groupOf(id) === group : true;
  }).map(ball => ball.id).sort((a, b) => a - b);
}

function spotCandidates(m, actor) {
  if (m.stage !== 'shot' || m.ballInHand !== 'head') return [];
  const legal = playableBalls(m, actor);
  const balls = m.balls.filter(ball => legal.includes(ball.id));
  if (!balls.length || balls.some(ball => ball.x >= headString)) return [];
  const closest = Math.max(...balls.map(ball => ball.x));
  return balls.filter(ball => Math.abs(ball.x - closest) < epsilon).map(ball => ball.id);
}

function setCue(m, action) {
  requireMove(m.ballInHand && canPlacePoolCue(m.balls, action, m.ballInHand), 'Place the cue ball in the allowed area clear of balls and pockets.');
  m.balls = [...m.balls.filter(ball => ball.id !== 'cue'), { id: 'cue', x: action.x, y: action.y }];
}

function spot(m, id) {
  // Try the foot spot, then the nearest free point towards the foot rail,
  // then towards the head rail. Only the long string is used.
  const balls = m.balls.filter(ball => ball.id !== id);
  const separation = 2 * radius + 0.001;
  const candidates = [footSpot.x, width - radius, radius];
  for (const ball of balls) {
    const delta = ball.y - footSpot.y;
    if (Math.abs(delta) >= separation) continue;
    const edge = Math.sqrt(separation ** 2 - delta ** 2);
    candidates.push(ball.x - edge, ball.x + edge);
  }
  const available = candidates.filter(x => canPlacePoolCue([], { x, y: footSpot.y }, 'any')
    && balls.every(ball => Math.hypot(x - ball.x, footSpot.y - ball.y) >= separation - epsilon));
  const footward = available.filter(x => x >= footSpot.x);
  const x = footward.length ? Math.min(...footward) : Math.max(...available);
  m.balls = [...balls, { id, x, y: footSpot.y }];
}

function launch(m, id, action, now) {
  const { angle, strength, safety, ball, pocket } = action;
  const cue = m.balls.find(ball => ball.id === 'cue');
  requireMove(cue, 'Place the cue ball before shooting.');
  requireMove(Number.isFinite(angle) && angle >= -360 && angle <= 360
    && Number.isFinite(strength) && strength > 0 && strength <= 1, 'Choose an angle and power above zero.');
  const breaking = m.stage === 'break';
  const legal = playableBalls(m, id);
  let call = null;
  if (!breaking) {
    requireMove(safety === true || (legal.includes(ball) && poolTable.pockets.some(p => p.id === pocket)),
      'Call an eligible ball and pocket or choose Safety.');
    call = safety === true ? { safety: true } : { ball, pocket };
  }
  const radians = angle * Math.PI / 180;
  const speed = 40 + (maxSpeed - 40) * strength ** 1.6;
  const balls = m.balls.map(ball => ball.id === 'cue'
    ? { ...ball, radius, vx: Math.cos(radians) * speed, vy: Math.sin(radians) * speed }
    : { ...ball, radius });
  const physics = simulateBalls(balls, {
    ...poolTable, friction, stopSpeed: 2, restitution: 0.96, railRestitution: 0.82,
    sampleEvery, trace: true, maxSteps: Math.ceil(maxSpeed / (friction * BALL_STEP)) + 2,
  });
  requireMove(physics.settled, 'That shot did not settle. Try another angle or power.');
  const settled = physics.balls.filter(ball => !ball.exit).map(({ id, x, y }) => ({ id, x, y }));
  const time = Math.round(physics.steps * BALL_STEP * 1000);
  const at = now + 300;
  const duration = Math.max(750, time);
  const shot = { id, breaking, call, legal, zone: m.ballInHand };
  m.pending = { shot, balls: settled, facts: poolShotFacts(m.balls, settled, physics.events, shot) };
  m.replay = { ids: balls.map(ball => ball.id), frames: physics.frames, at, interval: sampleEvery * BALL_STEP * 1000,
    time, duration, shooter: id, call };
  Object.assign(m, { stage: 'settling', actor: null, ballInHand: null, advanceAt: at + duration });
}

export function poolShotFacts(before, after, events, shot) {
  const pocketed = events.filter(event => event.type === 'pocket').map(({ id, pocket }) => ({ id, pocket }));
  const off = events.filter(event => event.type === 'off-table').map(event => event.id);
  const cueContact = event => event.type === 'collision' && (event.a === 'cue' || event.b === 'cue');
  const contact = events.find(cueContact);
  const other = event => event.a === 'cue' ? event.b : event.a;
  const first = contact ? other(contact) : null;
  let legalFirst = shot.call?.ball === 8 ? shot.legal.filter(id => id === 8) : shot.legal.filter(id => id !== 8);
  if (!shot.call?.ball && shot.legal.length === 1 && shot.legal[0] === 8) legalFirst = shot.legal;
  const correctFirst = contact && events.some(event => cueContact(event)
    && event.at <= contact.at + epsilon && legalFirst.includes(other(event)));
  const rails = events.filter(event => event.type === 'rail'
    && contact && event.at >= contact.at - epsilon);
  const driven = new Set([...rails.map(event => event.id), ...off, ...pocketed.map(ball => ball.id)]);
  driven.delete('cue');
  const scratch = pocketed.some(ball => ball.id === 'cue') || off.includes('cue');
  const crossed = shot.zone !== 'head' || (contact && before.find(ball => ball.id === first)?.x >= headString)
    || events.some(event => {
      if (contact && event.at > contact.at + epsilon) return false;
      if (cueContact(event)) return (event.a === 'cue' ? event.ax : event.bx) > headString;
      return event.id === 'cue' && (event.x > headString || event.side === 'right');
    }) || (!contact && after.find(ball => ball.id === 'cue')?.x > headString);
  const foul = scratch ? 'scratch' : off.length ? 'off-table' : !crossed ? 'head-string'
    : !shot.breaking && (!contact || !correctFirst) ? (contact ? 'wrong-first' : 'no-contact')
      : !shot.breaking && !pocketed.length && !rails.length ? 'no-rail' : null;
  return { pocketed, off, first, driven: [...driven], foul };
}

function play(m, actor, ballInHand = null) {
  if (ballInHand) m.balls = m.balls.filter(ball => ball.id !== 'cue');
  Object.assign(m, { stage: 'shot', choices: [], actor, ballInHand });
}

function ask(m, actor, choices) {
  Object.assign(m, { stage: 'choice', choices, actor, ballInHand: null });
}

function settleBreak(m, shot, facts) {
  const opponent = otherPlayer(m, shot.id);
  const sunkEight = facts.pocketed.some(ball => ball.id === 8);
  // The pocketed eight is spotted only if the option selected keeps the table.
  if (sunkEight && facts.foul) return ask(m, opponent, ['spot-head', 'rerack']);
  if (sunkEight) return ask(m, shot.id, ['spot', 'rerack']);
  if (facts.off.includes(8)) spot(m, 8);
  if (facts.foul) return ask(m, opponent, facts.foul === 'scratch' ? ['head'] : ['accept', 'head']);
  if (facts.pocketed.length) return play(m, shot.id);
  if (facts.driven.length >= 4) return play(m, opponent);
  m.lastShot.illegalBreak = true;
  ask(m, opponent, ['accept', 'rerack', 'rerack-other']);
}

function settleShot(m, shot, facts) {
  const opponent = otherPlayer(m, shot.id);
  const eight = facts.pocketed.find(ball => ball.id === 8);
  const make = facts.pocketed.some(ball => ball.id === shot.call.ball && ball.pocket === shot.call.pocket);
  if (eight || facts.off.includes(8)) {
    const won = !!eight && make && shot.call.ball === 8 && shot.legal.includes(8) && !facts.foul;
    const winner = won ? shot.id : opponent;
    m.lastShot.eight = won ? 'win' : !eight ? 'off-table' : facts.foul ? 'foul'
      : !shot.legal.includes(8) ? 'early' : 'uncalled';
    m.stage = 'result';
    finish(m, [winner]);
    return;
  }
  if (facts.foul) return play(m, opponent, 'any');
  if (!make) return play(m, opponent);
  if (!m.groups[shot.id]) {
    const group = groupOf(shot.call.ball);
    m.groups[shot.id] = group;
    m.groups[opponent] = otherGroup(group);
  }
  play(m, shot.id);
}

function resolveChoice(m, id, choice) {
  requireMove(m.choices.includes(choice), 'Choose one of the break options.');
  if (choice === 'rerack' || choice === 'rerack-other') {
    m.round++;
    rack(m, choice === 'rerack' ? id : otherPlayer(m, id));
    return;
  }
  if (choice === 'spot' || choice === 'spot-head') spot(m, 8);
  play(m, id, choice === 'head' || choice === 'spot-head' ? 'head' : null);
}

function next(m, players, now) {
  if (m.stage !== 'settling' || now < m.advanceAt) return;
  const { shot, balls, facts } = m.pending;
  delete m.pending;
  m.balls = balls;
  m.offTable.push(...facts.off.filter(id => id !== 'cue' && id !== 8));
  m.lastShot = { id: shot.id, breaking: shot.breaking, call: shot.call, ...facts };
  m.replay = null;
  m.advanceAt = null;
  if (shot.breaking) settleBreak(m, shot, facts);
  else settleShot(m, shot, facts);
  rotateTurn(m);
}

function move(m, id, action, now = Date.now()) {
  requireMove(m.order.includes(id), 'Only the two seated players can play Pool.');
  requireMove(m.phase === 'play' && action.turn === m.turn, 'That turn has ended.');
  requireMove(m.stage !== 'settling' && m.actor === id, 'Wait until the balls stop and it is your turn.');
  if (m.stage === 'choice') {
    requireMove(action.type === 'pool-choice', 'Choose how to continue after the break.');
    resolveChoice(m, id, action.choice);
  } else if (action.type === 'pool-place') {
    setCue(m, action);
  } else if (action.type === 'pool-spot') {
    requireMove(spotCandidates(m, id).includes(action.ball), 'Only the closest legal ball behind the line can be spotted.');
    spot(m, action.ball);
  } else {
    requireMove(action.type === 'pool-shoot', 'Choose a Pool action.');
    launch(m, id, action, now);
  }
  rotateTurn(m);
}

function view(m, id) {
  const legalActions = [];
  const actor = m.phase === 'play' && m.actor === id;
  const placing = !!m.ballInHand;
  const spotBalls = actor ? spotCandidates(m, id) : [];
  if (actor) {
    if (m.stage === 'choice') legalActions.push('pool-choice');
    if (m.stage === 'break' || m.stage === 'shot') {
      if (placing) legalActions.push('pool-place');
      if (m.balls.some(ball => ball.id === 'cue')) legalActions.push('pool-shoot');
      if (spotBalls.length) legalActions.push('pool-spot');
    }
  }
  return {
    ...publicTurn(m), stage: m.stage, table: poolTable, balls: m.balls, groups: m.groups,
    counts: remaining(m), ballInHand: m.ballInHand, lastShot: m.lastShot, replay: m.replay,
    winners: m.winners, legalActions, choices: m.choices, spotBalls,
    callBalls: actor && m.stage === 'shot' ? playableBalls(m, id) : [],
  };
}

function leave(m, id) {
  if (!m.order.includes(id) || m.phase === 'finished') return;
  m.stage = 'result';
  m.replay = null;
  delete m.pending;
  finish(m, [otherPlayer(m, id)]);
  rotateTurn(m);
}

export const pool = { start, move, view, next, leave, simultaneous: true };
