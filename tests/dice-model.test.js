import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { d4OverheadPose, d4RestPose, readDie } from '../src/dice-model.js';
import { evaluateRoll, previewDice } from '../supabase/functions/tablewild-live/dice-engine.js';
import { makeChatEntry, chatForViewer } from '../supabase/functions/tablewild-live/chat-data.js';

const bytes = await readFile(new URL('../assets/dice/d4.glb', import.meta.url));
const model = readDie(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));

// Each group of three matching numerals has a distinct triangle count.
// These totals come from the four visually verified tip orientations.
for (const [value, expected] of [[1,32], [2,795], [3,1317], [4,135]]) {
  test('d4 result ' + value + ' puts all three matching engravings at the top', () => {
    const roll = evaluateRoll('d4+5', { random: () => (value - .5) / 4 });
    assert.equal(roll.total, value + 5);
    const columns = d4RestPose(model.tips[roll.dice[0].value - 1]);
    const height = columns.map(column => column[1]);
    const { position, index } = model.parts[1];
    const upper = index.filter(i => height.reduce((sum, h, k) =>
      sum + h * position[3*i + k], 0) > .3);
    assert.equal(upper.length / 3, expected);

    const body = model.parts[0];
    const camera = d4OverheadPose(columns);
    const apex = [];
    for (let i = 0; i < body.position.length; i += 3) {
      const point = [0, 1, 2].map(axis => camera.reduce((sum, column, k) =>
        sum + column[axis] * body.position[i + k], 0));
      if (point[2] > .99) apex.push(point);
    }
    assert.ok(apex.length > 0);
    assert.ok(apex.every(([x, y]) => Math.hypot(x, y) < .02), 'beveled apex is centered in the overhead view');

    const ground = Math.min(...Array.from(body.index, i => height.reduce((sum, h, k) =>
      sum + h * body.position[3*i + k], 0)));
    let contactArea = 0;
    for (let i = 0; i < body.index.length; i += 3) {
      const corners = Array.from(body.index.slice(i, i + 3), vertex =>
        [0, 1, 2].map(axis => columns.reduce((sum, column, k) =>
          sum + column[axis] * body.position[3*vertex + k], 0)));
      if (!corners.every(([,y]) => Math.abs(y - ground) < .0001)) continue;
      const [[ax,,az], [bx,,bz], [cx,,cz]] = corners;
      contactArea += Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
    }
    // The flat portion of the bevelled base spans a broad area.
    assert.ok(contactArea > .85, `expected a flat base, got area ${contactArea}`);
  });
}

test('mixed public dice retain the authoritative results and color for all viewers', () => {
  const sides = [4,6,8,10,12,20,100];
  const author = { id: 'player', name: 'Player', color: '#7744ee' };
  const entry = makeChatEntry({ id: crypto.randomUUID(), kind: 'roll', audience: 'public',
    expression: sides.map(n => 'd' + n).join('+') }, author);
  assert.deepEqual(entry.result.dice.map(d => d.sides), sides);
  assert.equal(entry.result.color, author.color);
  assert.equal(entry.result.total, entry.result.dice.reduce((sum, d) => sum + d.value, 0));
  for (const viewer of ['gm','player','peer']) {
    const [copy] = JSON.parse(JSON.stringify(chatForViewer([entry], viewer)));
    assert.deepEqual(copy.result, entry.result);
  }
  const blind = { ...entry, audience: 'blind' };
  assert.equal(chatForViewer([blind], 'player')[0].result, undefined);
  assert.deepEqual(chatForViewer([blind], 'peer'), []);
  assert.deepEqual(chatForViewer([blind], 'gm')[0].result, entry.result);
});

test('corrupt model data is rejected for procedural fallback', () => {
  assert.throws(() => readDie(new ArrayBuffer(32)), /Invalid dice GLB/);
});

test('pending previews use the dice expression without generating results', () => {
  assert.deepEqual(previewDice('2d4 + d100 + 3'), [{ sides: 4 }, { sides: 4 }, { sides: 100 }]);
  assert.deepEqual(previewDice('d20', 'advantage'), [{ sides: 20 }, { sides: 20 }]);
  assert.deepEqual(previewDice('d20! + 2', 'advantage'), [{ sides: 20 }]);
  assert.equal(previewDice('100d4').length, 12);
  assert.throws(() => previewDice('d4 +'));
});
