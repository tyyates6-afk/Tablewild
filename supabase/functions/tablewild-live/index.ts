import { characterByteLimit, parseCharacters } from './character-data.js';
import { hiddenGridCellLimit, parseHiddenGridCells } from './grid-shape.js';

const project = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-tablewild-key',
  'Access-Control-Max-Age': '600',
  'Cache-Control': 'no-store',
};
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const keyFormat = /^[\da-f]{64}$/i;
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);
const handoutLimit = 1024 * 1024;
const jsonLimit = 4 * 1024 * 1024 + handoutLimit + characterByteLimit + hiddenGridCellLimit * 36 + 256;
const mapLimit = 32 * 1024 * 1024;

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(value, status = 200) {
  return Response.json(value, { status, headers });
}

async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function call(path, options = {}) {
  const response = await fetch(project + path, {
    ...options,
    headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, ...options.headers },
  });
  if (!response.ok) {
    console.error('Tablewild storage operation failed', response.status);
    throw new RequestError(502, 'The live room could not reach storage.');
  }
  return response;
}

function roomPath(id, extra = '') {
  return '/rest/v1/tablewild_rooms?id=eq.' + id + extra;
}

async function authorizedRoom(id, rawKey) {
  if (!uuid.test(id ?? '') || !keyFormat.test(rawKey ?? '')) throw new RequestError(403, 'This invite is invalid.');
  const [rows, hash] = await Promise.all([
    call(roomPath(id, '&select=id,name,owner_hash,invite_hash,player_invites,revision')).then((response) => response.json()),
    digest(rawKey),
  ]);
  const room = rows[0];
  if (!room) throw new RequestError(404, 'This live room has ended.');
  const player = room.player_invites.find((invite) => invite.hash === hash);
  const role = hash === room.owner_hash ? 'gm' : hash === room.invite_hash || player ? 'player' : null;
  if (!role) throw new RequestError(403, 'This invite is invalid.');
  return { ...room, role, player };
}

async function readBytes(request, limit) {
  if (!request.body || Number(request.headers.get('content-length')) > limit) {
    throw new RequestError(413, 'The upload is too large.');
  }
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw new RequestError(413, 'The upload is too large.');
      chunks.push(value);
    }
    return new Blob(chunks);
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function readJson(request) {
  const bytes = await readBytes(request, jsonLimit);
  try { return JSON.parse(await bytes.text()); }
  catch { throw new RequestError(400, 'Send a valid live room update.'); }
}

function finite(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function sanitizeHandouts(entries = []) {
  if (!Array.isArray(entries) || entries.length > 100) throw new RequestError(400, 'The handout list is invalid.');
  const ids = new Set();
  const handouts = entries.map((entry) => {
    const { id, title, text, image, shared } = entry ?? {};
    if (typeof id !== 'string' || !uuid.test(id) || ids.has(id) || shared !== true
      || typeof title !== 'string' || !title.trim() || title.length > 100
      || typeof text !== 'string' || text.length > 12000
      || (image !== null && (typeof image !== 'string' || image.length > 275000
        || !/^data:image\/(?:webp|png|jpeg);base64,[\da-z+/]+={0,2}$/i.test(image)))
      || (!text.trim() && !image)) {
      throw new RequestError(400, 'One of the shared handouts is invalid.');
    }
    ids.add(id);
    return { id, title, text, image, shared: true };
  });
  if (new TextEncoder().encode(JSON.stringify(handouts)).length > handoutLimit) {
    throw new RequestError(413, 'The shared handouts are too large.');
  }
  return handouts;
}

function sanitizeCharacters(entries = []) {
  try {
    return parseCharacters(entries);
  } catch (error) {
    throw new RequestError(400, error.message);
  }
}

function sanitizeGridShape(cells) {
  try {
    return parseHiddenGridCells(cells);
  } catch (error) {
    throw new RequestError(400, error.message);
  }
}

function sanitizeState(input) {
  const { grid, tokens, mapKind, mapVersion, mapName, width, height } = input ?? {};
  if (!grid || !finite(grid.size, 8, 512) || !Number.isFinite(grid.offsetX)
    || !Number.isFinite(grid.offsetY) || !finite(grid.opacity, 0, 1)
    || !['boolean'].includes(typeof grid.visible) || typeof grid.snap !== 'boolean'
    || !['blank', 'demo', 'upload'].includes(mapKind)
    || (mapKind === 'upload' && !uuid.test(mapVersion ?? ''))
    || typeof mapName !== 'string' || !finite(width, 1, 50000) || !finite(height, 1, 50000)
    || !Array.isArray(tokens) || tokens.length > 500) {
    throw new RequestError(400, 'The tabletop data is invalid.');
  }
  const ids = new Set();
  const safeTokens = tokens.map((token) => {
    if (typeof token?.id !== 'string' || !token.id || token.id.length > 120 || ids.has(token.id)
      || typeof token.name !== 'string' || !token.name.trim() || !finite(token.x, 0, width)
      || !finite(token.y, 0, height) || !finite(token.size, 0.25, 8)
      || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(token.color ?? '')) {
      throw new RequestError(400, 'One of the tokens is invalid.');
    }
    ids.add(token.id);
    const safe = {
      id: token.id, name: token.name.slice(0, 60), x: token.x, y: token.y, size: token.size, color: token.color,
      ...(Number.isInteger(token.maxHp) && finite(token.maxHp, 1, 99999)
        ? { maxHp: token.maxHp, hp: Number.isInteger(token.hp) && finite(token.hp, 0, token.maxHp) ? token.hp : token.maxHp }
        : { maxHp: null, hp: null }),
      ...(Number.isInteger(token.initiative) && finite(token.initiative, -999, 999)
        ? { initiative: token.initiative, turnRound: Number.isSafeInteger(token.turnRound) && token.turnRound > 0 ? token.turnRound : null }
        : { initiative: null, turnRound: null }),
      gmOnly: token.gmOnly === true,
      controllerId: token.gmOnly !== true && typeof token.controllerId === 'string' && uuid.test(token.controllerId)
        ? token.controllerId.toLowerCase() : null,
      characterId: typeof token.characterId === 'string' && uuid.test(token.characterId) ? token.characterId : null,
    };
    if (typeof token.image === 'string' && token.image.length <= 400000
      && /^data:image\/(?:webp|png|jpeg|gif|avif);base64,[\da-z+/]+={0,2}$/i.test(token.image)) safe.image = token.image;
    return safe;
  });
  return {
    sceneId: typeof input.sceneId === 'string' && uuid.test(input.sceneId) ? input.sceneId : null,
    mapKind, mapName: mapName.slice(0, 160), mapVersion: mapKind === 'upload' ? mapVersion : null, width, height,
    grid: { size: grid.size, offsetX: grid.offsetX % grid.size, offsetY: grid.offsetY % grid.size,
      opacity: grid.opacity, visible: grid.visible, snap: grid.snap,
      ...(grid.hiddenCells !== undefined && { hiddenCells: sanitizeGridShape(grid.hiddenCells) }) },
    tokens: safeTokens,
    handouts: sanitizeHandouts(input.handouts),
    ...(input.characters !== undefined && { characters: sanitizeCharacters(input.characters) }),
  };
}

async function stateRow(id) {
  const data = await call(roomPath(id, '&select=state,revision')).then((response) => response.json());
  if (!data[0]) throw new RequestError(404, 'This live room has ended.');
  return data[0];
}

function controlsToken(room, token) {
  return Boolean(room.player && token && !token.gmOnly && token.controllerId === room.player.id);
}

function projected(state, room) {
  if (room.role === 'gm') return state;
  const characters = room.player ? (state.characters ?? []).filter((entry) => entry.ownerId === room.player.id) : [];
  const characterIds = new Set(characters.map(({ id }) => id));
  const tokens = state.tokens.filter((token) => !token.gmOnly).map((token) => {
    const { controllerId, characterId, ...visible } = token;
    return { ...visible, playerMovable: controlsToken(room, token), ...(characterIds.has(characterId) && { characterId }) };
  });
  const handouts = (state.handouts ?? []).filter((entry) => entry.shared === true);
  return { ...state, tokens, handouts, characters };
}

async function registerInvite(request, room, rawKey) {
  const { playerId, name, inviteKey } = await readJson(request) ?? {};
  if (typeof playerId !== 'string' || !uuid.test(playerId) || typeof name !== 'string'
    || !name.trim() || name.trim().length > 60 || !keyFormat.test(inviteKey ?? '')) {
    throw new RequestError(400, 'Enter a valid player name and invite.');
  }
  const id = playerId.toLowerCase();
  const playerName = name.trim();
  const hash = await digest(inviteKey);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const record = attempt === 0 ? room : await authorizedRoom(room.id, rawKey);
    const invites = record.player_invites;
    if (hash === record.owner_hash || hash === record.invite_hash || invites.some((invite) => invite.id !== id && invite.hash === hash)) {
      throw new RequestError(400, 'Use a distinct invite for this player.');
    }
    const previous = invites.find((invite) => invite.id === id);
    if (previous?.hash === hash && previous.name === playerName) return json({ ready: true });
    const next = [...invites.filter((invite) => invite.id !== id), { id, name: playerName, hash }];
    const result = await call(roomPath(room.id, '&revision=eq.' + record.revision), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ player_invites: next, revision: record.revision + 1 }),
    }).then((response) => response.json());
    if (result.length) return json({ ready: true });
  }
  throw new RequestError(409, 'The room is busy. Try copying the invite again.');
}

async function update(id, revision, state) {
  const response = await call(roomPath(id, '&revision=eq.' + revision), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({ state, revision: revision + 1 }),
  });
  const [saved] = await response.json();
  return saved?.revision ?? null;
}

function objectPath(id, version) {
  return '/storage/v1/object/tablewild-maps/' + id + '/' + version;
}

async function create(request, id, rawKey) {
  if (!uuid.test(id ?? '') || !keyFormat.test(rawKey ?? '')) throw new RequestError(400, 'The room key is invalid.');
  const { name, inviteKey, state } = await readJson(request) ?? {};
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || !keyFormat.test(inviteKey ?? '') || inviteKey === rawKey) {
    throw new RequestError(400, 'The room name or invite is invalid.');
  }
  const [owner_hash, invite_hash] = await Promise.all([digest(rawKey), digest(inviteKey)]);
  const saved = sanitizeState(state);
  await call('/rest/v1/tablewild_rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ id, name: name.trim(), owner_hash, invite_hash, state: saved }),
  });
  const room = await authorizedRoom(id, rawKey);
  if (room.role !== 'gm') throw new RequestError(403, 'Only the GM can start this room.');
  return json({ revision: room.revision });
}

async function handle(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const params = new URL(request.url).searchParams;
  const action = params.get('action');
  const id = params.get('room');
  const rawKey = request.headers.get('x-tablewild-key');
  if (action === 'create' && request.method === 'POST') return create(request, id, rawKey);
  const room = await authorizedRoom(id, rawKey);
  if (action === 'state' && request.method === 'GET') {
    if (Number(params.get('after')) === room.revision) return json({ unchanged: true, revision: room.revision });
    const saved = await stateRow(id);
    return json({ name: room.name, playerName: room.player?.name ?? null, revision: saved.revision, state: projected(saved.state, room) });
  }
  if (action === 'ping' && request.method === 'POST') {
    const ping = await readJson(request) ?? {};
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { state, revision } = await stateRow(id);
      if (!uuid.test(ping.id ?? '') || ping.mapVersion !== state.mapVersion || (ping.sceneId ?? null) !== (state.sceneId ?? null)
        || !finite(ping.x, 0, state.width) || !finite(ping.y, 0, state.height)) {
        throw new RequestError(400, 'Choose a spot on the current map.');
      }
      const latest = { id: ping.id, x: ping.x, y: ping.y, mapVersion: state.mapVersion, sceneId: state.sceneId ?? null, at: Date.now() };
      const updated = await update(id, revision, { ...state, ping: latest });
      if (updated) return json({ revision: updated });
    }
    throw new RequestError(409, 'The table is busy. Try pinging again.');
  }
  if (action === 'move' && request.method === 'POST' && room.role === 'player') {
    const { tokenId, x, y, mapVersion, sceneId } = await readJson(request) ?? {};
    let actor = room;
    for (let retry = 0; retry < 5; retry += 1) {
      const { state, revision } = await stateRow(id);
      if (revision !== actor.revision) {
        actor = await authorizedRoom(id, rawKey);
        if (actor.revision !== revision) continue;
      }
      const token = state.tokens.find(({ id }) => id === tokenId);
      if (!controlsToken(actor, token)) throw new RequestError(403, 'You can move only your assigned tokens.');
      if (state.mapVersion !== mapVersion || (state.sceneId ?? null) !== (sceneId ?? null)) throw new RequestError(409, 'The map changed. Try moving the token again.');
      if (!finite(x, 0, state.width) || !finite(y, 0, state.height)) {
        throw new RequestError(400, 'That position is outside the map.');
      }
      token.x = x;
      token.y = y;
      const updated = await update(id, revision, state);
      if (updated) return json({ revision: updated });
    }
    throw new RequestError(409, 'The table is busy. Try moving the token again.');
  }
  if (action === 'edit-character' && request.method === 'POST' && room.role === 'player') {
    const { id: characterId, field, value } = await readJson(request) ?? {};
    if (typeof characterId !== 'string' || !uuid.test(characterId) || typeof field !== 'string' || typeof value !== 'string') {
      throw new RequestError(400, 'Choose a valid character sheet field.');
    }
    for (let retry = 0; retry < 5; retry += 1) {
      const { state, revision } = await stateRow(id);
      const character = state.characters?.find((entry) => entry.id === characterId);
      if (!room.player || character?.ownerId !== room.player.id) throw new RequestError(403, 'You can edit only your assigned character sheets.');
      character.fields = { ...character.fields, [field]: value };
      state.characters = sanitizeCharacters(state.characters);
      const updated = await update(id, revision, state);
      if (updated) return json({ revision: updated });
    }
    throw new RequestError(409, 'The table is busy. Try editing the sheet again.');
  }
  if (action === 'map' && request.method === 'GET') {
    const { state } = await stateRow(id);
    if (state.mapKind !== 'upload') throw new RequestError(404, 'This room does not have an uploaded map.');
    const response = await call(objectPath(id, state.mapVersion));
    const mime = response.headers.get('content-type');
    if (!imageTypes.has(mime)) throw new RequestError(415, 'The saved map type is unsupported.');
    return new Response(response.body, { headers: { ...headers, 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff' } });
  }
  if (room.role !== 'gm') throw new RequestError(403, 'This action is available to the GM.');
  if (action === 'invite' && request.method === 'POST') return registerInvite(request, room, rawKey);
  if (action === 'map' && request.method === 'PUT') {
    const version = params.get('version');
    const type = request.headers.get('content-type');
    if (!uuid.test(version ?? '') || !imageTypes.has(type)) throw new RequestError(415, 'Choose a supported map image.');
    const blob = await readBytes(request, mapLimit);
    if (!blob.size) throw new RequestError(400, 'Choose a map image.');
    await call(objectPath(id, version), {
      method: 'POST', body: blob, headers: { 'Content-Type': type, 'x-upsert': 'true' },
    });
    return json({ uploaded: true });
  }
  if (action === 'write' && request.method === 'POST') {
    const { revision, state } = await readJson(request) ?? {};
    if (!Number.isInteger(revision) || revision !== room.revision) throw new RequestError(409, 'The room changed. Retrying the update may help.');
    const saved = await stateRow(id);
    if (saved.revision !== revision) throw new RequestError(409, 'The room changed. Retrying the update may help.');
    const sameMap = (state?.sceneId ?? null) === (saved.state.sceneId ?? null) && state?.mapKind === saved.state.mapKind
      && (state.mapVersion ?? null) === (saved.state.mapVersion ?? null);
    const grid = sameMap && state.grid?.hiddenCells === undefined
      ? { ...state.grid, hiddenCells: saved.state.grid.hiddenCells }
      : state?.grid;
    const next = sanitizeState({
      ...state,
      grid,
      handouts: state?.handouts === undefined ? saved.state.handouts : state.handouts,
      characters: state?.characters === undefined ? saved.state.characters : state.characters,
    });
    if (saved.state.ping?.mapVersion === next.mapVersion && saved.state.mapKind === next.mapKind && (saved.state.sceneId ?? null) === next.sceneId) next.ping = saved.state.ping;
    const accepted = await update(id, revision, next);
    if (!accepted) throw new RequestError(409, 'The room changed. Retrying the update may help.');
    return json({ revision: accepted });
  }
  if (action === 'end' && request.method === 'DELETE') {
    await call(roomPath(id), { method: 'DELETE' });
    try {
      const list = await call('/storage/v1/object/list/tablewild-maps', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: id, limit: 1000 }),
      }).then((response) => response.json());
      if (list.length) await call('/storage/v1/object/tablewild-maps', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: list.map(({ name }) => id + '/' + name) }),
      });
    } catch (error) {
      console.error('Could not remove live room map files', error?.status ?? 500);
    }
    return json({ ended: true });
  }
  throw new RequestError(404, 'Unknown live room action.');
}

Deno.serve(async (request) => {
  try { return await handle(request); }
  catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status);
    console.error('Unexpected Tablewild function error', error?.name ?? 'Error');
    return json({ error: 'The live room is temporarily unavailable.' }, 500);
  }
});
