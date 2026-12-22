import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';
import { handler } from '../supabase/functions/tablewild-tabletop/service.js';
import { defaultWildling, normalizeWildling } from '../supabase/functions/tablewild-tabletop/wildling-data.js';

test('verified account appearance saves outside a room and syncs without exposing identity or raw metadata', async () => {
  const accounts = new Map([
    ['Bearer player-a', { id:'private-a', appearance:{ body:'lime', secret:'do not publish' } }],
    ['Bearer player-b', { id:'private-b', appearance:{ body:'rose' } }],
  ]);
  let row;
  const serve = handler({
    async create(code, state) { row = { code, state, revision: 1 }; },
    async read(code) { return row?.code === code && structuredClone(row); },
    async commit(code, revision, state) { row = { code, revision: revision + 1, state }; return true; },
  }, token => accounts.get(token), (token, appearance) => { accounts.get(token).appearance = appearance; });
  async function post(account, action, code = row?.code) {
    const headers = account ? { Authorization:'Bearer ' + account } : { 'X-Tablewild-Key':'a'.repeat(64) };
    const response = await serve(new Request('http://test', {
      method:'POST', headers, body:JSON.stringify({ code, ...action }),
    }));
    return { status: response.status, data: await response.json() };
  }
  assert.equal((await post(null,{ type:'save-wildling', appearance:{} })).status,401);
  const saved = await post('player-a',{ type:'save-wildling', id:'private-b',
    appearance:{ body:'orchid', hair:'tuft', glasses:'<svg>', clothing:'__proto__' } });
  assert.equal(saved.status,200);
  assert.deepEqual(saved.data.appearance,{ ...defaultWildling, body:'orchid', hair:'tuft' });
  assert.equal(accounts.get('Bearer player-b').appearance.body,'rose');
  const host = await post('player-a',{ type:'create', game:'blanks', name:'Alice', appearance:{ body:'ember' } });
  assert.equal(host.data.players[0].appearance.body,'orchid');
  const guest = await post(null,{ type:'join', name:'Guest', appearance:{ body:'honey' } });
  assert.equal(guest.data.players[1].appearance.body,'honey');
  assert.doesNotMatch(JSON.stringify(guest.data),/private-a|do not publish/);
  await post('player-a',{ type:'save-wildling', appearance:{ body:'lime' } });
  await post('player-a',{ type:'sync' });
  assert.equal((await post(null,{ type:'sync' })).data.players[0].appearance.body,'lime');
  assert.deepEqual((await post('player-a',{ type:'wildling-profile' })).data.appearance,
    normalizeWildling({ body:'lime' }));
});

test('emotes are seat-bound, short lived and independent of anonymous submissions', () => {
  const room = createRoom('host',{game:'blanks',name:'Host'},0);
  for (const id of ['b','c']) updateRoom(room,id,{type:'join',name:id},1);
  updateRoom(room,'host',{type:'start',selection:room.selection},2);
  const host = room.players[0].id;
  const guest = room.players[1].id;
  updateRoom(room,'host',{type:'emote',emote:'wave',seat:guest},100);
  assert.throws(() => updateRoom(room,'host',{type:'emote',emote:'slam'},101));
  assert.throws(() => updateRoom(room,'b',{type:'emote',emote:'__proto__'},200));
  assert.equal(viewRoom(room,'b',300).gestures[0].seat,host);
  const { match } = room;
  updateRoom(room,'b',{type:'play',turn:match.turn,cards:match.hands[guest].slice(0,match.pick)},500);
  assert.equal(viewRoom(room,'c',600).gestures.length,1);
  assert.equal(viewRoom(room,'c',8200).gestures.length,0);
  assert.equal(viewRoom(room,'c',8200).match.submitted,1);
});
