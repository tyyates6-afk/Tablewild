import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { faceMatrix, readDie } from '../src/dice-model.js';
import { evaluateRoll } from '../supabase/functions/tablewild-live/dice-engine.js';
import { makeChatEntry, chatForViewer } from '../supabase/functions/tablewild-live/chat-data.js';

const bytes = await readFile(new URL('../assets/dice/d4.glb', import.meta.url));
const model = readDie(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));

// Engraving rim vertex counts and left bounds measured on the visually
// verified upright faces. A new mesh or rotated glyph needs recalibration.
for (const [value, count, left] of [[1,4,-.077], [2,89,-.176], [3,147,-.158], [4,16,-.189]]) {
  test('d4 result ' + value + ' points the matching engraving at the viewer', () => {
    const roll = evaluateRoll('d4+5', { random: () => (value - .5) / 4 });
    assert.equal(roll.total, value + 5);
    const matrix = faceMatrix(roll.dice[0].value, v => v);
    const { position } = model[1];
    const rim = [];
    for (let i = 0; i < position.length; i += 3) {
      const [x,y,z] = [0,1,2].map(k => matrix[k] * position[i] +
        matrix[k+3] * position[i+1] + matrix[k+6] * position[i+2]);
      if (z > .34) rim.push([x,y]);
    }
    assert.equal(rim.length, count);
    assert.ok(Math.abs(Math.min(...rim.map(p => p[0])) - left) < .001);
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
