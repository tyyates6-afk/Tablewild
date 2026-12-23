import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL_STEP, createBallState, simulateBalls, stepBalls } from '../supabase/functions/tablewild-tabletop/ball-physics.js';

const box = { width: 200, height: 100 };

test('sweeps fast discs, resolves collisions before rails and records ordered contact positions', () => {
  const discs = [
    { id: 'cue', x: 25, y: 50, vx: 18000, radius: 5 },
    { id: 'object', x: 80, y: 50, radius: 5 },
  ];
  const options = { ...box, restitution: 1, maxSteps: 2, sampleEvery: 1, trace: true };
  const result = simulateBalls(discs, options);
  assert.deepEqual(simulateBalls(discs, options), result);
  assert.equal(discs[0].x, 25);
  assert.deepEqual(result.events.slice(0, 2).map(event => event.type), ['collision', 'rail']);
  const { at, ...impact } = result.events[0];
  assert.deepEqual(impact, {
    type: 'collision', a: 'cue', b: 'object', ax: 70, ay: 50, bx: 80, by: 50,
  });
  assert.ok(Math.abs(at - 0.0025) < 1e-10);
  assert.equal(result.events[1].id, 'object');
  assert.equal(result.events[1].side, 'right');
  assert.equal(result.events[1].x, 195);
  assert.ok(result.events.every((event, i) => !i || event.at >= result.events[i - 1].at));
  assert.equal(result.frames.length, 3);
});

test('a pocket removes a swept ball and retains its identity in contact and exit records', () => {
  const result = simulateBalls([{ id: 'ball', x: 45, y: 50, radius: 5, vx: 15000 }], {
    ...box, pockets: [{ id: 'middle', x: 125, y: 50, radius: 9 }], sampleEvery: 1, trace: true,
  });
  assert.equal(result.exits[0].type, 'pocket');
  assert.equal(result.exits[0].pocket, 'middle');
  assert.equal(result.events[0].x, 116);
  assert.deepEqual(result.frames.at(-1), [null]);
  assert.ok(result.settled);
});

test('open edges wait until the disc clears, while solid portions bounce', () => {
  const options = {
    ...box, restitution: 1, trace: true,
    edges: { right: { type: 'rail', openings: [{ min: 40, max: 60, type: 'out' }] } },
  };
  const state = createBallState([
    { id: 'exit', x: 190, y: 50, radius: 5, vx: 1200 },
    { id: 'bounce', x: 190, y: 20, radius: 5, vx: 1200 },
  ]);
  stepBalls(state, options);
  assert.deepEqual(state.exits, []);
  assert.equal(state.balls[0].x, 200);
  assert.equal(state.balls[1].vx, -1200);
  stepBalls(state, options);
  assert.equal(state.balls[0].x, 205);
  assert.equal(state.exits[0].side, 'right');
  assert.equal(state.exits[0].type, 'out');
});

test('kinematic mallets retain velocity and strike fast pucks into a goal opening', () => {
  const state = createBallState([
    { id: 'mallet', x: 44, y: 50, vx: 12000, radius: 8, kinematic: true },
    { id: 'puck', x: 105, y: 50, radius: 3 },
  ]);
  stepBalls(state, {
    ...box, restitution: 1, trace: true,
    edges: { right: { type: 'rail', openings: [{ id: 'teal', min: 35, max: 65, type: 'goal' }] } },
  });
  assert.equal(state.balls[0].vx, 12000);
  assert.equal(state.balls[0].x, 144);
  assert.equal(state.events[0].type, 'collision');
  assert.equal(state.exits[0].type, 'goal');
  assert.equal(state.exits[0].pocket, 'teal');
  assert.ok(state.exits[0].at < BALL_STEP);
});

test('friction reaches a settled state without adding motion to stationary discs', () => {
  const result = simulateBalls([
    { id: 'moving', x: 40, y: 10, vx: 100 },
    { id: 'still', x: 30, y: 30 },
  ], { ...box, friction: 100, stopSpeed: 0.1 });
  assert.ok(result.settled);
  assert.equal(result.steps, 120);
  assert.equal(result.balls[0].vx, 0);
  assert.equal(result.balls[1].x, 30);
});
