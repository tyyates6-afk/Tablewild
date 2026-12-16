import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createTokenPreset } from '../src/party-tools.js';
import { exportTable, importTable } from '../src/storage.js';
import { adjustTokenHealth, parseTokenCombat, tokenHealth } from '../supabase/functions/tablewild-live/combat-data.js';
import { applySheetAction } from '../supabase/functions/tablewild-live/sheet-actions.js';

const roomId = 'afe7de3b-b8f0-4984-943d-7646fd086847';
const characterId = 'ae1578fc-ccef-45e2-8cdf-610b0b27957a';
const sceneId = '4ffd1012-be19-4dd0-ae06-f8fc973f0273';
const token = { id: 'keeper', name: 'Keeper', x: 128, y: 128, size: 1, color: '#77d7be', hp: 8, maxHp: 10, tempHp: 5 };

test('temporary points are replaced, absorb damage first, and do not absorb healing', () => {
  const table = { tokens: [token] };
  const assigned = adjustTokenHealth(table, token.id, 14, 'temp');
  assert.deepEqual(tokenHealth(assigned.tokens[0]), { hp: 8, maxHp: 10, tempHp: 14 });
  const absorbed = adjustTokenHealth(assigned, token.id, 7, 'damage');
  assert.deepEqual(tokenHealth(absorbed.tokens[0]), { hp: 8, maxHp: 10, tempHp: 7 });
  const healed = adjustTokenHealth(absorbed, token.id, 99, 'heal');
  assert.deepEqual(tokenHealth(healed.tokens[0]), { hp: 10, maxHp: 10, tempHp: 7 });
  const harmed = adjustTokenHealth(healed, token.id, 12, 'damage');
  assert.deepEqual(tokenHealth(harmed.tokens[0]), { hp: 5, maxHp: 10, tempHp: 0 });
  assert.equal(adjustTokenHealth(table, token.id, 0, 'temp').tokens[0].tempHp, 0);
  assert.equal(token.tempHp, 5);
});

test('direct and sheet-action damage follow the same rules and share the linked sheet pool', () => {
  const character = { id: characterId, ownerId: null, fields: { name: 'Keeper', hp: '8', maxHp: '10', tempHp: '4' } };
  const placed = { ...token, characterId, hp: null, maxHp: null, tempHp: undefined };
  const copy = { ...placed, id: 'keeper-other-scene' };
  const table = { sceneId, mapVersion: null, tokens: [placed], characters: [character] };
  const entry = { id: crypto.randomUUID(), action: { sceneId, mapVersion: null, amount: { total: 12 }, save: {}, outcome: 'damage' } };
  const direct = adjustTokenHealth(table, token.id, 6, 'damage');
  const action = applySheetAction(table, entry, { tokenId: token.id, portion: 'half' });
  assert.deepEqual(action.tokens, direct.tokens);
  assert.deepEqual(action.characters, direct.characters);
  assert.equal(action.characters[0].fields.tempHp, '0');
  assert.equal(action.characters[0].fields.hp, '6');
  assert.equal(tokenHealth(copy, action.characters[0]).tempHp, 0);
  assert.equal(applySheetAction(table, action.entry, { tokenId: token.id, portion: 'half' }), null);
  assert.equal(character.fields.tempHp, '4');
});

test('backups round-trip temporary HP and legacy tokens default to a zero pool', async () => {
  const backup = await exportTable({ mapKind: 'blank', mapName: 'Arena', tokens: [token] });
  const restored = await importTable(backup);
  assert.equal(restored.tokens[0].tempHp, 5);
  const legacy = JSON.parse(await backup.text());
  delete legacy.tokens[0].tempHp;
  assert.equal(tokenHealth((await importTable(new Blob([JSON.stringify(legacy)]))).tokens[0]).tempHp, 0);
  assert.throws(() => parseTokenCombat({ tempHp: -1 }), /Temporary HP/);
  assert.throws(() => parseTokenCombat({ tempHp: 100000 }), /Temporary HP/);
  assert.equal(createTokenPreset('Guard', token).members[0].tempHp, undefined);
});

test('the live GM health route re-reads a conflicting revision and applies a retried operation once', async (t) => {
  const gmKey = 'c'.repeat(64);
  const playerKey = 'b'.repeat(64);
  const spectatorKey = 'e'.repeat(64);
  const hash = (key) => createHash('sha256').update(key).digest('hex');
  const character = { id: characterId, ownerId: null, fields: { name: 'Keeper', hp: '8', maxHp: '10', tempHp: '7' } };
  let state = { sceneId, mapVersion: null, grid: { size: 64 }, tokens: [{ ...token, characterId }], characters: [character] };
  let revision = 1;
  let raced = false;
  let handler;
  const originalDeno = globalThis.Deno;
  globalThis.Deno = {
    env: { get: (key) => ({ SUPABASE_URL: 'https://fixture.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture-only' })[key] },
    serve: (callback) => { handler = callback; },
  };
  t.after(() => { if (originalDeno) globalThis.Deno = originalDeno; else delete globalThis.Deno; });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const params = new URL(url).searchParams;
    if (init.method === 'PATCH') {
      if (!raced) {
        raced = true;
        revision += 1;
        state.characters[0].fields.tempHp = '4';
        return Response.json([]);
      }
      assert.equal(params.get('revision'), 'eq.' + revision);
      ({ state, revision } = JSON.parse(init.body));
      return Response.json([{ revision }]);
    }
    if (params.get('select') === 'state,revision') return Response.json([{ state, revision }]);
    return Response.json([{
      id: roomId, name: 'Arena', revision, owner_hash: hash(gmKey), invite_hash: hash(spectatorKey),
      player_invites: [{ id: crypto.randomUUID(), name: 'Player', hash: hash(playerKey) }],
    }]);
  });
  await import('../supabase/functions/tablewild-live/index.ts');

  const action = { id: crypto.randomUUID(), tokenId: token.id, amount: 6, operation: 'damage', sceneId, mapVersion: null };
  const post = (key, data = action) => handler(new Request(`http://localhost/?action=token-health&room=${roomId}`, {
    method: 'POST', headers: { 'X-Tablewild-Key': key }, body: JSON.stringify(data),
  }));
  assert.equal((await post(playerKey)).status, 403);
  assert.equal((await post(spectatorKey)).status, 403);
  assert.equal((await post(gmKey, { ...action, sceneId: null })).status, 409);
  assert.equal((await post(gmKey, { ...action, mapVersion: crypto.randomUUID() })).status, 409);
  assert.equal((await post(gmKey)).status, 200);
  assert.equal(state.tokens[0].hp, 6);
  assert.equal(state.characters[0].fields.tempHp, '0');
  assert.equal(revision, 3);
  assert.equal((await post(gmKey)).status, 200);
  assert.equal(state.tokens[0].hp, 6);
  assert.equal(revision, 3);

  const response = await handler(new Request(`http://localhost/?action=state&room=${roomId}`, {
    headers: { 'X-Tablewild-Key': spectatorKey },
  }));
  assert.equal(response.status, 200);
  const projected = (await response.json()).state;
  assert.equal(projected.tokens[0].tempHp, undefined);
  assert.equal(projected.healthUpdates, undefined);
});
