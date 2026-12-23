import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { diceModelNames, interpolateDiePose, poseQuaternion, readDie } from '../src/dice-model.js';
import { visualDice } from '../src/dice-tray.js';

const faceModels = diceModelNames.filter(name => name !== 'd4');

function project(geometry, pose) {
  return Array.from({ length: geometry.position.length / 3 }, (_, i) =>
    [0, 1, 2].map(axis => pose.reduce((sum, column, k) =>
      sum + column[axis] * geometry.position[3 * i + k], 0)));
}

for (const name of faceModels) {
  test(name + ' exports a flat resting face and upright center engraving for every value', async () => {
    const bytes = await readFile(new URL(`../assets/dice/${name}.glb`, import.meta.url));
    const { parts: [body, engravings], faces } = readDie(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), name);
    assert.ok(bytes.length < 160_000);
    assert.notDeepEqual(body.color, engravings.color);
    const upVectors = new Set();
    for (const [label, pose] of faces) {
      const bodyPoints = project(body, pose);
      const numberPoints = project(engravings, pose);
      const lowest = Math.min(...bodyPoints.map(point => point[1]));
      const highest = Math.max(...bodyPoints.map(point => point[1]));
      let area = 0;
      for (let i = 0; i < body.index.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map(k => bodyPoints[body.index[i + k]]);
        if ([a, b, c].every(point => Math.abs(point[1] - lowest) < .0001)) {
          area += Math.abs((b[0]-a[0]) * (c[2]-a[2]) - (c[0]-a[0]) * (b[2]-a[2])) / 2;
        }
      }
      assert.ok(area > .12, name + ' ' + label + ' must rest on the opposite face');
      assert.ok(Math.abs(highest + lowest) < .0001, name + ' ' + label + ' top and bottom are parallel');
      const top = numberPoints.filter(point => Math.abs(point[1] - highest) < .0001);
      assert.ok(top.length >= 4 && top.every(([x,, z]) => Math.hypot(x, z) < .55), name + ' ' + label);
      upVectors.add(pose.map(column => column[1].toFixed(4)).join(','));
    }
    assert.equal(upVectors.size, faces.size);
  });
}

test('all 100 percentile results map to the proper tens and ones assets', () => {
  for (let value = 1; value <= 100; value++) {
    const { result } = visualDice({ dice: [{ sides: 100, value }] }, 12);
    const [tens, ones] = String(value % 100).padStart(2, '0');
    assert.deepEqual(result.map(die => [die.asset, die.label]),
      [['d10-tens', tens + '0'], ['d10-ones', ones]]);
  }
  const { result } = visualDice({ dice: [{ sides: 10, value: 10 }, { sides: 7, value: 7 }] }, 12);
  assert.deepEqual(result.map(die => [die.asset, die.label]), [['d10', '10'], [null, '7']]);
});

test('preview transitions reach each authoritative model pose without changing its handedness', async () => {
  for (const name of diceModelNames) {
    const bytes = await readFile(new URL(`../assets/dice/${name}.glb`, import.meta.url));
    const { faces } = readDie(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), name);
    const start = poseQuaternion(faces.values().next().value);
    for (const [label, pose] of faces) {
      const result = poseQuaternion(pose);
      const midpoint = interpolateDiePose(start, result, .5);
      for (const column of midpoint) assert.ok(Math.abs(Math.hypot(...column) - 1) < 1e-6);
      const end = interpolateDiePose(start, result, 1).flat();
      assert.ok(pose.flat().every((value, i) => Math.abs(value - end[i]) < 1e-6), name + ' ' + label);
    }
  }
});
