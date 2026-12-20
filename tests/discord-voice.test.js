import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { liveDelta, toLiveState } from '../src/live.js';
import { parseDiscordVoiceUrl } from '../supabase/functions/tablewild-live/call-data.js';

const channel = 'https://discord.com/channels/123456789012345678/123456789012345679';
const invite = 'https://discord.gg/CampaignVoice';
const roomId = 'afe7de3b-b8f0-4984-943d-7646fd086847';
const sceneId = '4fd1012-be19-4dd0-ae06-f8fc973f0273';
const dimensions = { width: 720, height: 480 };
const table = {
  mapName: 'Table', mapKind: 'blank', tokens: [],
  grid: { size: 64, offsetX: 0, offsetY: 0, opacity: 0.5, snap: true, visible: true },
};

test('only accepts Discord channel or invite links with safe destinations', () => {
  assert.equal(parseDiscordVoiceUrl(` ${channel}/?tracking=1 `), channel);
  assert.equal(parseDiscordVoiceUrl('https://discord.com/invite/CampaignVoice'), invite);
  assert.equal(parseDiscordVoiceUrl(invite), invite);
  for (const invalid of [null, '', 'javascript:alert(1)', 'http://discord.gg/example', 'https://discord.gg:444/example',
    'https://discord.com.invalid/invite/example', 'https://third-party@discord.gg/example',
    'https://discord.com/channels/@me/123456789012345679', 'https://discord.com/login', 'https://discord.gg/example/extra']) {
    assert.equal(parseDiscordVoiceUrl(invalid), null, String(invalid));
  }
});

test('publishes campaign voice when going live and keeps it independent of scene changes', () => {
  const configured = { ...table, discordVoiceUrl: channel };
  const live = toLiveState(configured, dimensions);
  assert.equal(live.discordVoiceUrl, channel);
  assert.equal(liveDelta(table, configured, dimensions).apply(toLiveState(table, dimensions)).discordVoiceUrl, channel);
  const switchScene = liveDelta(configured, { ...configured, sceneId }, dimensions);
  assert.equal(switchScene.apply({ ...live, discordVoiceUrl: invite }).discordVoiceUrl, invite);
  const removeLink = liveDelta(configured, { ...configured, discordVoiceUrl: null }, dimensions);
  assert.equal(removeLink.apply(live).discordVoiceUrl, null);
});

test('only the GM can update the link and guests can read it with a room key alone', async (t) => {
  const gmKey = 'a'.repeat(64);
  const guestKey = 'b'.repeat(64);
  const hash = (key) => createHash('sha256').update(key).digest('hex');
  let state = toLiveState(table, dimensions);
  let revision = 1;
  let handler;
  const originalDeno = globalThis.Deno;
  globalThis.Deno = {
    env: (new Map([['SUPABASE_URL', 'https://fixture.invalid'], ['SUPABASE_SERVICE_ROLE_KEY', 'fixture-only']])),
    serve: (callback) => { handler = callback; },
  };
  t.after(() => { if (originalDeno) globalThis.Deno = originalDeno; else delete globalThis.Deno; });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const params = new URL(url).searchParams;
    if (init.method === 'PATCH') {
      assert.equal(params.get('revision'), `eq.${revision}`);
      ({ state, revision } = JSON.parse(init.body));
      return Response.json([{ revision }]);
    }
    if (params.get('select') === 'state,revision') return Response.json([{ state, revision }]);
    return Response.json([{
      id: roomId, name: 'Campaign', revision, owner_hash: hash(gmKey), invite_hash: hash(guestKey), player_invites: [],
    }]);
  });
  await import('../supabase/functions/tablewild-live/index.ts');

  const call = (action, key, body) => handler(new Request(`http://localhost/?action=${action}&room=${roomId}`, {
    headers: { 'X-Tablewild-Key': key },
    ...(body && { method: 'POST', body: JSON.stringify({ revision, state: body }) }),
  }));
  const read = async () => (await (await call('state', guestKey)).json()).state.discordVoiceUrl;
  assert.equal((await call('write', guestKey, { ...state, discordVoiceUrl: channel })).status, 403);
  assert.equal((await call('write', gmKey, { ...state, discordVoiceUrl: 'https://example.test' })).status, 400);
  assert.equal((await call('write', gmKey, { ...state, discordVoiceUrl: channel })).status, 200);
  assert.equal(await read(), channel);

  const { discordVoiceUrl, ...olderClientState } = state;
  assert.equal((await call('write', gmKey, { ...olderClientState, sceneId })).status, 200);
  assert.equal(await read(), channel);
  assert.equal((await call('write', gmKey, { ...state, discordVoiceUrl: null })).status, 200);
  assert.equal(await read(), null);
});
