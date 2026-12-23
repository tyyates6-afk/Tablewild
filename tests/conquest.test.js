import assert from 'node:assert/strict';
import { test } from 'node:test';
import { battleLosses } from '../supabase/functions/tablewild-tabletop/conquest.js';
import { NEUTRAL, ownedRoute, reinforcement } from '../supabase/functions/tablewild-tabletop/conquest-rules.js';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';
import { handler } from '../supabase/functions/tablewild-tabletop/service.js';
import { connected, territories } from '../supabase/functions/tablewild-tabletop/world-map.js';

function setup(count = 2, conquestMode = 'classic') {
  const room = createRoom('p0', { game: 'conquest', name: 'P0', conquestMode, appearance: { body: 'rose' } }, 0);
  for (let i = 1; i < count; i++) {
    updateRoom(room, 'p' + i, { type: 'join', name: 'P' + i, appearance: { body: 'aqua' } }, 0);
  }
  updateRoom(room, 'p0', { type: 'start', selection: room.selection }, 0);
  const m = room.match;
  const identity = id => room.players.find(player => player.id === id).identity;
  const play = (type, data = {}, id = m.actor) =>
    updateRoom(room, identity(id), { type, turn: m.turn, ...data }, 0);
  const view = id => viewRoom(room, identity(id), 0).match;
  return { m, room, play, view };
}

function completeSetup({ m, play }) {
  while (m.stage === 'draft') play('draft', { to: m.lands.findIndex(land => land.owner === null) });
  while (m.stage === 'setup') play('reinforce', {
    to: m.lands.findIndex(land => land.owner === m.actor), amount: m.placement,
  });
}

function useDice(t, dice) {
  let i = 0;
  t.mock.method(globalThis.crypto, 'getRandomValues', values => {
    assert.ok(i + values.length <= dice.length, 'unexpected die roll');
    for (let index = 0; index < values.length; index++) {
      values[index] = Math.floor((dice[i++] - .5) / 6 * 2**32);
    }
    return values;
  });
}

for (const count of [2, 3, 4, 5, 6, 7, 8]) test('Conquest draft and starting placement with ' + count + ' players', () => {
  const table = setup(count);
  const { m, play, view } = table;
  const [first, second] = m.order;
  assert.equal(m.lands.length, 42);
  assert.throws(() => play('draft', { to: 0 }, second), /Wait/);
  play('draft', { to: 0 });
  assert.throws(() => play('draft', { to: 0 }), /unclaimed/);
  for (let i = 1; i < count; i++) play('draft', { to: i });
  assert.equal(m.actor, m.order.at(-1));
  while (m.stage === 'draft') play('draft', { to: m.drafted });
  const claims = Object.values(m.scores);
  assert.ok(Math.max(...claims) - Math.min(...claims) <= 1);
  if (count === 2) {
    assert.deepEqual(claims, [14, 14]);
    assert.equal(m.lands.filter(land => land.owner === NEUTRAL && land.troops === 2).length, 14);
  }
  assert.throws(() => play('end'), /phase/);
  assert.throws(() => play('reinforce', { to: 0, amount: 3 }), /amount/);
  play('reinforce', { to: 0, amount: 1 });
  assert.equal(m.actor, first);
  assert.equal(m.placement, 1);
  completeSetup(table);
  assert.deepEqual(view(first), view(second));
  assert.equal(m.stage, 'reinforce');
  assert.equal(m.actor, first);
  assert.ok(Object.values(m.setupReserves).every(value => value === 0));
  const troops = [40,35,30,25,20,18,16][count - 2];
  for (const id of m.order) {
    assert.equal(m.lands.reduce((sum, land) => sum + (land.owner === id ? land.troops : 0), 0), troops);
  }
});

test('Conquest awards territory and continent income and enforces legal fortification routes', () => {
  const { m, play } = setup(3);
  const [a, b, c] = m.order;
  const rim = territories.findIndex(t => t.name === 'Pacific Rim');
  m.lands.forEach((land, i) => Object.assign(land, { owner: i < 8 ? a : i === rim ? c : b, troops: 3 }));
  Object.assign(m, { stage: 'reinforce', reserve: 8, actor: a, scores: { [a]: 8, [b]: 33, [c]: 1 } });
  assert.deepEqual(reinforcement(m.lands, a), { base: 3, continents: [{ index: 0, bonus: 5 }], total: 8 });
  assert.throws(() => play('reinforce', { to: rim, amount: 8 }), /your territories/);
  assert.throws(() => play('attack', { from: 0, to: rim, amount: 1 }), /phase/);
  play('reinforce', { to: 0, amount: 8 });
  assert.equal(m.stage, 'attack');
  play('fortify-phase');
  assert.equal(connected(42, 0, 7), false);
  assert.ok(ownedRoute(m.lands, a, 0, 7));
  assert.throws(() => play('fortify', { from: 0, to: rim, amount: 1 }), /friendly/);
  assert.throws(() => play('fortify', { from: 0, to: 7, amount: 11 }), /amount/);
  play('fortify', { from: 0, to: 7, amount: 4 });
  assert.equal(m.lands[0].troops, 7);
  assert.equal(m.lands[7].troops, 7);
  assert.equal(m.actor, b);
  assert.equal(m.stage, 'reinforce');
});

test('pairwise combat sorts faces, ignores surplus dice, and gives ties to the defense', () => {
  assert.deepEqual(battleLosses([2, 4, 6], [4, 5]), { attacker: 1, defender: 1 });
  assert.deepEqual(battleLosses([6], [1, 6]), { attacker: 1, defender: 0 });
  assert.deepEqual(battleLosses([5, 6, 6], [1, 2]), { attacker: 0, defender: 2 });
});

test('battle persists actual colors, applies casualties, permits repeated attacks and requires capture movement', t => {
  const { m, room, play, view } = setup();
  const [a, b] = room.players.map(player => player.id);
  const rim = territories.findIndex(t => t.name === 'Pacific Rim');
  m.lands.forEach((land, i) => Object.assign(land, { owner: i === rim ? b : i < 14 ? a : NEUTRAL, troops: 2 }));
  m.lands[0].troops = 40;
  Object.assign(m, { stage: 'attack', actor: a, scores: { [a]: 14, [b]: 1 } });
  assert.ok(connected(42, 0, rim));
  assert.throws(() => play('attack', { from: 0, to: 20, amount: 3 }), /neighboring/);
  assert.throws(() => play('attack', { from: 0, to: rim, amount: 4 }), /amount/);
  useDice(t, [2, 2, 1, 5, 4, 2, 2, 1, 5, 4, 2, 2, 1, 5, 4, 2, 2, 1, 5, 4, 4, 6, 5, 1, 2]);
  for (let i = 0; i < 5; i++) {
    play('attack', { from: 0, to: rim, amount: 3 });
    assert.throws(() => play('defend', { amount: 2 }, a), /Wait/);
    assert.throws(() => play('defend', { amount: 3 }), /amount/);
    play('defend', { amount: 2 });
  }
  assert.equal(m.lands[0].troops, 32);
  assert.equal(m.lands[rim].troops, 0);
  assert.equal(m.stage, 'capture');
  assert.throws(() => play('fortify-phase'), /phase/);
  assert.throws(() => play('capture', { amount: 2 }), /amount/);
  assert.throws(() => play('capture', { amount: 32 }), /amount/);
  const result = view(b).rolls.at(-1);
  assert.deepEqual(result.attack, { player: a, name: 'P0', color: '#f485ad', dice: [4, 6, 5] });
  assert.deepEqual(result.defense, { player: b, name: 'P1', color: '#76d9ed', dice: [1, 2] });
  assert.deepEqual(result.losses, { attacker: 0, defender: 2 });
  play('capture', { amount: 7 });
  assert.equal(m.lands[0].troops, 25);
  assert.equal(m.lands[rim].troops, 7);
  assert.equal(m.lands[rim].owner, a);
  assert.equal(m.rolls.at(-1).occupied, 7);
  assert.deepEqual(m.winners, [a]);
  assert.deepEqual(view(a), view(b));
});

test('Classic plays beyond round ten while Quick ends with shared leaders', () => {
  for (const mode of ['classic', 'quick']) {
    const table = setup(2, mode);
    completeSetup(table);
    const { m, play } = table;
    for (let i = 0; i < 20; i++) {
      play('reinforce', { to: m.lands.findIndex(land => land.owner === m.actor), amount: m.reserve });
      play('fortify-phase');
      play('end');
    }
    assert.equal(m.round, mode === 'quick' ? 10 : 11);
    assert.equal(m.phase, mode === 'quick' ? 'finished' : 'play');
    if (mode === 'quick') assert.deepEqual(m.winners, m.order);
  }
});

test('Quick ends upon occupying territory 32 with another player still in the game', t => {
  const { m, play } = setup(3, 'quick');
  const [a, b, c] = m.order;
  const rim = territories.findIndex(t => t.name === 'Pacific Rim');
  m.lands.forEach((land, i) => Object.assign(land, { owner: i < 31 && i !== rim ? a : i === 41 ? c : b, troops: 1 }));
  m.lands[40].owner = a;
  m.lands[0].troops = 4;
  Object.assign(m, { stage: 'attack', actor: a, scores: { [a]: 31, [b]: 10, [c]: 1 } });
  useDice(t, [6, 3, 2, 1]);
  play('attack', { from: 0, to: rim, amount: 3 });
  play('defend', { amount: 1 });
  assert.equal(m.phase, 'play');
  play('capture', { amount: 3 });
  assert.deepEqual(m.winners, [a]);
});

for (const seats of [2, 3]) test('Conquest API synchronizes ' + seats + ' clients, rejects stale turns and restores a reconnect', async () => {
  let row;
  const service = handler({
    async create(code, state) { row = { code, state: structuredClone(state), revision: 0 }; },
    async read(code) { return code === row.code ? structuredClone(row) : null; },
    async commit(code, revision, state) {
      if (revision !== row.revision) return false;
      row = { code, revision: revision + 1, state: structuredClone(state) };
      return true;
    },
  });
  const keys = Array.from({ length: seats }, (_, i) => String(i).repeat(64));
  const request = async (i, action, status = 200) => {
    const response = await service(new Request('http://local.test', {
      method: 'POST', headers: { 'X-Tablewild-Key': keys[i] }, body: JSON.stringify(action),
    }));
    const body = await response.json();
    assert.equal(response.status, status, body.error);
    return body;
  };
  const { code, selection, me: host } = await request(0, { type: 'create', name: 'Host', game: 'conquest', conquestMode: 'quick' });
  const ids = [host];
  for (let i = 1; i < seats; i++) ids.push((await request(i, { type: 'join', name: 'Guest ' + i, code })).me);
  let live = await request(0, { type: 'start', code, selection });
  const first = ids.indexOf(live.match.actor);
  const draft = { type: 'draft', code, turn: live.match.turn, to: 0 };
  live = await request(first, draft);
  await request(first, draft, 400);
  for (;;) {
    const { match } = live;
    if (match.stage === 'reinforce') break;
    const actor = ids.indexOf(match.actor);
    const next = match.stage === 'draft'
      ? { type: 'draft', to: match.lands.findIndex(land => land.owner === null) }
      : { type: 'reinforce', to: match.lands.findIndex(land => land.owner === match.actor), amount: match.placement };
    live = await request(actor, { ...next, code, turn: match.turn });
  }
  const reconnects = await Promise.all(keys.map((_, i) => request(i, { type: 'sync', code })));
  for (const [i, replay] of reconnects.entries()) {
    assert.equal(replay.me, ids[i]);
    assert.equal(replay.conquestMode, 'quick');
    assert.deepEqual(replay.match, live.match);
  }
  if (seats === 2) {
    const active = live.match.actor;
    const target = live.match.lands.findIndex(land => land.owner === NEUTRAL);
    const source = live.match.lands.findIndex((land, i) => land.owner === active && connected(42, i, target));
    assert.ok(source >= 0);
    const attacker = ids.indexOf(active);
    const defender = 1 - attacker;
    live = await request(attacker, { type: 'reinforce', code, turn: live.match.turn, to: source, amount: live.match.reserve });
    live = await request(attacker, { type: 'attack', code, turn: live.match.turn, from: source, to: target, amount: 3 });
    const resumedDefense = await request(defender, { type: 'sync', code });
    assert.deepEqual(resumedDefense.match, live.match);
    assert.equal(resumedDefense.match.actor, resumedDefense.me);
    const resolved = await request(defender, { type: 'defend', code, turn: resumedDefense.match.turn, amount: 2 });
    const seen = await request(attacker, { type: 'sync', code });
    assert.deepEqual(seen.match, resolved.match);
    assert.equal(seen.match.rolls[0].defense.player, NEUTRAL);
    assert.equal(seen.match.rolls[0].defense.color, '#9da5b1');
  }
});
