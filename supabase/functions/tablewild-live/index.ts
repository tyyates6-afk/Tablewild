import { characterByteLimit, parseCharacters } from './character-data.js';
import { hiddenGridCellLimit, parseHiddenGridCells } from './grid-shape.js';
import { crossesWall, defaultVision, parseVision, visiblePoint } from './scene-vision.js';
import { jukeboxForPlayer, parseJukebox } from './jukebox-data.js';
import { chatForViewer, chatLimit, makeChatEntry } from './chat-data.js';
import { annotationsForPlayer, parseAnnotations } from './annotations-data.js';
import { parseRegions, regionsForPlayer } from './regions-data.js';
import { callSessionId, callView, changeCall } from './call-data.js';
import { parseConditions } from './conditions-data.js';
import { parseSceneView } from './scene-view.js';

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
const jsonLimit = 4 * 1024 * 1024 + handoutLimit + characterByteLimit + hiddenGridCellLimit * 36 + 768 * 1024;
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

async function readJson(request, limit = jsonLimit) {
  const bytes = await readBytes(request, limit);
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

function sanitizeVision(vision) {
  try {
    return parseVision(vision);
  } catch (error) {
    throw new RequestError(400, error.message);
  }
}

function sanitizeJukebox(jukebox) {
  try {
    return parseJukebox(jukebox);
  } catch (error) {
    throw new RequestError(400, error.message);
  }
}

function sanitizeSceneObjects(parse, value) {
  try {
    return parse(value);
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
      conditions: sanitizeSceneObjects(parseConditions, token.conditions),
      ...(typeof token.partyMemberId === 'string' && token.partyMemberId.trim() && token.partyMemberId.length <= 120
        && { partyMemberId: token.partyMemberId }),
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
    ...(input.initialView !== undefined && { initialView: sanitizeSceneObjects(parseSceneView, input.initialView) }),
    ...(input.vision !== undefined && { vision: sanitizeVision(input.vision) }),
    ...(input.jukebox !== undefined && { jukebox: sanitizeJukebox(input.jukebox) }),
    ...(input.annotations !== undefined && { annotations: sanitizeSceneObjects(parseAnnotations, input.annotations) }),
    ...(input.regions !== undefined && { regions: sanitizeSceneObjects(parseRegions, input.regions) }),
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
  const { chat, tableCall, ...board } = state;
  state = board;
  if (room.role === 'gm') return state;
  const characters = room.player ? (state.characters ?? []).filter((entry) => entry.ownerId === room.player.id) : [];
  const characterIds = new Set(characters.map(({ id }) => id));
  const publicTokens = state.tokens.filter((token) => !token.gmOnly);
  const origins = publicTokens.filter((token) => room.player ? controlsToken(room, token) : Boolean(token.controllerId));
  const visibleIds = new Set(origins.map(({ id }) => id));
  const vision = state.vision ?? defaultVision;
  const tokens = publicTokens.filter((token) => visibleIds.has(token.id) || visiblePoint(vision, state.grid.size, origins, token)).map((token) => {
    const { controllerId, characterId, partyMemberId, ...visible } = token;
    return { ...visible, partyVision: Boolean(controllerId), playerMovable: controlsToken(room, token),
      ...(characterIds.has(characterId) && { characterId }) };
  });
  const handouts = (state.handouts ?? []).filter((entry) => entry.shared === true);
  return {
    ...state, tokens, handouts, characters, jukebox: jukeboxForPlayer(state.jukebox),
    annotations: annotationsForPlayer(state.annotations, handouts.map(({ id }) => id)),
    regions: regionsForPlayer(state.regions),
  };
}

function chatViewer(room) {
  return room.role === 'gm' ? 'gm' : room.player?.id ?? null;
}

async function roomCall(request, room, rawKey, session) {
  const viewer = chatViewer(room);
  if (!viewer) throw new RequestError(403, 'Use a named player invite to join the table call.');
  if (!callSessionId(session)) throw new RequestError(400, 'Invalid call session.');
  const isRead = request.method === 'GET';
  const input = isRead ? null : { ...await readJson(request, 48 * 1024), session };
  let current = room;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { state, revision } = await stateRow(room.id);
    if (current.revision !== revision) current = await authorizedRoom(room.id, rawKey);
    if (current.revision !== revision) continue;
    if (chatViewer(current) !== viewer) throw new RequestError(403, 'This invite can no longer join the table call.');
    const actor = { id: viewer, name: current.player?.name ?? 'GM' };
    if (isRead) {
      const result = callView(state.tableCall, actor, session);
      if (!result) throw new RequestError(410, 'Your table call session ended. Join again to reconnect.');
      return json(result);
    }
    const { call: next, error, status } = changeCall(state.tableCall, actor, input);
    if (error) throw new RequestError(status, error);
    if (!next) return json({ left: true });
    if (await update(room.id, revision, { ...state, tableCall: next })) {
      return json(input.kind === 'leave' ? { left: true } : callView(next, actor, session));
    }
  }
  throw new RequestError(409, 'The room is busy. Try the call action again.');
}

async function roomChat(request, room, rawKey) {
  const viewer = chatViewer(room);
  if (request.method === 'GET') {
    const { state, revision } = await stateRow(room.id);
    return json({ messages: chatForViewer(state.chat, viewer), revision });
  }
  if (!viewer) throw new RequestError(403, 'Spectators can read chat. Use a named player invite to send a message.');
  const input = await readJson(request, 16 * 1024);
  let actor = room;
  let entry;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { state, revision } = await stateRow(room.id);
    if (actor.revision !== revision) actor = await authorizedRoom(room.id, rawKey);
    if (actor.revision !== revision) continue;
    if (chatViewer(actor) !== viewer) throw new RequestError(403, 'This invite can no longer post to chat.');
    const log = state.chat ?? [];
    const known = log.find(({ id }) => id === input?.id);
    if (known) {
      if (known.authorId !== viewer) throw new RequestError(409, 'Use a new chat entry ID.');
      return json({ entry: chatForViewer([known], viewer)[0], revision });
    }
    try {
      entry ??= makeChatEntry(input, { id: viewer, name: actor.player?.name ?? 'GM' }, (target) =>
        viewer === 'gm' ? actor.player_invites.some(({ id }) => id === target) : target === 'gm');
    } catch (error) {
      throw new RequestError(400, error.message);
    }
    const accepted = await update(room.id, revision, { ...state, chat: [...log, entry].slice(-chatLimit) });
    if (accepted) return json({ entry: chatForViewer([entry], viewer)[0], revision: accepted });
  }
  throw new RequestError(409, 'The room is busy. Try sending the message again.');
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
  if (action === 'chat' && ['GET', 'POST'].includes(request.method)) return roomChat(request, room, rawKey);
  if (action === 'call' && ['GET', 'POST'].includes(request.method)) return roomCall(request, room, rawKey, params.get('session'));
  if (action === 'state' && request.method === 'GET') {
    if (Number(params.get('after')) === room.revision) return json({ unchanged: true, revision: room.revision });
    const saved = await stateRow(id);
    return json({ name: room.name, playerName: room.player?.name ?? null, playerId: room.player?.id ?? null,
      revision: saved.revision, state: projected(saved.state, room) });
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
      if (crossesWall(state.vision ?? defaultVision, token, { x, y })) {
        throw new RequestError(400, 'A wall or barrier blocks that move.');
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
  if (action === 'share-view' && request.method === 'POST') {
    const input = await readJson(request, 4096);
    const view = sanitizeSceneObjects(parseSceneView, input?.view);
    if (!view || typeof input.id !== 'string' || !uuid.test(input.id)) throw new RequestError(400, 'Choose a valid map view.');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { state, revision } = await stateRow(id);
      if (input.mapKind !== state.mapKind || input.mapVersion !== state.mapVersion || (input.sceneId ?? null) !== (state.sceneId ?? null)) {
        throw new RequestError(409, 'The map changed. Share the view again after the room syncs.');
      }
      if (state.cameraFocus?.id === input.id) return json({ revision });
      const cameraFocus = { id: input.id, view, sceneId: state.sceneId ?? null, mapKind: state.mapKind, mapVersion: state.mapVersion };
      const updated = await update(id, revision, { ...state, cameraFocus });
      if (updated) return json({ revision: updated });
    }
    throw new RequestError(409, 'The table is busy. Share the view again.');
  }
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
      initialView: state?.initialView === undefined && sameMap ? saved.state.initialView : state?.initialView,
      vision: state?.vision === undefined && sameMap ? saved.state.vision : state?.vision,
      annotations: state?.annotations === undefined && sameMap ? saved.state.annotations : state?.annotations,
      regions: state?.regions === undefined && sameMap ? saved.state.regions : state?.regions,
      jukebox: state?.jukebox === undefined ? saved.state.jukebox : state.jukebox,
      handouts: state?.handouts === undefined ? saved.state.handouts : state.handouts,
      characters: state?.characters === undefined ? saved.state.characters : state.characters,
    });
    if (saved.state.chat !== undefined) next.chat = saved.state.chat;
    if (saved.state.tableCall !== undefined) next.tableCall = saved.state.tableCall;
    if (sameMap && saved.state.cameraFocus !== undefined) next.cameraFocus = saved.state.cameraFocus;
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
