import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

test('concurrent live posts keep separate authoritative rolls and group dice within one post', async (t) => {
  const roomId = randomUUID();
  const alice = { id: randomUUID(), name: 'Alice', key: 'a'.repeat(64), color: '#5a1c95', sheet: randomUUID() };
  const bob = { id: randomUUID(), name: 'Bob', key: 'b'.repeat(64), color: '#f5a94e', sheet: randomUUID() };
  const gmKey = 'c'.repeat(64);
  const hash = key => createHash('sha256').update(key).digest('hex');
  let state = { characters: [alice, bob].map(player => ({
    id: player.sheet, ownerId: player.id, fields: { name: player.name, initiative: '2' },
  })) };
  let revision = 1;
  let handler;
  const originalDeno = globalThis.Deno;
  globalThis.Deno = {
    env: { get: key => ({ SUPABASE_URL: 'https://fixture.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture' })[key] },
    serve: callback => { handler = callback; },
  };
  t.after(() => { if (originalDeno) globalThis.Deno = originalDeno; else delete globalThis.Deno; });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const params = new URL(url).searchParams;
    if (init.method === 'PATCH') {
      if (params.get('revision') !== 'eq.' + revision) return Response.json([]);
      ({ state, revision } = JSON.parse(init.body));
      return Response.json([{ revision }]);
    }
    if (params.get('select') === 'state,revision') return Response.json([{ state, revision }]);
    return Response.json([{
      id: roomId, revision, owner_hash: hash(gmKey),
      player_invites: [alice, bob].map(({ id, name, key, color }) => ({ id, name, color, hash: hash(key) })),
    }]);
  });
  await import('../supabase/functions/tablewild-live/index.ts');

  const url = `http://localhost/?action=chat&room=${roomId}`;
  const post = async (author, input) => {
    const id = randomUUID();
    const response = await handler(new Request(url, {
      method: 'POST', headers: { 'X-Tablewild-Key': author.key },
      body: JSON.stringify({ id, kind: 'roll', audience: 'public', diceColor: '#ffffff', ...input }),
    }));
    const message = await response.json();
    assert.equal(response.status, 200, message.error);
    assert.equal(message.entry.id, id);
    assert.equal(message.entry.authorId, author.id);
    assert.equal(message.entry.result.color, author.color);
    return message.entry;
  };
  const entries = await Promise.all([
    post(alice, { expression: 'd4' }), post(alice, { expression: 'd4' }), post(bob, { expression: '2d20' }),
  ]);
  assert.deepEqual(entries.map(entry => entry.result.dice.length), [1, 1, 2]);
  assert.equal(new Set(entries.map(entry => entry.id)).size, 3);
  assert.equal(entries[2].result.total, entries[2].result.dice.reduce((sum, die) => sum + die.value, 0));
  const initiatives = await Promise.all([alice, bob].map(player => post(player, {
    kind: 'sheet-action', actionId: 'initiative', characterId: player.sheet,
  })));
  assert.ok(initiatives.every(entry => entry.result.dice[0].sides === 20 && entry.result.total === entry.result.dice[0].value + 2));
  for (const key of [gmKey, alice.key, bob.key]) {
    const response = await handler(new Request(url, { headers: { 'X-Tablewild-Key': key } }));
    assert.equal(response.status, 200);
    const { messages } = await response.json();
    assert.equal(messages.length, 5);
    for (const entry of [...entries, ...initiatives]) {
      assert.deepEqual(messages.find(message => message.id === entry.id)?.result, entry.result);
    }
  }
});
