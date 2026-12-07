import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFoundryScene } from '../src/scene-document.js';

const mapSize = { width: 800, height: 600 };

function scene(overrides = {}) {
  return {
    name: 'Clocktower',
    ...mapSize,
    padding: 0.25,
    background: { src: 'maps/clocktower.webp' },
    grid: { type: 1, size: 100, distance: 5, units: 'ft', alpha: 0.3 },
    ...overrides,
  };
}

function sceneFile(data = scene()) {
  return new File([JSON.stringify(data)], 'fvtt-Scene-clocktower.json', { type: 'application/json' });
}

test('imports square grid and geometry relative to the background after canvas padding', async () => {
  // The padded 800 × 600 canvas uses a 200 px border on each axis for this grid.
  const imported = await parseFoundryScene(sceneFile(scene({
    walls: [
      { c: [300, 300, 300, 400], sight: 20, move: 20 },
      { c: [400, 300, 400, 400], sight: 0, move: 20 },
      { c: [500, 300, 500, 400], sight: 20, move: 20, door: 1, ds: 1 },
    ],
    lights: [
      { x: 550, y: 450, config: { bright: 10, dim: 20 } },
      { x: 600, y: 450, hidden: true, config: { bright: 5, dim: 10 } },
    ],
    tokens: [
      { name: 'Sentinel', x: 450, y: 350, width: 1, height: 1, hidden: true },
    ],
  })), mapSize);
  assert.equal(imported.name, 'Clocktower');
  assert.equal(imported.grid.size, 100);
  assert.equal(imported.grid.visible, true);
  assert.equal(imported.grid.snap, true);
  assert.equal(imported.grid.opacity, 0.3);
  assert.deepEqual(imported.sceneScale, { distance: 5, unit: 'ft' });
  assert.deepEqual(imported.vision.walls.map(({ a, b, kind, open }) => ({ a, b, kind, open })), [
    { a: { x: 100, y: 100 }, b: { x: 100, y: 200 }, kind: 'wall', open: false },
    { a: { x: 200, y: 100 }, b: { x: 200, y: 200 }, kind: 'barrier', open: false },
    { a: { x: 300, y: 100 }, b: { x: 300, y: 200 }, kind: 'door', open: true },
  ]);
  assert.deepEqual(imported.vision.lights.map(({ x, y, radius }) => ({ x, y, radius })), [
    { x: 350, y: 250, radius: 400 },
  ]);
  assert.deepEqual(imported.tokens.map(({ name, x, y, size, gmOnly }) => ({ name, x, y, size, gmOnly })), [
    { name: 'Sentinel', x: 300, y: 200, size: 1, gmOnly: true },
  ]);
});

test('disables grid display and snapping for a gridless scene', async () => {
  const imported = await parseFoundryScene(sceneFile(scene({
    padding: 0,
    grid: { type: 0, size: 100, distance: 1, units: 'm', alpha: 0.3 },
    walls: [{ c: [50, 50, 50, 100], sight: 20, move: 20 }],
  })), mapSize);
  assert.equal(imported.grid.visible, false);
  assert.equal(imported.grid.snap, false);
  assert.deepEqual(imported.sceneScale, { distance: 1, unit: 'm' });
  assert.deepEqual(imported.vision.walls[0].a, { x: 50, y: 50 });
  assert.deepEqual(imported.vision.walls[0].b, { x: 50, y: 100 });
});

test('scales placeables and the square grid when the background has a different resolution', async () => {
  const imported = await parseFoundryScene(sceneFile(scene({
    padding: 0.25,
    walls: [{ c: [250, 280, 300, 400], sight: 20, move: 20 }],
    lights: [{ x: 350, y: 360, config: { bright: 5, dim: 10 } }],
    tokens: [{ x: 350, y: 350, name: 'Courier', width: 1, height: 1 }],
  })), { width: 1600, height: 1200 });
  assert.equal(imported.grid.size, 200);
  assert.deepEqual(imported.sceneScale, { distance: 5, unit: 'ft' });
  assert.deepEqual(imported.vision.walls[0].a, { x: 100, y: 160 });
  assert.deepEqual(imported.vision.walls[0].b, { x: 200, y: 400 });
  const [{ x: lightX, y: lightY, radius }] = imported.vision.lights;
  assert.deepEqual({ lightX, lightY, radius }, { lightX: 300, lightY: 320, radius: 400 });
  const [{ x: tokenX, y: tokenY, size }] = imported.tokens;
  assert.deepEqual({ tokenX, tokenY, size }, { tokenX: 400, tokenY: 400, size: 1 });
});

test('rejects unusable scene data, mismatched artwork, and a hex grid', async () => {
  await assert.rejects(parseFoundryScene(new File(['{'], 'broken.json'), mapSize), /json/i);
  await assert.rejects(parseFoundryScene(sceneFile({ name: 'Not a scene' }), mapSize), /scene/i);
  await assert.rejects(parseFoundryScene(sceneFile(), { width: 800, height: 500 }), /dimension|aspect|ratio/i);
  await assert.rejects(parseFoundryScene(sceneFile(scene({
    grid: { type: 2, size: 100, distance: 5, units: 'ft' },
  })), mapSize), /hex|grid/i);
});

test('imports standalone token placements without fetching linked assets or retaining actor permissions', async (context) => {
  const fetch = context.mock.method(globalThis, 'fetch', () => {
    throw new Error('Scene import tried to fetch an external asset.');
  });
  const origin = 'https://foundry-fixture.invalid';
  const imported = await parseFoundryScene(sceneFile(scene({
    padding: 0,
    background: { src: `${origin}/secret-map.webp` },
    tokens: [{
      name: 'Courier', x: 100, y: 100, width: 1, height: 1,
      texture: { src: `${origin}/secret-portrait.webp` },
      actorId: 'externalActor', actorLink: true,
      ownership: { default: 3, externalPlayer: 3 },
    }],
  })), mapSize);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(imported.tokens.length, 1);
  const [token] = imported.tokens;
  assert.equal(token.name, 'Courier');
  assert.equal(token.gmOnly ?? false, false);
  assert.equal(token.controllerId ?? null, null);
  assert.equal(token.characterId ?? null, null);
  assert.equal(token.image ?? null, null);
  assert.doesNotMatch(JSON.stringify(imported), /foundry-fixture\.invalid|externalActor|externalPlayer/);
  assert.ok(imported.warnings.length, 'loss of linked token information should be reported');
});
