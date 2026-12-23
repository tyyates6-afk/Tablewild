import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deck, draw, discard } from '../supabase/functions/tablewild-tabletop/deck.js';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';
import { handler } from '../supabase/functions/tablewild-tabletop/service.js';
import { answers, prompts } from '../supabase/functions/tablewild-tabletop/cards.js';

function table(count = 3) {
  const room = createRoom('seat0', { game: 'blanks', name: 'Host' }, 0);
  for (let n = 1; n < count; n++) updateRoom(room, 'seat' + n, { type: 'join', name: 'Player ' + n }, 0);
  updateRoom(room, 'seat0', { type: 'start', selection: room.selection }, 0);
  return room;
}

test('table chat is shared with spectators and retains a bounded backlog on reconnect', () => {
  const room = table();
  const turn = room.match.turn;
  updateRoom(room, 'watch', { type: 'join', name: 'Watcher' }, 0);
  assert.throws(() => updateRoom(room, 'unknown', { type: 'table-chat', text: 'Hi' }, 0));
  assert.throws(() => updateRoom(room, 'watch', { type: 'table-chat', text: '  ' }, 0));
  assert.throws(() => updateRoom(room, 'watch', { type: 'table-chat', text: 'a'.repeat(241) }, 0));
  updateRoom(room, 'watch', { type: 'table-chat', text: ' hello  table ' }, 0);
  assert.throws(() => updateRoom(room, 'watch', { type: 'table-chat', text: 'Again' }, 1));
  assert.equal(viewRoom(room, 'seat0', 1).chat.at(-1).text, 'hello table');
  for (let i = 1; i <= 40; i++) updateRoom(room, 'seat0', { type: 'table-chat', text: String(i) }, i * 750);
  const reconnected = viewRoom(room, 'watch', 31000);
  assert.equal(reconnected.chat.length, 40);
  assert.equal(reconnected.chat.at(-1).name, 'Host');
  assert.equal(reconnected.chat.at(-1).text, '40');
  assert.equal(reconnected.match.turn, turn);
});

test('Chess draw offers require the opponent and resignation remains unilateral', () => {
  const room = createRoom('white', { game: 'chess', name: 'White' }, 0);
  updateRoom(room, 'black', { type: 'join', name: 'Black' }, 0);
  const start = () => updateRoom(room, 'white', { type: 'start', selection: room.selection }, 0);
  const move = (id, type, offer) => updateRoom(room, id, { type, offer, turn: room.match.turn }, 0);
  start();
  move('white', 'draw-offer');
  assert.throws(() => move('white', 'draw-accept', room.match.drawOffer.id), /offer/);
  move('black', 'draw-decline', room.match.drawOffer.id);
  assert.equal(room.match.phase, 'play');
  move('black', 'draw-offer');
  move('white', 'draw-accept', room.match.drawOffer.id);
  assert.equal(room.match.reason, 'Draw by agreement');
  assert.deepEqual(room.match.winners, []);
  start();
  move('black', 'resign');
  assert.equal(room.match.reason, 'Resignation');
  assert.deepEqual(room.match.winners, [room.players[0].id]);
});

test('draw and recycle only discarded cards', () => {
  const pile = deck([1, 2, 3]);
  const [held, played] = draw(pile, 2);
  discard(pile, [played]);
  const next = draw(pile, 2);
  assert.ok(next.includes(played) && !next.includes(held));
  assert.throws(() => draw(pile));
  assert.throws(() => deck([1, 1]));
  assert.equal(new Set(answers).size, answers.length);
});

test('full table completes 33 rounds with both deck reshuffles, ordered plays and rotating judges', () => {
  const room = table(8);
  const { players, match } = room;
  const used = new Set();
  for (let i = 0; i < 33; i++) {
    const now = i * 10000;
    const judge = players[i % 8];
    const winner = players[(i + 1) % 8];
    assert.equal(match.judge, judge.id);
    assert.equal(match.round, i + 1);
    assert.equal(match.phase, 'play');
    assert.equal(new Set(Object.values(match.hands).flat()).size, 80);
    if (i < prompts.length) used.add(match.prompt);
    const { turn } = match;
    for (const p of players) {
      if (judge === p) continue;
      const cards = match.hands[p.id].slice(0, match.pick).reverse();
      const play = { type: 'play', turn, cards };
      if (match.pick === 2) assert.throws(() => updateRoom(room, p.identity, { ...play, cards: [cards[0], cards[0]] }, now));
      updateRoom(room, p.identity, play, now);
      assert.throws(() => updateRoom(room, p.identity, play, now));
      const view = viewRoom(room, judge.identity, now);
      if (match.phase === 'play') {
        assert.deepEqual(view.match.table, []);
        assert.ok(!JSON.stringify(view).includes(answers[cards[0]]));
      }
    }
    assert.equal(match.phase, 'judge');
    const view = viewRoom(room, judge.identity, now);
    assert.equal(view.match.table.length, 7);
    for (const item of view.match.table) {
      assert.deepEqual(Object.keys(item).sort(), ['answers', 'key', 'won']);
      assert.deepEqual(item.answers, match.plays.find(p => p.key === item.key).cards.map(id => answers[id]));
    }
    const pick = { type: 'pick', turn, key: match.plays.find(p => p.player === winner.id).key };
    assert.throws(() => updateRoom(room, winner.identity, pick, now));
    updateRoom(room, judge.identity, pick, now);
    assert.throws(() => updateRoom(room, judge.identity, pick, now));
    assert.equal(match.winner, winner.id);
    updateRoom(room, 'seat0', { type: 'sync' }, now + 7000);
    assert.throws(() => updateRoom(room, judge.identity, pick, now + 7000));
  }
  assert.equal(used.size, prompts.length);
  assert.equal(match.phase, 'finished');
  assert.equal(match.scores[players[1].id], 5);
  updateRoom(room, 'seat0', { type: 'start', selection: room.selection }, 340000);
  assert.equal(room.match.round, 1);
  assert.ok(Object.values(room.match.scores).every(score => score === 0));
});

test('seat checks, late join, removal, host transfer and game selection', () => {
  const room = table();
  const { match, selection } = room;
  const change = { type: 'switch', game: 'blanks', selection };
  assert.throws(() => updateRoom(room, 'seat1', change, 0));
  assert.throws(() => updateRoom(room, 'seat0', { ...change, game: 'unknown' }, 0));
  assert.throws(() => updateRoom(room, 'seat1', { type: 'claim' }, 0));
  for (const id of ['seat0', 'seat1']) {
    assert.throws(() => updateRoom(room, id, {
      type: 'play', turn: match.turn, cards: match.hands[match.judge].slice(0, match.pick),
    }, 0));
  }
  updateRoom(room, 'new', { type: 'join', name: 'Late' }, 1);
  assert.deepEqual(viewRoom(room, 'new', 1).match.hand, []);
  assert.equal(viewRoom(room, 'seat0', 1).match.needed, 2);
  updateRoom(room, 'seat0', { type: 'leave' }, 2);
  assert.equal(room.players[0].identity, 'seat1');
  assert.equal(viewRoom(room, 'new', 2).match.hand.length, 10);
  updateRoom(room, 'new', { type: 'claim' }, 125000);
  updateRoom(room, 'new', change, 125001);
  assert.equal(room.match, null);
  assert.equal(room.players.length, 3);
  assert.throws(() => updateRoom(room, 'new', change, 125002));
  updateRoom(room, 'new', { type: 'remove', selection: room.selection, id: room.players[1].id }, 125003);
  assert.throws(() => updateRoom(room, 'new', { type: 'start', selection: room.selection }, 125004));
});

test('HTTP handler isolates account and guest seats, merges racing submissions and deletes empty rooms', async () => {
  let row, conflicts = 0, race = false, release;
  const barrier = new Promise(resolve => { release = resolve; });
  const api = handler({
    create(code, state) { row = { code, revision: 1, state }; },
    async read(code) {
      const snapshot = code === row?.code && structuredClone(row);
      if (race) {
        race = false;
        await barrier;
      }
      return snapshot;
    },
    commit(code, revision, state) {
      if (row.revision !== revision) { conflicts++; return false; }
      if (state.match?.plays.length) release();
      row = state.players.length ? { code, state, revision: revision + 1 } : null;
      return true;
    },
    friend(sender, friendshipId) {
      if (sender === 'verified-user' && friendshipId === '33333333-3333-4333-8333-333333333333') {
        return { recipient: 'other-account', inviter: 'Host' };
      }
      return null;
    },
    invitations(recipient) {
      const invites = row.state.friendInvites;
      return invites?.some(invite => invite.recipient === recipient)
        ? [{ code: row.code, game: row.state.game, invites }] : [];
    },
  }, async bearer => ({ 'Bearer signed': { id: 'verified-user' }, 'Bearer friend': { id: 'other-account' } })[bearer]);
  async function call(key, type, data = {}, expected = 200) {
    const headers = key.length === 1 ? { 'X-Tablewild-Key': key.repeat(64) } : { Authorization: 'Bearer ' + key };
    const response = await api(new Request('http://localhost', {
      method: 'POST', headers, body: JSON.stringify({ type, code: row?.code, ...data }),
    }));
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    assert.doesNotMatch(JSON.stringify(result), /verified-user|guest:|"(identity|stock|hands)":/);
    return result;
  }
  const host = await call('signed', 'create', { name: 'A', game: 'blanks' });
  await call('invalid', 'sync', {}, 401);
  await call('b', 'sync', {}, 403);
  const player = await call('b', 'join', { name: 'B' });
  const blankName = await call('c', 'join');
  assert.equal(blankName.players.find(player => player.id === blankName.me).name, 'Guest 1');
  const friendId = '33333333-3333-4333-8333-333333333333';
  await call('b', 'invite-friend', { friendId }, 401);
  await call('friend', 'invite-friend', { friendId }, 403);
  await call('signed', 'invite-friend', { friendId: crypto.randomUUID() }, 404);
  await call('signed', 'invite-friend', { friendId });
  const { invitations } = await call('friend', 'friend-invitations');
  assert.equal(invitations[0].id, host.code);
  assert.equal(invitations[0].inviter, 'Host');
  assert.deepEqual((await call('signed', 'friend-invitations')).invitations, []);
  assert.equal((await call('b', 'sync')).friendInvites, undefined);
  assert.equal(player.discordVoiceEditor, null);
  await call('b', 'discord-voice', { url: 'https://discord.gg/Tablewild' }, 403);
  await call('b', 'discord-voice-editor', { playerId: player.me }, 403);
  await call('signed', 'discord-voice-editor', { playerId: crypto.randomUUID() }, 400);
  await call('signed', 'discord-voice-editor', { playerId: player.me });
  assert.equal((await call('b', 'sync')).discordVoiceEditor, player.me);
  await call('c', 'discord-voice', { url: 'https://discord.gg/Tablewild' }, 403);
  await call('b', 'switch', { game: 'war', selection: host.selection }, 400);
  await call('b', 'discord-voice', { url: 'https://discord.gg/PlayerVoice' });
  assert.equal((await call('signed', 'sync')).discordVoiceUrl, 'https://discord.gg/PlayerVoice');
  await call('signed', 'discord-voice', { url: 'https://example.com' }, 400);
  await call('signed', 'discord-voice', { url: 'https://discord.gg/Tablewild?tracking=1' });
  assert.equal((await call('c', 'sync')).discordVoiceUrl, 'https://discord.gg/Tablewild');
  await call('signed', 'discord-voice', { url: null });
  assert.equal((await call('c', 'sync')).discordVoiceUrl, null);
  await call('signed', 'discord-voice-editor', { playerId: null });
  await call('b', 'discord-voice', { url: 'https://discord.gg/PlayerVoice' }, 403);
  const state = await call('signed', 'start', { selection: host.selection });
  const guests = await Promise.all(['b', 'c'].map(key => call(key, 'sync')));
  assert.equal(new Set([state, ...guests].flatMap(p => p.match.hand.map(c => c.card))).size, 30);
  race = true;
  await Promise.all(guests.map(({ match }, i) => call(i ? 'c' : 'b', 'play', {
    turn: match.turn, cards: match.hand.slice(0, match.pick).map(c => c.card),
  })));
  assert.ok(conflicts >= 1);
  assert.equal((await call('signed', 'sync')).match.table.length, 2);
  for (const key of ['signed', 'b', 'c']) await call(key, 'leave');
  assert.equal(row, null);
});
