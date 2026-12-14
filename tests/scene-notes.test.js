import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveDelta, toLiveState } from '../src/live.js';
import { exportTable, importTable, parseSceneNotes } from '../src/storage.js';

const activeId = '00000000-0000-4000-8000-000000000001';
const nextId = '00000000-0000-4000-8000-000000000002';
const dimensions = { width: 900, height: 600 };

function campaignScenes() {
  return {
    sceneId: activeId,
    mapName: 'Bridge',
    mapKind: 'blank',
    gmNotes: '  Open with the bridge toll.\n\nIf the table waits, advance the clock.',
    scenes: [{
      sceneId: nextId,
      mapName: 'Gate',
      mapKind: 'blank',
      gmNotes: 'Bring in the courier after dusk.',
    }],
  };
}

test('preserves the GM note for each scene in a v1 backup', async () => {
  const original = campaignScenes();
  const backup = await exportTable(original);
  const restored = await importTable(backup);
  const document = JSON.parse(await backup.text());

  assert.equal(document.version, 1);
  assert.equal(restored.sceneId, activeId);
  assert.equal(restored.gmNotes, original.gmNotes);
  assert.equal(restored.scenes[0].sceneId, nextId);
  assert.equal(restored.scenes[0].gmNotes, original.scenes[0].gmNotes);
});

test('restores empty notes from older backups and validates note text', async () => {
  const backup = await exportTable(campaignScenes());
  const document = JSON.parse(await backup.text());
  delete document.gmNotes;
  delete document.scenes[0].gmNotes;

  const restored = await importTable(new Blob([JSON.stringify(document)]));
  assert.equal(restored.gmNotes, '');
  assert.equal(restored.scenes[0].gmNotes, '');
  assert.equal(parseSceneNotes(null), '');
  assert.equal(parseSceneNotes('x'.repeat(8000)).length, 8000);
  assert.throws(() => parseSceneNotes('x'.repeat(8001)), /8000 characters/);
  assert.throws(() => parseSceneNotes({ text: 'invalid' }), /must be text/);
});

test('keeps notes out of live snapshots and scene changes', () => {
  const original = campaignScenes();
  const live = toLiveState(original, dimensions);
  const next = { ...original, ...original.scenes[0], scenes: [] };
  const update = liveDelta(original, next, dimensions);

  assert.equal(Object.hasOwn(live, 'gmNotes'), false);
  assert.equal(Object.hasOwn(live, 'scenes'), false);
  assert.equal(Object.hasOwn(update.apply(live), 'gmNotes'), false);
  assert.equal(liveDelta(original, { ...original, gmNotes: 'Changed prep' }, dimensions), null);
});
