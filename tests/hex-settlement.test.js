import assert from 'node:assert/strict';
import test from 'node:test';
import { shuffled } from '../supabase/functions/tablewild-tabletop/deck.js';
import { hexSettlement as engine } from '../supabase/functions/tablewild-tabletop/hex-settlement.js';
import { costs, createIsland, goal, supplyKeys } from '../supabase/functions/tablewild-tabletop/hex-island.js';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';

const seats = ['a', 'b', 'c', 'd', 'watch'];
function game(count = seats.length) {
  const room = { players: seats.slice(0, count).map(id => ({ id })) };
  engine.start(room);
  return room.match;
}
const play = (m, type, fields = {}, id = m.actor) => engine.move(m, id, { type, ...fields });
const view = (m, id = m.actor) => engine.view(m, id);
const supplies = (m, id, values) => Object.assign(m.resources[id], values);
const neighbor = (m, key, edge) => m.island.edges[edge].a === key ? m.island.edges[edge].b : m.island.edges[edge].a;

function setup(m) {
  for (const id of m.setup) {
    assert.equal(m.actor, id);
    const legal = view(m).legal.camp;
    const vertex = legal.find(key => m.island.vertices[key].tiles.length === 3) ?? legal[0];
    play(m, 'camp', { vertex });
    play(m, 'route', { edge: view(m).legal.route[0] });
  }
  return m;
}

function fixedDice(t, faces) {
  t.mock.method(crypto, 'getRandomValues', buffer => {
    assert.equal(buffer.length, 2);
    buffer.set(faces.map(n => Math.floor((n - .5) * 2 ** 32 / 6)));
    return buffer;
  });
}

test('generated island has connected districts and canonical shared corners and edges', () => {
  const layouts = new Set();
  for (let i = 0; i < 80; i++) {
    const { tiles, edges, vertices, waystones } = createIsland(shuffled);
    const lands = Object.values(tiles);
    layouts.add(JSON.stringify(lands.map(t => [t.q, t.r])));
    assert.equal(lands.length, 16);
    assert.ok(!lands.some(t => t.q === 0 && t.r === 0));
    assert.equal(waystones.length, 4);
    for (const waystone of waystones) {
      assert.ok(vertices[waystone].edges.some(edge => edges[edge].tiles.length === 1));
    }
    for (const key of supplyKeys) assert.equal(lands.filter(tile => tile.supply === key).length, 4);
    for (const tile of lands) assert.equal(new Set(tile.vertices).size, 6);
    const connected = new Set([lands[0].id]);
    for (const tile of connected) {
      for (const edge of Object.values(edges).filter(e => e.tiles.includes(tile))) {
        for (const land of edge.tiles) connected.add(land);
      }
    }
    assert.equal(connected.size, lands.length);
    for (const edge of Object.values(edges)) {
      assert.ok(vertices[edge.a].edges.includes(edge.id) && vertices[edge.b].edges.includes(edge.id));
      assert.ok(edge.tiles.length <= 2);
      if (edge.tiles.length === 2) assert.ok(!edge.tiles.every(id => [6,8].includes(tiles[id].number)));
    }
  }
  assert.ok(layouts.size > 6);
});

test('snake setup seats four, enforces distance and road adjacency, then collects starting stock', () => {
  assert.throws(() => game(2), /at least three/);
  const m = game();
  assert.deepEqual(m.order, ['a', 'b', 'c', 'd']);
  assert.deepEqual(m.setup, ['a', 'b', 'c', 'd', 'd', 'c', 'b', 'a']);
  assert.deepEqual(view(m, 'watch').legal, {});
  const corner = view(m).legal.camp[0];
  assert.throws(() => play(m, 'camp', { vertex: corner }, 'watch'), /Only seated/);
  assert.throws(() => play(m, 'camp', { vertex: corner }, 'b'), /Wait/);
  const before = m.turn;
  play(m, 'camp', { vertex: corner });
  assert.notEqual(m.turn, before);
  assert.equal(view(m).players.a.supplies, 0);
  const elsewhere = Object.keys(m.island.edges).find(edge => !view(m).legal.route.includes(edge));
  assert.throws(() => play(m, 'route', { edge: elsewhere }), /beside/);
  play(m, 'route', { edge: view(m).legal.route[0] });
  const touching = neighbor(m, corner, m.island.vertices[corner].edges[0]);
  assert.throws(() => play(m, 'camp', { vertex: touching }), /highlighted/);
  for (const id of m.setup.slice(1)) {
    assert.equal(m.actor, id);
    const corner = view(m).legal.camp[0];
    play(m, 'camp', { vertex: corner });
    if (m.setupIndex >= 4) assert.equal(view(m).players[id].supplies, m.island.vertices[corner].tiles.length);
    play(m, 'route', { edge: view(m).legal.route[0] });
  }
  assert.equal(m.actor, 'a');
  assert.equal(m.stage, 'roll');
  assert.deepEqual(Object.values(m.scores), [2,2,2,2]);
});

test('authoritative dice produce for all seats and fog suppresses one district', t => {
  const m = setup(game(3));
  const land = Object.values(m.island.tiles).find(tile => tile.number === 6);
  const [a,b,c] = land.vertices;
  m.buildings = { [a]: { owner: 'a', level: 2 }, [b]: { owner: 'b', level: 1 }, [c]: { owner: 'c', level: 1 } };
  const initial = structuredClone(m.resources);
  fixedDice(t, [2,4]);
  play(m, 'roll', { dice: [6,6] });
  assert.equal(m.lastRoll, 6);
  assert.deepEqual(m.rolls, [{ id: 1, dice: [2,4], player: 'a' }]);
  assert.equal(m.resources.a[land.supply] - initial.a[land.supply], 2);
  assert.equal(m.resources.b[land.supply] - initial.b[land.supply], 1);
  assert.equal(m.resources.c[land.supply] - initial.c[land.supply], 1);

  play(m, 'end');
  m.fog = land.id;
  const beforeBlocked = structuredClone(m.resources);
  play(m, 'roll');
  assert.equal(m.resources.b.reeds, beforeBlocked.b.reeds + 1);
  assert.deepEqual(m.resources.a, beforeBlocked.a);
  assert.deepEqual(m.resources.c, beforeBlocked.c);
  assert.equal(m.rolls.at(-1).id, 2);
});

test('simultaneous storm returns are private and resolve together before fog moves', t => {
  const m = setup(game());
  supplies(m, 'a', { timber: 13, brine: 0, reeds: 0, stone: 0 });
  supplies(m, 'b', { timber: 0, brine: 0, reeds: 12, stone: 0 });
  const previous = Object.keys(m.island.tiles)[0];
  m.fog = previous;
  fixedDice(t, [3,4]);
  play(m, 'roll');
  assert.equal(m.stage, 'return');
  assert.deepEqual(view(m, 'watch').returning, ['a', 'b']);
  const token = m.turn;
  assert.throws(() => play(m, 'return', { bundle: { timber: 4 } }, 'c'), /no supplies/);
  assert.throws(() => play(m, 'return', { bundle: { timber: 2 } }), /requested number/);
  play(m, 'return', { bundle: { timber: 4 } });
  assert.equal(m.resources.a.timber, 13);
  assert.equal(m.turn, token);
  assert.equal(view(m, 'a').returnNeed, 0);
  assert.equal(view(m, 'b').returnNeed, 3);
  assert.equal(Object.hasOwn(view(m, 'b'), 'returns'), false);
  play(m, 'return', { bundle: { reeds: 3 } }, 'b');
  assert.notEqual(m.turn, token);
  assert.equal(m.stage, 'fog');
  assert.equal(m.resources.a.timber, 9);
  assert.equal(m.resources.b.reeds, 9);
  assert.throws(() => play(m, 'fog', { tile: previous }), /another district/);
  const target = view(m).legal.fog[0];
  assert.throws(() => play(m, 'fog', { tile: [target] }), /another district/);
  play(m, 'fog', { tile: target });
  assert.equal(m.fog, target);
  assert.equal(m.stage, 'action');
});

test('routes connect through own junctions, building costs apply only to valid actions, and lodges upgrade', () => {
  const m = setup(game(3));
  m.stage = 'action';
  supplies(m, 'a', { timber: 10, brine: 10, reeds: 10, stone: 10 });
  const legalRoutes = view(m).legal.route;
  const disconnected = Object.keys(m.island.edges).find(edge => !m.routes[edge] && !legalRoutes.includes(edge));
  assert.throws(() => play(m, 'route', { edge: disconnected }), /connected/);
  assert.equal(m.resources.a.timber, 10);
  const corner = Object.keys(m.buildings).find(key => m.buildings[key].owner === 'a');
  const branch = legalRoutes.find(edge => {
    const { a,b } = m.island.edges[edge];
    return !m.buildings[a] && !m.buildings[b] &&
      [a,b].some(key => m.island.vertices[key].edges.some(link => m.routes[link] === 'a'));
  });
  if (branch) {
    const blocked = [m.island.edges[branch].a, m.island.edges[branch].b].find(key =>
      m.island.vertices[key].edges.some(link => m.routes[link] === 'a'));
    m.buildings[blocked] = { owner: 'b', level: 1 };
    assert.ok(!view(m).legal.route.includes(branch));
  }
  const edge = view(m).legal.route[0];
  play(m, 'route', { edge });
  assert.equal(m.routes[edge], 'a');
  assert.equal(m.resources.a.timber, 10 - costs.route.timber);
  assert.throws(() => play(m, 'camp', { vertex: corner }), /connected corner/);
  const opponent = Object.keys(m.buildings).find(key => m.buildings[key].owner === 'b');
  assert.throws(() => play(m, 'lodge', { vertex: opponent }), /one of your camps/);
  play(m, 'lodge', { vertex: corner });
  assert.equal(m.buildings[corner].level, 2);
  assert.equal(m.resources.a.stone, 8);
  assert.throws(() => play(m, 'lodge', { vertex: corner }), /one of your camps/);
  const timber = m.resources.a.timber;
  play(m, 'depot', { give: 'timber', want: 'stone' });
  assert.equal(m.resources.a.timber, timber - 3);
  assert.equal(m.resources.a.stone, 9);
});

test('only accept and confirm transfer both bundles, revalidating both stocks first', () => {
  const m = setup(game());
  m.stage = 'action';
  supplies(m, 'a', { timber: 4, brine: 0, reeds: 0, stone: 0 });
  supplies(m, 'b', { timber: 0, brine: 0, reeds: 4, stone: 0 });
  supplies(m, 'c', { timber: 0, brine: 4, reeds: 0, stone: 0 });
  assert.throws(() => play(m, 'offer', { target: 'watch', give: { timber: 1 }, want: { reeds: 1 } }), /another player/);
  assert.throws(() => play(m, 'offer', { target: 'b', give: { timber: 1.2 }, want: { reeds: 1 } }), /different supplies/);
  play(m, 'offer', { target: 'b', give: { timber: 2 }, want: { reeds: 2 } });
  const offer = m.offer.id;
  assert.deepEqual(view(m, 'b').offer.give, { timber: 2 });
  assert.equal(Object.hasOwn(view(m, 'watch').offer, 'give'), false);
  assert.equal(Object.hasOwn(view(m, 'c').offer, 'want'), false);
  assert.throws(() => play(m, 'confirm-trade', { offer }), /must accept/);
  assert.throws(() => play(m, 'accept-trade', { offer }, 'c'), /no longer available/);
  play(m, 'accept-trade', { offer }, 'b');
  assert.equal(m.resources.a.timber, 4);
  assert.equal(m.resources.b.reeds, 4);
  m.resources.b.reeds = 1;
  const initial = structuredClone(m.resources);
  assert.throws(() => play(m, 'confirm-trade', { offer }), /no longer available/);
  assert.deepEqual(m.resources, initial);
  m.resources.b.reeds = 4;
  play(m, 'confirm-trade', { offer });
  assert.deepEqual(m.resources.a, { timber: 2, brine: 0, reeds: 2, stone: 0 });
  assert.deepEqual(m.resources.b, { timber: 2, brine: 0, reeds: 2, stone: 0 });
  assert.equal(m.scores.a, 2);
  play(m, 'offer', { target: 'c', give: { timber: 1 }, want: { brine: 1 } });
  assert.throws(() => play(m, 'accept-trade', { offer }, 'c'), /no longer available/);
  play(m, 'accept-trade', { offer: m.offer.id }, 'c');
  play(m, 'confirm-trade', { offer: m.offer.id });
  assert.deepEqual(m.partners.a, ['b','c']);
  assert.equal(m.scores.a, 3);
});

test('aged plans, route milestones and private projections lead to victory', () => {
  const m = setup(game(3));
  m.stage = 'action';
  supplies(m, 'a', { timber: 12, brine: 12, reeds: 12, stone: 12 });
  m.planDeck.push({ id: 'arch-fixture', kind: 'archive' });
  play(m, 'buy-plan');
  assert.equal(view(m, 'a').hand[0].kind, 'archive');
  assert.deepEqual(view(m, 'b').hand, []);
  assert.deepEqual(view(m, 'b').players.a, { supplies: 45, plans: 1, partners: 0 });
  assert.throws(() => play(m, 'play-plan', { plan: 'arch-fixture' }), /earlier turn/);
  m.turnNumber++;
  m.hands.a.push({ id: 'stores-fixture', kind: 'stores', bought: 1 });
  play(m, 'play-plan', { plan: 'arch-fixture' });
  assert.equal(m.scores.a, 3);
  assert.throws(() => play(m, 'play-plan', { plan: 'stores-fixture', supply: 'stone' }), /one plan/);

  const [start, finish] = m.island.waystones;
  const todo = [[start, []]];
  const seen = new Set([start]);
  let path;
  for (const [corner, steps] of todo) {
    if (corner === finish) { path = steps; break; }
    for (const edge of m.island.vertices[corner].edges) {
      const next = neighbor(m, corner, edge);
      if (seen.has(next)) continue;
      seen.add(next);
      todo.push([next, [...steps, edge]]);
    }
  }
  for (const edge of path) {
    m.routes[edge] = 'a';
    const { a, b } = m.island.edges[edge];
    if (m.buildings[a]?.owner !== 'a') delete m.buildings[a];
    if (m.buildings[b]?.owner !== 'a') delete m.buildings[b];
  }
  play(m, 'end');
  assert.equal(m.network.a, true);
  assert.equal(m.scores.a, 5);
  m.routes[path[0]] = 'b';
  m.actor = 'a';
  m.stage = 'action';
  for (const corner of Object.keys(m.buildings).filter(key => m.buildings[key].owner === 'a')) play(m, 'lodge', { vertex: corner });
  assert.equal(m.scores.a, 7);
  assert.equal(m.network.a, true);
  m.hands.a.push({ id: 'win-fixture', kind: 'archive', bought: 1 });
  play(m, 'play-plan', { plan: 'win-fixture' });
  assert.equal(m.phase, 'finished');
  assert.deepEqual(m.winners, ['a']);
  assert.equal(m.scores.a, goal);
  assert.throws(() => play(m, 'end', {}, 'a'), /Only seated/);
});

test('room preserves a reconnecting seat, rotates actions and publishes a public roll', t => {
  const now = 1;
  const room = createRoom('host', { game: 'hex-settlement', name: 'Host' }, now);
  for (const identity of ['b', 'c', 'd', 'watch']) updateRoom(room, identity, { type: 'join', name: identity }, now);
  updateRoom(room, 'host', { type: 'start', selection: room.selection }, now);
  const m = room.match;
  const host = room.players[0].id;
  const before = viewRoom(room, 'host', now);
  const spectator = viewRoom(room, 'watch', now);
  assert.equal(spectator.match.stock, null);
  assert.equal(spectator.players.at(-1).waiting, true);
  const place = { type: 'camp', vertex: before.match.legal.camp[0], turn: before.match.turn };
  assert.throws(() => updateRoom(room, 'watch', place, now), /Only seated/);
  updateRoom(room, 'host', place, now);
  assert.throws(() => updateRoom(room, 'host', place, now), /round has ended/);
  assert.equal(updateRoom(room, 'host', { type: 'sync' }, now), false);
  const reconnect = viewRoom(room, 'host', now);
  assert.equal(reconnect.me, host);
  assert.equal(reconnect.match.stage, 'setup-route');
  assert.ok(reconnect.match.legal.route.length > 0);
  fixedDice(t, [1,2]);
  m.stage = 'roll';
  updateRoom(room, 'host', { type: 'roll', turn: m.turn }, now);
  const roll = viewRoom(room, 'watch', now).match.rolls[0];
  assert.deepEqual(roll.dice, [1,2]);
  assert.equal(roll.player, host);
  assert.equal(roll.name, 'Host');
});
