import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readDie } from '../src/dice-model.js';
import { evaluateRoll } from '../supabase/functions/tablewild-live/dice-engine.js';
import { makeChatEntry, chatForViewer } from '../supabase/functions/tablewild-live/chat-data.js';

const bytes = await readFile(new URL('../assets/dice/d4.glb', import.meta.url));
const model = readDie(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));

// Each group of three matching numerals has a distinct triangle count.
// These totals come from the four visually verified tip orientations.
for (const [value, expected] of [[1,32], [2,795], [3,1317], [4,135]]) {
  test('d4 result ' + value + ' puts all three matching engravings at the top', () => {
    const roll = evaluateRoll('d4+5', { random: () => (value - .5) / 4 });
    assert.equal(roll.total, value + 5);
    const columns = model.tips[roll.dice[0].value - 1];
    const { position, index } = model.parts[1];
    // Undo the preview camera elevation to measure height above the table.
    const height = columns.map(([,y,z]) => .90733 * y + .42041 * z);
    const upper = index.filter(i => height.reduce((sum, h, k) =>
      sum + h * position[3*i + k], 0) > .3);
    assert.equal(upper.length / 3, expected);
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
