import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pool, poolShotFacts } from '../supabase/functions/tablewild-tabletop/pool.js';
import { poolTable } from '../supabase/functions/tablewild-tabletop/pool-table.js';

const players = ['a', 'b', 'watch'].map(id => ({ id }));
const cue = { id: 'cue', x: 290, y: 200 };
const solid = { id: 1, x: 400, y: 100 };
const eight = { id: 8, x: 575, y: 185 };
const stripe = { id: 9, x: 600, y: 230 };
const contact = (ball, at = 0.2, x = 350) => ({ type: 'collision', a: 'cue', b: ball, at, ax: x });
const rail = (id, at = 0.3, x = 400) => ({ type: 'rail', id, at, x });
const pocket = (id, name = 'n', at = 0.5) => ({ type: 'pocket', id, pocket: name, at });
const off = id => ({ type: 'off-table', id, at: 0.5 });

function setup() {
  const room = { players };
  pool.start(room);
  return room.match;
}

function shoot(m, id, action, elapsed = 1000) {
  pool.move(m, id, { type: 'pool-shoot', turn: m.turn, ...action }, elapsed);
}

function resolve(m, before, events, { breaking = false, call = { ball: 1, pocket: 'n' }, legal = [1], zone = null } = {}) {
  const after = before.filter(({ id }) => !events.some(e => ['pocket', 'off-table'].includes(e.type) && e.id === id));
  const shot = { id: 'a', breaking, call: breaking ? null : call, legal, zone };
  const facts = poolShotFacts(before, after, events, shot);
  Object.assign(m, { stage: 'settling', advanceAt: 2000, pending: { shot, facts, balls: after } });
  pool.next(m, players, 2000);
  return m;
}

function choose(m, id, choice) {
  pool.move(m, id, { type: 'pool-choice', choice, turn: m.turn });
}

test('eight-ball rack is tight, centered on the foot spot, and uses opposing rear corners', () => {
  for (let sample = 0; sample < 5; sample++) {
    const m = setup();
    assert.deepEqual(m.order, ['a', 'b']);
    const balls = m.balls.filter(ball => ball.id !== 'cue');
    assert.deepEqual(balls.map(ball => ball.id).sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => i + 1));
    assert.deepEqual({ x: balls[0].x, y: balls[0].y }, poolTable.footSpot);
    assert.equal(balls[4].id, 8);
    assert.equal(balls[4].y, poolTable.height / 2);
    assert.notEqual(balls[10].id < 8, balls[14].id < 8);
    assert.ok(balls.every((a, i) => balls.slice(i + 1).every(b => Math.hypot(a.x - b.x, a.y - b.y) >= 2 * poolTable.radius)));
    const cue = m.balls.find(ball => ball.id === 'cue');
    assert.ok(cue.x < poolTable.headString);
    assert.equal(m.stage, 'break');
    assert.deepEqual(m.groups, { a: null, b: null });
  }
});

test('four distinct object balls can legalize an otherwise dry break', () => {
  const before = [cue, solid, eight, stripe, { id: 11, x: 500, y: 250 }];
  const shot = { breaking: true };
  const short = resolve(setup(), before, [contact(1), rail(1), rail(8), rail(9), rail(9), rail('cue')], shot);
  assert.equal(short.stage, 'choice');
  assert.deepEqual(short.choices, ['accept', 'rerack', 'rerack-other']);
  assert.equal(short.actor, 'b');
  assert.ok(short.lastShot.illegalBreak);
  choose(short, 'b', 'rerack-other');
  assert.equal(short.stage, 'break');
  assert.equal(short.actor, 'a');
  assert.equal(short.balls.length, 16);
  const enough = resolve(setup(), before, [contact(1), rail(1), rail(8), rail(9), rail(11)], shot);
  assert.equal(enough.stage, 'shot');
  assert.equal(enough.actor, 'b');
  const made = resolve(setup(), before, [contact(9), pocket(9)], shot);
  assert.equal(made.actor, 'a');
  assert.deepEqual(made.groups, { a: null, b: null });
});

test('eight on the break gives the correct spot and re-break decisions', () => {
  const shot = { breaking: true };
  const before = [cue, solid, eight, stripe];
  const legal = resolve(setup(), before, [contact(1), pocket(8)], shot);
  assert.deepEqual(legal.choices, ['spot', 'rerack']);
  assert.throws(() => choose(legal, 'b', 'spot'), /your turn/);
  choose(legal, 'a', 'spot');
  assert.deepEqual(legal.balls.find(ball => ball.id === 8), { id: 8, ...poolTable.footSpot });
  assert.equal(legal.actor, 'a');
  const scratched = resolve(setup(), before, [contact(1), pocket(8), pocket('cue', 's')], shot);
  assert.deepEqual(scratched.choices, ['spot-head', 'rerack']);
  choose(scratched, 'b', 'spot-head');
  assert.equal(scratched.ballInHand, 'head');
  assert.ok(scratched.balls.some(ball => ball.id === 8));
  assert.ok(!scratched.balls.some(ball => ball.id === 'cue'));
  const flew = resolve(setup(), before, [contact(1), off(8), off(9)], shot);
  assert.deepEqual(flew.choices, ['accept', 'head']);
  assert.ok(flew.balls.some(ball => ball.id === 8));
  assert.ok(!flew.balls.some(ball => ball.id === 9));
  choose(flew, 'b', 'accept');
  assert.equal(flew.ballInHand, null);
  assert.equal(flew.actor, 'b');
});

test('break scratches restrict cue placement to the head area and rotate action tokens', () => {
  const m = resolve(setup(), [cue, solid, eight], [contact(1), pocket('cue')], { breaking: true });
  assert.equal(m.actor, 'b');
  assert.deepEqual(m.choices, ['head']);
  choose(m, 'b', 'head');
  const turn = m.turn;
  const place = (x, y, token = turn) => pool.move(m, 'b', { type: 'pool-place', x, y, turn: token });
  assert.throws(() => place(poolTable.headString, 200), /allowed area/);
  assert.throws(() => place(10, 10), /allowed area/);
  assert.throws(() => shoot(m, 'b', { angle: 0, strength: 1, safety: true }), /Place the cue ball/);
  place(140, 200);
  assert.notEqual(m.turn, turn);
  assert.throws(() => place(150, 200), /turn has ended/);
  place(150, 200, m.turn);
  assert.deepEqual(m.balls.find(ball => ball.id === 'cue'), { id: 'cue', x: 150, y: 200 });
});

test('the first made call assigns groups and safety or a different pocket passes play', () => {
  const before = [cue, solid, eight, stripe];
  const options = { legal: [1, 9] };
  const made = resolve(setup(), before, [contact(9), pocket(1)], options);
  assert.deepEqual(made.groups, { a: 'solids', b: 'stripes' });
  assert.equal(made.actor, 'a');
  const wrongPocket = resolve(setup(), before, [contact(1), pocket(1, 's')], options);
  assert.deepEqual(wrongPocket.groups, { a: null, b: null });
  assert.equal(wrongPocket.actor, 'b');
  const safety = resolve(setup(), before, [contact(1), pocket(1)], { ...options, call: { safety: true } });
  assert.deepEqual(safety.groups, { a: null, b: null });
  assert.equal(safety.actor, 'b');
  assert.ok(!safety.balls.some(ball => ball.id === 1));
});

test('normal fouls give unrestricted ball in hand and enforce ordered contacts', () => {
  const before = [cue, solid, eight, stripe];
  const cases = [
    [[contact(1), pocket(1), pocket('cue')], 'scratch'],
    [[contact(9), contact(1, 0.3), pocket(1)], 'wrong-first'],
    [[rail('cue', 0.1), contact(1)], 'no-rail'],
    [[rail('cue')], 'no-contact'],
  ];
  for (const [events, foul] of cases) {
    const m = resolve(setup(), before, events);
    assert.equal(m.lastShot.foul, foul);
    assert.equal(m.actor, 'b');
    assert.equal(m.ballInHand, 'any');
    assert.deepEqual(m.groups, { a: null, b: null });
    pool.move(m, 'b', { type: 'pool-place', x: 660, y: 240, turn: m.turn });
    assert.ok(m.balls.some(ball => ball.id === 'cue' && ball.x === 660));
  }
  const simultaneous = resolve(setup(), before, [contact(9), contact(1), rail('cue')]);
  assert.equal(simultaneous.lastShot.foul, null);
});

test('play from behind the head string tracks whether the cue crossed before contact', () => {
  const headCue = { ...cue, x: 120 };
  const headBall = { ...solid, x: 145 };
  const before = [headCue, headBall, eight];
  const options = { zone: 'head' };
  const illegal = resolve(setup(), before, [contact(1, 0.2, 132), rail(1)], options);
  assert.equal(illegal.lastShot.foul, 'head-string');
  const banked = resolve(setup(), before, [rail('cue', 0.1, 250), contact(1, 0.3, 132), rail(1, 0.4)], options);
  assert.equal(banked.lastShot.foul, null);
  const canSpot = setup();
  Object.assign(canSpot, { balls: [headCue, headBall, eight], stage: 'shot', actor: 'a', ballInHand: 'head' });
  canSpot.groups = { a: 'solids', b: 'stripes' };
  assert.deepEqual(pool.view(canSpot, 'a').spotBalls, [1]);
  pool.move(canSpot, 'a', { type: 'pool-spot', ball: 1, turn: canSpot.turn });
  assert.equal(canSpot.balls.find(ball => ball.id === 1).x, poolTable.footSpot.x);
});

test('early, wrong-pocket, scratched and off-table eights all lose', () => {
  const outcomes = [
    [[cue, solid, eight], [contact(1), pocket(1), pocket(8)], {}, 'early'],
    [[cue, eight], [contact(8), pocket(8, 's')], { call: { ball: 8, pocket: 'n' }, legal: [8] }, 'uncalled'],
    [[cue, eight], [contact(8), pocket(8), pocket('cue', 's')], { call: { ball: 8, pocket: 'n' }, legal: [8] }, 'foul'],
    [[cue, eight], [contact(8), off(8)], { call: { ball: 8, pocket: 'n' }, legal: [8] }, 'off-table'],
  ];
  for (const [before, events, options, result] of outcomes) {
    const m = resolve(setup(), before, events, options);
    assert.equal(m.phase, 'finished');
    assert.equal(m.lastShot.eight, result);
    assert.deepEqual(m.winners, ['b']);
  }
});

test('legal called eight wins with a cleared assigned group or a cleared group on an open table', () => {
  const before = [cue, eight, stripe];
  for (const groups of [{ a: 'solids', b: 'stripes' }, { a: null, b: null }]) {
    const m = setup();
    Object.assign(m, { groups, balls: before, stage: 'shot', ballInHand: null, actor: 'a' });
    assert.ok(pool.view(m, 'a').callBalls.includes(8));
    resolve(m, before, [contact(8), pocket(8)], { call: { ball: 8, pocket: 'n' }, legal: pool.view(m, 'a').callBalls });
    assert.equal(m.phase, 'finished');
    assert.equal(m.lastShot.eight, 'win');
    assert.deepEqual(m.winners, ['a']);
  }
});

test('server shots use deterministic physics, shared replay, and turn locks across reconnects', () => {
  const m = setup();
  const actor = m.actor;
  const token = m.turn;
  const saved = structuredClone(m);
  const shot = { strength: 1, angle: 0 };
  assert.throws(() => shoot(m, 'watch', shot), /Only the two seated players/);
  shoot(m, actor, shot);
  shoot(saved, actor, shot);
  assert.deepEqual(m.replay, saved.replay);
  assert.deepEqual(m.pending, saved.pending);
  assert.ok(m.replay.frames.length > 5);
  assert.ok(JSON.stringify(m.replay).length < 25000);
  assert.notEqual(m.turn, token);
  assert.throws(() => shoot(m, actor, shot), /balls stop/);
  assert.ok(!('pending' in pool.view(m, actor)));
  assert.deepEqual(pool.view(m, 'watch').legalActions, []);
  assert.deepEqual(pool.view(m, 'watch').replay, pool.view(JSON.parse(JSON.stringify(m)), actor).replay);
  pool.next(m, players, m.advanceAt - 1);
  assert.equal(m.stage, 'settling');
  const after = m.advanceAt;
  pool.next(m, players, after);
  pool.next(saved, players, after);
  assert.deepEqual(m.balls, saved.balls);
  assert.deepEqual(m.lastShot, saved.lastShot);
  assert.equal(m.replay, null);
  assert.equal(m.lastShot.foul, null);
});

test('physics sends the called ball to the indicated pocket and resolves a legal win', () => {
  const m = setup();
  m.balls = [{ id: 'cue', x: 400, y: 150 }, { id: 8, x: 400, y: 55 }, stripe];
  Object.assign(m, { stage: 'shot', actor: 'a', groups: { a: 'solids', b: 'stripes' }, ballInHand: null });
  assert.throws(() => shoot(m, 'a', { angle: -90, strength: 0.65 }), /Call an eligible ball/);
  shoot(m, 'a', { angle: -90, strength: 0.65, ball: 8, pocket: 'n' });
  pool.next(m, players, m.advanceAt);
  assert.deepEqual(m.lastShot.pocketed, [{ id: 8, pocket: 'n' }]);
  assert.deepEqual(m.winners, ['a']);
});
