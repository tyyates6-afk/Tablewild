import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DELETED_SCENE_LIMIT, exportTable, readDeletedScenes, recoverScene, trashScene } from '../src/storage.js';
import { liveDelta, toLiveState } from '../src/live.js';

const activeId = '00000000-0000-4000-8000-000000000001';
const deletedId = '00000000-0000-4000-8000-000000000002';
const mapId = '00000000-0000-4000-8000-000000000003';
const dimensions = { width: 900, height: 600 };

function campaign() {
  return { mapName: 'Inn', mapKind: 'blank', sceneId: activeId, scenes: [], sceneSequence: { entries: [activeId], next: 1 } };
}

test('restores a complete deleted scene as inactive and keeps the current session position', () => {
  const scene = {
    sceneId: deletedId, mapName: 'Old well', mapKind: 'upload', mapVersion: mapId,
    mapFile: new Blob([new Uint8Array([42])], { type: 'image/png' }),
    sceneFolder: 'Dungeon', gmNotes: 'Keep the secret door hidden.',
    tokens: [{ id: 'scout', name: 'Scout', x: 32, y: 48 }],
    vision: { fog: true, walls: [{ kind: 'wall', x1: 0, y1: 0, x2: 100, y2: 50 }] },
  };
  const original = campaign();
  const table = { ...original, ...trashScene(original, scene) };
  const patch = recoverScene(table, table.deletedScenes[0].id);
  const restored = { ...table, ...patch };
  assert.deepEqual(restored.scenes, [scene]);
  assert.equal(restored.scenes[0].mapFile, scene.mapFile);
  assert.equal(restored.sceneId, activeId);
  assert.deepEqual(restored.sceneSequence, original.sceneSequence);
  assert.deepEqual(restored.deletedScenes, []);
  assert.throws(() => recoverScene(restored, table.deletedScenes[0].id), /no longer available/);
});

test('keeps a bounded local recycle history without publishing its records', async () => {
  const original = campaign();
  assert.deepEqual(readDeletedScenes(original), []);
  let table = original;
  for (let index = 0; index <= DELETED_SCENE_LIMIT; index++) {
    table = { ...table, ...trashScene(table, { sceneId: crypto.randomUUID(), mapName: `Private scene ${index}`, mapKind: 'blank' }) };
  }
  assert.equal(table.deletedScenes.length, DELETED_SCENE_LIMIT);
  assert.equal(table.deletedScenes[0].scene.mapName, `Private scene ${DELETED_SCENE_LIMIT}`);
  assert.equal(table.deletedScenes.at(-1).scene.mapName, 'Private scene 1');
  assert.equal(Object.hasOwn(toLiveState(table, dimensions), 'deletedScenes'), false);
  assert.equal(liveDelta(original, table, dimensions), null);
  const backup = JSON.parse(await (await exportTable(table)).text());
  assert.equal(Object.hasOwn(backup, 'deletedScenes'), false);
});
