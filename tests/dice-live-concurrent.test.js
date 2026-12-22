import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

test('concurrent live posts keep separate authoritative rolls and group dice within one post', async (t) => {
  const roomId = randomUUID();
  const alice = { id: randomUUID(), name: 'Alice', key: 'a'.repeat(64) };
  const bob = { id: randomUUID(), name: 'Bob', key: 'b'.repeat(64) };
  const gmKey = 'c'.repeat(64);
  const hash = key => createHash('sha256').update(key).digest('hex');
  let state = {};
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
      player_invites: [alice, bob].map(({ id, name, key }) => ({ id, name, hash: hash(key) })),
    }]);
  });
  await import('../supabase/functions/tablewild-live/index.ts');

  const url = `http://localhost/?action=chat&room=${roomId}`;
  const post = async (author, expression) => {
    const id = randomUUID();
    const response = await handler(new Request(url, {
      method: 'POST', headers: { 'X-Tablewild-Key': author.key },
      body: JSON.stringify({ id, kind: 'roll', audience: 'public', expression }),
    }));
    const message = await response.json();
    assert.equal(response.status, 200, message.error);
    assert.equal(message.entry.id, id);
    assert.equal(message.entry.authorId, author.id);
    return message.entry;
  };
  const entries = await Promise.all([post(alice, 'd4'), post(alice, 'd4'), post(bob, '2d4')]);
  assert.deepEqual(entries.map(entry => entry.result.dice.length), [1, 1, 2]);
  assert.equal(entries[2].result.total, entries[2].result.dice.reduce((sum, die) => sum + die.value, 0));
  for (const key of [gmKey, alice.key, bob.key]) {
    const response = await handler(new Request(url, { headers: { 'X-Tablewild-Key': key } }));
    assert.equal(response.status, 200);
    const { messages } = await response.json();
    assert.equal(messages.length, 3);
    for (const entry of entries) assert.deepEqual(messages.find(message => message.id === entry.id)?.result, entry.result);
  }
});
