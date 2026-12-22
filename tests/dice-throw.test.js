import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseThrowPath, landingCenter, rebound, throwPaths } from '../src/dice-tray.js';

test('all throw paths enter from the viewport perimeter and rebound into their landing slots', () => {
  const edges = new Set();
  for (const { launch, tiles } of throwPaths) {
    launch.forEach((value, axis) => {
      if (value === 0 || value === 1) edges.add(axis * 2 + value);
    });
    assert.ok(launch.some(value => value === 0 || value === 1));
    for (const [width, height] of [[1440, 900], [375, 667]]) {
      [width, height].forEach((size, axis) => {
        const low = 40, high = size - 40, target = size * .62;
        const sample = progress => rebound(launch[axis], target, low, high, tiles[axis], progress);
        assert.ok(Math.abs(sample(0) - (low + launch[axis] * (high - low))) < 1e-8);
        assert.ok(Math.abs(sample(1) - target) < 1e-8);
        const track = Array.from({ length: 501 }, (_, frame) => sample(frame / 500));
        assert.ok(track.every(value => value >= low && value <= high));
        const reversals = track.slice(1, -1).filter((value, i) =>
          (value - track[i]) * (track[i + 2] - value) < 0);
        assert.equal(reversals.length, Math.abs(tiles[axis]));
        assert.ok(reversals.every(value => Math.min(value - low, high - value) < size * .006));
      });
    }
  }
  assert.equal(edges.size, 4);
});

test('each roll can pick any path except the previous one', () => {
  for (let previous = -1; previous < throwPaths.length; previous++) {
    const expected = throwPaths.map((_, index) => index).filter(index => index !== previous);
    const chosen = expected.map((_, i) => chooseThrowPath(previous, () => (i + .5) / expected.length));
    assert.deepEqual(chosen, expected);
  }
});

test('landing zones cover the viewport and throws have routes around the center', () => {
  for (const [width, height, radius] of [[1440, 900, 58], [375, 667, 43]]) {
    const quadrants = new Set();
    const endpoints = new Set();
    let routesAroundCenter = 0;
    const pad = radius * 1.14;
    for (const path of throwPaths) {
      const target = landingCenter(path, width, height, radius, 1, 1);
      endpoints.add(target.map(Math.round).join(','));
      quadrants.add(2 * Number(target[0] > width / 2) + Number(target[1] > height / 2));
      const nearCenter = Array.from({ length: 201 }, (_, frame) => target.map((end, axis) =>
        rebound(path.launch[axis], end, pad, [width, height][axis] - pad, path.tiles[axis], frame / 200)))
        .some(([x, y]) => Math.abs(x / width - .5) < .12 && Math.abs(y / height - .5) < .12);
      if (!nearCenter) routesAroundCenter++;
    }
    assert.equal(endpoints.size, 12);
    assert.equal(quadrants.size, 4);
    assert.ok(routesAroundCenter >= 8);
  }
});
