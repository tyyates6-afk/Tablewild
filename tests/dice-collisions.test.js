import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDiceContacts } from '../src/dice-collisions.js';

function die(x, vx, value, fixed = false) {
  return {
    x, y: 100, vx, vy: 0, contact: 20, value, fixed,
    minX: 20, maxX: 300, minY: 20, maxY: 200,
    offsetX: 0, offsetY: 0, kickX: 0, kickY: 0, tumbleX: 0, tumbleY: 0,
  };
}

test('intersecting throws separate and rebound with opposite tumble without changing their faces', () => {
  const left = die(110, 3, 1);
  const right = die(142, -3, 4);
  resolveDiceContacts([left, right]);
  assert.ok(right.x - left.x >= 40);
  assert.ok(left.vx < 0 && right.vx > 0);
  assert.ok(left.tumbleY > 0 && right.tumbleY < 0);
  assert.deepEqual([left.value, right.value], [1, 4]);
});

test('a moving die bounces off a resting die and leaves its pose intact', () => {
  const moving = die(100, 4, 3);
  const resting = die(130, 0, 2, true);
  const before = { ...resting };
  resolveDiceContacts([moving, resting]);
  assert.ok(moving.vx < 0);
  assert.ok(resting.x - moving.x >= 40);
  assert.deepEqual(resting, before);
});
