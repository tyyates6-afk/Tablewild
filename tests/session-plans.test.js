import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editSessionPlans, exportTable, importTable, readSceneSequence, readSessionPlans } from '../src/storage.js';
import { liveDelta, toLiveState } from '../src/live.js';

const activeId = '00000000-0000-4000-8000-000000000001';
const bridgeId = '00000000-0000-4000-8000-000000000002';
const gateId = '00000000-0000-4000-8000-000000000003';

function campaign() {
  return {
    mapName: 'Inn',
    mapKind: 'blank',
    sceneId: activeId,
    scenes: [{ sceneId: bridgeId, mapName: 'Bridge', mapKind: 'blank' }, { sceneId: gateId, mapName: 'Gate', mapKind: 'blank' }],
    sceneSequence: { entries: [activeId, bridgeId], next: 1 },
  };
}

test('branching and switching preserve the independent route and progress of each plan', () => {
  const initial = campaign();
  const branched = { ...initial, ...editSessionPlans(initial, { action: 'branch', name: 'Gate detour' }) };
  assert.equal(branched.sessionPlans.name, 'Gate detour');
  assert.deepEqual(branched.sceneSequence, initial.sceneSequence);
  assert.notEqual(branched.sceneSequence.entries, initial.sceneSequence.entries);

  const revised = { ...branched, sceneSequence: { entries: [activeId, gateId], next: 2 } };
  const main = { ...revised, ...editSessionPlans(revised, { action: 'switch', id: 'default' }) };
  assert.deepEqual(main.sceneSequence, initial.sceneSequence);
  const returned = editSessionPlans(main, { action: 'switch', id: branched.sessionPlans.id });
  assert.deepEqual(returned.sceneSequence, revised.sceneSequence);
  assert.throws(() => editSessionPlans(main, { action: 'branch', name: ' gate detour ' }), /already has that name/);
});

test('backup round-trip retains plan names and trims deleted scenes and their progress', async () => {
  const initial = campaign();
  assert.equal(readSessionPlans(initial).name, 'Main session');
  const branched = { ...initial, ...editSessionPlans(initial, { action: 'new', name: 'Gate detour' }) };
  const revised = { ...branched, sceneSequence: { entries: [activeId, gateId], next: 2 },
    scenes: initial.scenes.filter(({ sceneId }) => sceneId !== gateId) };
  const restored = await importTable(await exportTable(revised));
  assert.deepEqual(restored.sceneSequence, { entries: [activeId], next: 1 });
  assert.equal(restored.sessionPlans.name, 'Gate detour');
  assert.deepEqual(restored.sessionPlans.alternatives, [{ id: 'default', name: 'Main session', ...initial.sceneSequence }]);
  assert.deepEqual(readSceneSequence({ ...initial, sceneSequence: undefined }), { entries: [], next: 0 });
});

test('session plan changes stay in private campaign storage', () => {
  const initial = campaign();
  const updated = { ...initial, ...editSessionPlans(initial, { action: 'branch', name: 'Secret alternate' }) };
  const dimensions = { width: 900, height: 600 };
  const live = toLiveState(updated, dimensions);
  assert.equal(Object.hasOwn(live, 'sessionPlans'), false);
  assert.equal(Object.hasOwn(live, 'sceneSequence'), false);
  assert.equal(liveDelta(initial, updated, dimensions), null);
});
