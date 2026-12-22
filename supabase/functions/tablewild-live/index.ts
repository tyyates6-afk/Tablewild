import { characterByteLimit, parseCharacters, tokenControllerId } from './character-data.js';
import { preserveActionRulings } from './action-data.js';
import { applySheetAction, runSheetAction } from './sheet-actions.js';
import { crossesErasedGrid, hiddenGridCellLimit, parseHiddenGridCells } from './grid-shape.js';
import { crossesWall, defaultVision, parseVision, visiblePoint } from './scene-vision.js';
import { jukeboxForPlayer, parseJukebox } from './jukebox-data.js';
import { applyChatReaction, chatForViewer, chatLimit, chatSpeaker, latestVisibleRollId, makeChatEntry } from './chat-data.js';
import { normalizePlayerColor } from './dice-engine.js';
import { annotationsForPlayer, parseAnnotations } from './annotations-data.js';
import { parseRegions, regionsForPlayer } from './regions-data.js';
import { callSessionId, callView, changeCall, parseDiscordVoiceUrl } from './call-data.js';
import { parseConditions } from './conditions-data.js';
import { adjustTokenHealth, movementRestriction, parseTokenCombat } from './combat-data.js';
import { handoutsForPlayer, parseHandouts, sharedHandouts, SHARED_HANDOUT_BYTES, targetedHandouts } from './handout-data.js';
import { parseSceneScale, parseSceneView } from './scene-view.js';
import { consumedHandoff, handoffLifetime, handoffPlayer, parseHandoffContext } from './handoff-data.js';

const project = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const authKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
const revision = Deno.env.get('DENO_DEPLOYMENT_ID')?.match(/_(\d+)$/)?.[1];
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-tablewild-key',
  'Access-Control-Max-Age': '600',
  ...(revision && {
    'Access-Control-Expose-Headers': 'X-Tablewild-Backend-Revision',
    'X-Tablewild-Backend-Revision': 'v' + revision,
  }),
  'Cache-Control': 'no-store',
};
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const keyFormat = /^[\da-f]{64}$/i;
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);
const jsonLimit = 4 * 1024 * 1024 + SHARED_HANDOUT_BYTES + characterByteLimit + hiddenGridCellLimit * 36 + 768 * 1024;
const mapLimit = 32 * 1024 * 1024;

class RequestError extends Error {
  constructor(status, message, code = undefined) { super(message); this.status = status; this.code = code; }
}

function json(value, status = 200) {
  return Response.json(value, { status, headers });
}

async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function roomUpdateTopic(room) {
  return 'tablewild-room-' + await digest('tablewild-updates:' + room.owner_hash);
}

function signalRoomUpdate(room, event) {
  if (!authKey) return;
  const task = (async () => {
    const topic = await roomUpdateTopic(room);
    const response = await fetch(`${project}/realtime/v1/api/broadcast/${topic}/events/${event}`, {
      method: 'POST', headers: { apikey: serviceKey, 'Content-Type': 'application/json' }, body: '{}',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) console.warn('Tablewild realtime notification failed', response.status);
  })().catch(() => console.warn('Tablewild realtime notification unavailable.'));
  globalThis.EdgeRuntime?.waitUntil(task);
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

async function verifiedAccountId(authorization) {
  if (!/^Bearer [\w.-]+$/i.test(authorization ?? '')) return null;
  if (!authKey) throw new RequestError(503, 'Room account access is unavailable.');
  const response = await fetch(project + '/auth/v1/user', { headers: { apikey: authKey, Authorization: authorization } });
  if ([400, 401, 403].includes(response.status)) return null;
  if (!response.ok) throw new RequestError(502, 'Could not verify your Tablewild account.');
  const user = await response.json();
  return !user.is_anonymous && typeof user.id === 'string' && uuid.test(user.id) ? user.id.toLowerCase() : null;
}

async function authorizedRoom(id, rawKey, accountId = () => null) {
  if (!uuid.test(id ?? '') || (rawKey !== null && !keyFormat.test(rawKey))) throw new RequestError(403, 'This invite is invalid.');
  const roomAccount = rawKey === null ? await accountId() : null;
  if (rawKey === null && !roomAccount) throw new RequestError(401, 'Sign in to the Tablewild account that received this room invite.');
  const [rows, hash] = await Promise.all([
    call(roomPath(id, '&select=id,name,owner_hash,invite_hash,player_invites,revision')).then((response) => response.json()),
    rawKey === null ? null : digest(rawKey),
  ]);
  const room = rows[0];
  if (roomAccount) {
    const player = room?.player_invites.find((invite) => invite.accountId === roomAccount && invite.friendInvite === true);
    if (!player) throw new RequestError(404, 'This room invite is unavailable or the room has ended.');
    return { ...room, role: 'player', player };
  }
  if (!room) throw new RequestError(404, 'This live room has ended.');
  if (hash === room.owner_hash) return { ...room, role: 'gm', player: null };
  const invited = room.player_invites.find((invite) => invite.hash === hash || invite.deviceHashes?.includes(hash));
  if (invited) {
    if (invited.accountId && invited.accountId !== await accountId()) {
      throw new RequestError(401, 'This player invite is linked to an account. Sign in to that Tablewild account and reopen the invite.');
    }
    return { ...room, role: 'player', player: invited };
  }
  if (hash !== room.invite_hash) throw new RequestError(403, 'This invite is invalid.');
  const linkedId = room.player_invites.some((invite) => invite.accountId) ? await accountId() : null;
  const player = linkedId ? room.player_invites.find((invite) => invite.accountId === linkedId) : null;
  return { ...room, role: 'player', player };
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

function sanitizeHandouts(entries = [], targeted = []) {
  if (!Array.isArray(entries) || entries.some((entry) => entry?.shared !== true)
    || !Array.isArray(targeted) || targeted.some((entry) => entry?.shared !== false || !Array.isArray(entry.sharedWith))) {
    throw new RequestError(400, 'The shared handout list is invalid.');
  }
  const published = [...entries, ...targeted];
  if (new TextEncoder().encode(JSON.stringify(published)).length > SHARED_HANDOUT_BYTES) {
    throw new RequestError(413, 'The shared handouts are too large.');
  }
  try { return parseHandouts(published); }
  catch (error) { throw new RequestError(400, error.message); }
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
      ...sanitizeSceneObjects(parseTokenCombat, token),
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
  const handouts = sanitizeHandouts(input.handouts, input.targetedHandouts);
  const discordVoiceUrl = parseDiscordVoiceUrl(input.discordVoiceUrl);
  if (input.discordVoiceUrl != null && !discordVoiceUrl) throw new RequestError(400, 'Enter a Discord voice channel or invite link.');
  return {
    sceneId: typeof input.sceneId === 'string' && uuid.test(input.sceneId) ? input.sceneId : null,
    mapKind, mapName: mapName.slice(0, 160), mapVersion: mapKind === 'upload' ? mapVersion : null, width, height,
    grid: { size: grid.size, offsetX: grid.offsetX % grid.size, offsetY: grid.offsetY % grid.size,
      opacity: grid.opacity, visible: grid.visible, snap: grid.snap,
      ...(grid.hiddenCells !== undefined && { hiddenCells: sanitizeGridShape(grid.hiddenCells) }) },
    tokens: safeTokens,
    movementPaused: input.movementPaused === true,
    ...(input.discordVoiceUrl !== undefined && { discordVoiceUrl }),
    ...(input.initialView !== undefined && { initialView: sanitizeSceneObjects(parseSceneView, input.initialView) }),
    ...(input.sceneScale !== undefined && { sceneScale: sanitizeSceneObjects(parseSceneScale, input.sceneScale) }),
    ...(input.vision !== undefined && { vision: sanitizeVision(input.vision) }),
    ...(input.jukebox !== undefined && { jukebox: sanitizeJukebox(input.jukebox) }),
    ...(input.annotations !== undefined && { annotations: sanitizeSceneObjects(parseAnnotations, input.annotations) }),
    ...(input.regions !== undefined && { regions: sanitizeSceneObjects(parseRegions, input.regions) }),
    handouts: sharedHandouts(handouts), targetedHandouts: targetedHandouts(handouts),
    ...(input.characters !== undefined && { characters: sanitizeCharacters(input.characters) }),
  };
}

async function stateRow(id) {
  const data = await call(roomPath(id, '&select=state,revision')).then((response) => response.json());
  if (!data[0]) throw new RequestError(404, 'This live room has ended.');
  return data[0];
}

async function currentState(room, authorize) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const saved = await stateRow(room.id);
    if (saved.revision === room.revision) return { ...saved, room };
    room = await authorize();
  }
  throw new RequestError(409, 'The room is busy. Try again.');
}

function projected(state, room) {
  const { chat, tableCall, campaignRef, healthUpdates, targetedHandouts: selectedHandouts, ...board } = state;
  state = board;
  if (room.role === 'gm') return { ...state, targetedHandouts: selectedHandouts ?? [] };
  const characters = room.player ? (state.characters ?? []).filter((entry) => entry.ownerId === room.player.id) : [];
  const characterIds = new Set(characters.map(({ id }) => id));
  const publicTokens = state.tokens.filter((token) => !token.gmOnly);
  const controllers = new Map(publicTokens.map((token) => [token.id, tokenControllerId(token, state.characters)]));
  const colors = new Map(room.player_invites.map(({ id, color }) => [id, normalizePlayerColor(color)]));
  const origins = publicTokens.filter(({ id }) => room.player ? controllers.get(id) === room.player.id : Boolean(controllers.get(id)));
  const visibleIds = new Set(origins.map(({ id }) => id));
  const vision = state.vision ?? defaultVision;
  const tokens = publicTokens.filter((token) => visibleIds.has(token.id) || visiblePoint(vision, state.grid.size, origins, token)).map((token) => {
    const { controllerId, characterId, partyMemberId, aura, tempHp, ...visible } = token;
    const activeController = controllers.get(token.id);
    return { ...visible, color: colors.get(activeController) ?? visible.color,
      partyVision: Boolean(activeController), playerMovable: Boolean(room.player && activeController === room.player.id),
      ...(tempHp != null && !state.characters?.some(({ id }) => id === characterId) && { tempHp }),
      ...(aura?.visibility === 'players' && { aura }),
      ...(characterIds.has(characterId) && { characterId }) };
  });
  const handouts = handoutsForPlayer([...(state.handouts ?? []), ...(selectedHandouts ?? [])], room.player?.id);
  return {
    ...state, tokens, handouts, characters, jukebox: jukeboxForPlayer(state.jukebox),
    ...(campaignRef && room.player && { campaignRef }),
    annotations: annotationsForPlayer(state.annotations, handouts.map(({ id }) => id)),
    regions: regionsForPlayer(state.regions),
  };
}

function chatViewer(room) {
  return room.role === 'gm' ? 'gm' : room.player?.id ?? null;
}

async function roomCall(request, room, authorize, session) {
  const viewer = chatViewer(room);
  if (!viewer) throw new RequestError(403, 'Use a named player invite to join the table call.');
  if (!callSessionId(session)) throw new RequestError(400, 'Invalid call session.');
  const isRead = request.method === 'GET';
  const input = isRead ? null : { ...await readJson(request, 48 * 1024), session };
  let current = room;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { state, revision } = await stateRow(room.id);
    if (current.revision !== revision) current = await authorize();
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
    if (await update(room.id, revision, { state: { ...state, tableCall: next } })) {
      return json(input.kind === 'leave' ? { left: true } : callView(next, actor, session));
    }
  }
  throw new RequestError(409, 'The room is busy. Try the call action again.');
}

async function roomChat(request, room, authorize) {
  if (request.method === 'GET') {
    const { state, revision, room: actor } = await currentState(room, authorize);
    return json({ messages: chatForViewer(state.chat, chatViewer(actor)), revision });
  }
  const viewer = chatViewer(room);
  if (!viewer) throw new RequestError(403, 'Spectators can read chat. Use a named player invite to send a message.');
  const input = await readJson(request, 16 * 1024);
  if (input?.kind === 'handout' && viewer !== 'gm') throw new RequestError(403, 'Only the GM can post handouts to chat.');
  let actor = room;
  let entry;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { state, revision } = await stateRow(room.id);
    if (actor.revision !== revision) actor = await authorize();
    if (actor.revision !== revision) continue;
    if (chatViewer(actor) !== viewer) throw new RequestError(403, 'This invite can no longer post to chat.');
    const log = state.chat ?? [];
    if (input?.kind === 'apply-sheet-action') {
      if (viewer !== 'gm') throw new RequestError(403, 'Only the GM can apply an action to a token.');
      const index = log.findIndex(({ id }) => id === input.entryId);
      if (index < 0 || !chatForViewer([log[index]], viewer).length) throw new RequestError(404, 'That action is unavailable.');
      let result;
      try { result = applySheetAction(state, log[index], input); }
      catch (error) { throw new RequestError(400, error.message); }
      if (!result) return json({ entry: chatForViewer([log[index]], viewer)[0], revision });
      const { entry: applied, ...patch } = result;
      if (patch.characters) patch.characters = sanitizeCharacters(patch.characters);
      const next = [...log];
      next[index] = applied;
      const accepted = await update(room.id, revision, { state: { ...state, ...patch, chat: next } });
      if (!accepted) continue;
      signalRoomUpdate(actor, 'combat-changed');
      return json({ entry: chatForViewer([applied], viewer)[0], revision: accepted });
    }
    if (input?.kind === 'reaction') {
      let result;
      try { result = applyChatReaction(log, input, viewer); }
      catch (error) { throw new RequestError(400, error.message); }
      if (!result) throw new RequestError(404, 'That message is unavailable.');
      if (!result.changed) return json({ entry: chatForViewer([result.entry], viewer)[0], revision });
      const accepted = await update(room.id, revision, { state: { ...state, chat: result.entries } });
      if (!accepted) continue;
      if (result.entry.audience === 'public') signalRoomUpdate(actor, 'chat-changed');
      return json({ entry: chatForViewer([result.entry], viewer)[0], revision: accepted });
    }
    const known = log.find(({ id }) => id === input?.id);
    if (known) {
      if (known.authorId !== viewer) throw new RequestError(409, 'Use a new chat entry ID.');
      return json({ entry: chatForViewer([known], viewer)[0], revision });
    }
    const author = { id: viewer, name: actor.player?.name ?? 'GM', color: actor.player?.color };
    let patch = {};
    try {
      if (input?.kind === 'sheet-action') {
        const result = runSheetAction(state, input, author);
        if (!result) throw new RequestError(403, 'Use an action from your assigned character sheet.');
        const { entry: used, ...updates } = result;
        if (updates.characters) updates.characters = sanitizeCharacters(updates.characters);
        entry = used;
        patch = updates;
      } else if (!entry || input?.kind !== 'roll') {
        entry = makeChatEntry(input, author, {
          canWhisper: (target) => viewer === 'gm' ? actor.player_invites.some(({ id }) => id === target) : target === 'gm',
          allowSpeaker: (speakerId) => chatSpeaker(state.characters, speakerId, viewer),
          handouts: state.handouts,
        });
      }
    } catch (error) {
      if (error instanceof RequestError) throw error;
      throw new RequestError(400, error.message);
    }
    const accepted = await update(room.id, revision, { state: { ...state, ...patch, chat: [...log, entry].slice(-chatLimit) } });
    if (accepted) {
      if (entry.audience === 'public') signalRoomUpdate(actor, 'chat-changed');
      return json({ entry: chatForViewer([entry], viewer)[0], revision: accepted });
    }
  }
  throw new RequestError(409, 'The room is busy. Try sending the message again.');
}

async function changeRoomTokenHealth(request, room, authorize) {
  if (room.role !== 'gm') throw new RequestError(403, 'Only the GM can adjust token health.');
  const { id, tokenId, amount, operation, sceneId, mapVersion } = await readJson(request, 4096) ?? {};
  if (typeof id !== 'string' || !uuid.test(id) || typeof tokenId !== 'string' || !tokenId || tokenId.length > 120) {
    throw new RequestError(400, 'Choose a token on this scene.');
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { state, revision, room: actor } = await currentState(room, authorize);
    if (actor.role !== 'gm') throw new RequestError(403, 'Only the GM can adjust token health.');
    if (state.healthUpdates?.includes(id)) return json({ revision });
    if ((state.sceneId ?? null) !== (sceneId ?? null) || (state.mapVersion ?? null) !== (mapVersion ?? null)) {
      throw new RequestError(409, 'The scene changed. Select a token on the current map.');
    }
    const token = state.tokens.find(({ id }) => id === tokenId);
    if (!token) throw new RequestError(409, 'That token is no longer on this map.');
    let patch;
    try { patch = adjustTokenHealth(state, tokenId, amount, operation); }
    catch (error) { throw new RequestError(400, error.message); }
    if (patch.characters) patch.characters = sanitizeCharacters(patch.characters);
    const healthUpdates = [...(state.healthUpdates ?? []), id].slice(-40);
    const accepted = await update(room.id, revision, { state: { ...state, ...patch, healthUpdates } });
    if (accepted) {
      if (!token.gmOnly) signalRoomUpdate(actor, 'combat-changed');
      return json({ revision: accepted });
    }
  }
  throw new RequestError(409, 'The room is busy. Check the token, then try again.');
}

async function registerInvite(request, room, authorize) {
  const { playerId, name, inviteKey, color } = await readJson(request) ?? {};
  if (typeof playerId !== 'string' || !uuid.test(playerId) || typeof name !== 'string'
    || !name.trim() || name.trim().length > 60 || !keyFormat.test(inviteKey ?? '')) {
    throw new RequestError(400, 'Enter a valid player name and invite.');
  }
  const id = playerId.toLowerCase();
  const playerName = name.trim();
  const hash = await digest(inviteKey);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const record = attempt === 0 ? room : await authorize();
    const invites = record.player_invites;
    if (hash === record.owner_hash || hash === record.invite_hash || invites.some((invite) => invite.id !== id && invite.hash === hash)) {
      throw new RequestError(400, 'Use a distinct invite for this player.');
    }
    const previous = invites.find((invite) => invite.id === id);
    if (previous?.hash === hash && previous.name === playerName) return json({ ready: true });
    const next = [...invites.filter((invite) => invite.id !== id),
      { color: normalizePlayerColor(color), ...previous, id, name: playerName, hash }];
    if (await update(room.id, record.revision, { player_invites: next })) return json({ ready: true });
  }
  throw new RequestError(409, 'The room is busy. Try copying the invite again.');
}

async function changePlayerColor(request, room, authorize) {
  const { color } = await readJson(request, 1024) ?? {};
  const selected = normalizePlayerColor(color);
  if (color !== null && !selected) throw new RequestError(400, 'Choose a valid player color.');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt > 0) room = await authorize();
    if (!room.player) throw new RequestError(403, 'Join as a named player to choose your color.');
    if ((room.player.color ?? null) === selected) return json({ color: selected, revision: room.revision });
    const invites = room.player_invites.map((invite) => invite.id === room.player.id ? { ...invite, color: selected } : invite);
    const revision = await update(room.id, room.revision, { player_invites: invites });
    if (revision) {
      signalRoomUpdate(room, 'player-color-changed');
      return json({ color: selected, revision });
    }
  }
  throw new RequestError(409, 'The room is busy. Try setting your color again.');
}

async function claimPlayer(room, authorize, accountId) {
  const userId = await accountId();
  if (!userId) throw new RequestError(401, 'Sign in to link your Tablewild account.');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt > 0) room = await authorize();
    if (!room.player) throw new RequestError(403, 'Open your named player invite to link it to your account.');
    if (room.player.accountId === userId) return json({ linked: true });
    if (room.player_invites.some((invite) => invite.accountId === userId)) {
      throw new RequestError(409, 'Your account already has a player in this room.');
    }
    const invites = room.player_invites.map((invite) => invite.id === room.player.id ? { ...invite, accountId: userId } : invite);
    if (await update(room.id, room.revision, { player_invites: invites })) return json({ linked: true });
  }
  throw new RequestError(409, 'The room is busy. Try linking your account again.');
}

async function sendFriendInvite(request, room, authorize, accountId) {
  const sender = await accountId();
  if (!sender) throw new RequestError(401, 'Sign in to invite a friend.');
  const { friendId, player } = await readJson(request, 4096) ?? {};
  if (typeof friendId !== 'string' || !uuid.test(friendId)
    || (player !== null && (typeof player?.id !== 'string' || !uuid.test(player.id)
      || typeof player.name !== 'string' || !player.name.trim() || player.name.trim().length > 60))) {
    throw new RequestError(400, 'Choose a friend and a valid player slot.');
  }
  const friendshipQuery = new URLSearchParams({ id: 'eq.' + friendId, accepted: 'eq.true',
    or: `(user_low.eq.${sender},user_high.eq.${sender})`, select: 'user_low,user_high', limit: '1' });
  const [friendship] = await call('/rest/v1/tablewild_friendships?' + friendshipQuery).then((response) => response.json());
  if (!friendship) throw new RequestError(404, 'This friend connection is unavailable.');
  const recipient = friendship.user_low === sender ? friendship.user_high : friendship.user_low;
  const profileQuery = new URLSearchParams({ user_id: `in.(${sender},${recipient})`, select: 'user_id,handle' });
  const profiles = await call('/rest/v1/tablewild_profiles?' + profileQuery).then((response) => response.json());
  const handles = new Map(profiles.map(({ user_id, handle }) => [user_id, handle]));
  if (!handles.has(sender) || !handles.has(recipient)) throw new RequestError(404, 'This friend connection is unavailable.');
  const slotId = player?.id.toLowerCase() ?? crypto.randomUUID();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt > 0) room = await authorize();
    const invites = room.player_invites;
    const linked = invites.find((invite) => invite.accountId === recipient);
    if (player && linked && linked.id !== slotId) {
      throw new RequestError(409, 'This friend already has a different player slot in this room.');
    }
    const previous = linked ?? invites.find((invite) => invite.id === slotId);
    if (previous?.accountId && previous.accountId !== recipient) {
      throw new RequestError(409, 'That player slot is linked to another account.');
    }
    const slot = { id: previous?.id ?? slotId, name: player?.name.trim() ?? previous?.name ?? handles.get(recipient) };
    if (previous?.friendInvite && previous.name === slot.name) return json({ player: slot });
    const next = { color: normalizePlayerColor(player?.color), ...previous, ...slot,
      accountId: recipient, friendInvite: true, inviter: handles.get(sender) };
    if (await update(room.id, room.revision, { player_invites: [...invites.filter(({ id }) => id !== slot.id), next] })) {
      return json({ player: slot });
    }
  }
  throw new RequestError(409, 'The room is busy. Try sending the invite again.');
}

async function friendInvitations(accountId) {
  const recipient = await accountId();
  if (!recipient) throw new RequestError(401, 'Sign in to see your room invitations.');
  const query = new URLSearchParams({ select: 'id,name,player_invites',
    player_invites: 'cs.' + JSON.stringify([{ accountId: recipient, friendInvite: true }]), order: 'created_at.desc,id.asc', limit: '100' });
  const rooms = await call('/rest/v1/tablewild_rooms?' + query).then((response) => response.json());
  const invitations = rooms.flatMap(({ id, name, player_invites }) => {
    const player = player_invites.find((invite) => invite.accountId === recipient && invite.friendInvite === true);
    return player ? [{ id, name, playerName: player.name, inviter: player.inviter }] : [];
  });
  return json({ invitations });
}

async function update(id, revision, fields) {
  const response = await call(roomPath(id, '&revision=eq.' + revision + '&select=revision'), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({ ...fields, revision: revision + 1 }),
  });
  const [saved] = await response.json();
  return saved?.revision ?? null;
}

function randomSecret() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function createHandoff(request, room, authorize) {
  const input = await readJson(request, 4096);
  let context;
  try { context = parseHandoffContext(input?.context); }
  catch { throw new RequestError(400, 'The handoff view is invalid.'); }
  const token = randomSecret(), hash = await digest(token);
  const expiresAt = Date.now() + handoffLifetime;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt) room = await authorize();
    if (room.role !== 'player' || !room.player) throw new RequestError(403, 'Only a named player can hand off their seat.');
    const invites = room.player_invites.map((player) => player.id === room.player.id
      ? { ...player, handoff: { hash, expiresAt, context } } : player);
    if (await update(room.id, room.revision, { player_invites: invites })) {
      return json({ token, expiresAt, playerId: room.player.id });
    }
  }
  throw new RequestError(409, 'The room is busy. Try creating a handoff again.');
}

async function consumeHandoff(request, id, accountId) {
  const { token } = await readJson(request, 1024) ?? {};
  if (!uuid.test(id ?? '') || !keyFormat.test(token ?? '')) throw new RequestError(400, 'This handoff is invalid.');
  const hash = await digest(token);
  const key = randomSecret(), deviceHash = await digest(key);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const rows = await call(roomPath(id, '&select=id,player_invites,revision')).then((response) => response.json());
    const room = rows[0];
    const player = room && handoffPlayer(room.player_invites, hash);
    if (!player) throw new RequestError(410, 'This handoff has expired or has already been used.');
    if (player.accountId && player.accountId !== await accountId()) {
      throw new RequestError(401, 'Sign in to the same Tablewild account to use this handoff.');
    }
    // A single room revision CAS both consumes the code and installs the bearer.
    // Concurrent consumers cannot both win; retries re-read the consumed code.
    const invites = consumedHandoff(room.player_invites, player.id, deviceHash);
    if (Date.now() >= player.handoff.expiresAt) throw new RequestError(410, 'This handoff has expired.');
    if (await update(id, room.revision, { player_invites: invites })) {
      return json({ key, playerId: player.id, context: player.handoff.context });
    }
  }
  throw new RequestError(409, 'The room is busy. Try opening the handoff again.');
}

function objectPath(id, version) {
  return '/storage/v1/object/tablewild-maps/' + id + '/' + version;
}

async function create(request, id, rawKey) {
  if (!uuid.test(id ?? '') || !keyFormat.test(rawKey ?? '')) throw new RequestError(400, 'The room key is invalid.');
  const { name, inviteKey, state, campaignRef } = await readJson(request) ?? {};
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || !keyFormat.test(inviteKey ?? '') || inviteKey === rawKey) {
    throw new RequestError(400, 'The room name or invite is invalid.');
  }
  const [owner_hash, invite_hash] = await Promise.all([digest(rawKey), digest(inviteKey)]);
  const saved = sanitizeState(state);
  if (typeof campaignRef === 'string' && uuid.test(campaignRef)) saved.campaignRef = campaignRef.toLowerCase();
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
  let verifiedAccount;
  const accountId = () => verifiedAccount ??= verifiedAccountId(request.headers.get('authorization'));
  if (action === 'consume-handoff' && request.method === 'POST') return consumeHandoff(request, id, accountId);
  if (action === 'friend-invitations' && request.method === 'GET') return friendInvitations(accountId);
  const authorize = () => authorizedRoom(id, rawKey, accountId);
  const room = await authorize();
  if (action === 'handoff' && request.method === 'POST') return createHandoff(request, room, authorize);
  if (action === 'player-color' && request.method === 'POST') return changePlayerColor(request, room, authorize);
  if (action === 'claim-player' && request.method === 'POST') return claimPlayer(room, authorize, accountId);
  if (action === 'chat' && ['GET', 'POST'].includes(request.method)) return roomChat(request, room, authorize);
  if (action === 'token-health' && request.method === 'POST') return changeRoomTokenHealth(request, room, authorize);
  if (action === 'call' && ['GET', 'POST'].includes(request.method)) return roomCall(request, room, authorize, params.get('session'));
  if (action === 'state' && request.method === 'GET') {
    const viewer = params.get('viewer');
    if (Number(params.get('after')) === room.revision && (viewer === null || viewer === (room.player?.id ?? ''))) {
      return json({ unchanged: true, revision: room.revision });
    }
    const { state, revision, room: actor } = await currentState(room, authorize);
    return json({ name: actor.name, playerName: actor.player?.name ?? null, playerId: actor.player?.id ?? null,
      canLinkAccount: Boolean(actor.player && !actor.player.accountId), revision, state: projected(state, actor),
      lastVisibleRoll: latestVisibleRollId(state.chat, chatViewer(actor)),
      ...(actor.player && { playerColor: normalizePlayerColor(actor.player.color) }),
      ...(actor.role === 'gm' && { playerColors: actor.player_invites.map(({ id, color }) => ({ id, color: normalizePlayerColor(color) })) }),
      ...(authKey && { realtime: { topic: await roomUpdateTopic(actor), apiKey: authKey } }) });
  }
  if (action === 'ping' && request.method === 'POST') {
    const ping = await readJson(request) ?? {};
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { state, revision } = await currentState(room, authorize);
      if (!uuid.test(ping.id ?? '') || ping.mapVersion !== state.mapVersion || (ping.sceneId ?? null) !== (state.sceneId ?? null)
        || !finite(ping.x, 0, state.width) || !finite(ping.y, 0, state.height)) {
        throw new RequestError(400, 'Choose a spot on the current map.');
      }
      const latest = { id: ping.id, x: ping.x, y: ping.y, mapVersion: state.mapVersion, sceneId: state.sceneId ?? null, at: Date.now() };
      const updated = await update(id, revision, { state: { ...state, ping: latest } });
      if (updated) return json({ revision: updated });
    }
    throw new RequestError(409, 'The table is busy. Try pinging again.');
  }
  if ((action === 'move' || action === 'undo-move') && request.method === 'POST') {
    const undo = action === 'undo-move';
    if (undo && room.role !== 'gm') throw new RequestError(403, 'Only the GM can undo a token move.');
    const { tokenId, x, y, mapKind, mapVersion, sceneId, expected } = await readJson(request, 4096) ?? {};
    let actor = room;
    for (let retry = 0; retry < 5; retry += 1) {
      const { state, revision } = await stateRow(id);
      if (revision !== actor.revision) {
        actor = await authorize();
        if (actor.revision !== revision) continue;
      }
      if (undo && actor.role !== 'gm') throw new RequestError(403, 'Only the GM can undo a token move.');
      const token = state.tokens.find(({ id }) => id === tokenId);
      if (actor.role === 'player' && (!actor.player || tokenControllerId(token, state.characters) !== actor.player.id)) {
        throw new RequestError(403, 'You can move only your assigned tokens.');
      }
      if (state.mapVersion !== mapVersion || (state.sceneId ?? null) !== (sceneId ?? null) || (undo && state.mapKind !== mapKind)) {
        throw new RequestError(409, 'The map changed. Try moving the token again.', 'stale_move');
      }
      if (!token) throw new RequestError(409, 'That token is no longer on this map.', 'stale_move');
      if (undo && (token.x !== expected?.x || token.y !== expected?.y)) {
        throw new RequestError(409, 'That token moved since this move was recorded.', 'stale_move');
      }
      const restriction = movementRestriction(token, actor.role === 'gm', state.movementPaused);
      if (restriction) throw new RequestError(409, restriction, 'stale_move');
      if (!finite(x, 0, state.width) || !finite(y, 0, state.height)) {
        throw new RequestError(400, 'That position is outside the map.');
      }
      if (actor.role === 'player' && crossesWall(state.vision ?? defaultVision, token, { x, y })) {
        throw new RequestError(400, 'A wall or barrier blocks that move.');
      }
      if (actor.role === 'player' && crossesErasedGrid(state.grid, token, { x, y })) {
        throw new RequestError(400, 'That move crosses an erased grid square.');
      }
      const previous = { x: token.x, y: token.y };
      token.x = x;
      token.y = y;
      const updated = await update(id, revision, { state });
      if (updated) {
        if (!token.gmOnly) signalRoomUpdate(actor, 'token-moved');
        return json({ revision: updated, ...(actor.role === 'gm' && !undo && { previous }) });
      }
    }
    throw new RequestError(409, 'The table is busy. Try moving the token again.');
  }
  if (action === 'edit-character' && request.method === 'POST' && room.role === 'player') {
    const { id: characterId, field, value } = await readJson(request) ?? {};
    if (typeof characterId !== 'string' || !uuid.test(characterId) || typeof field !== 'string' || typeof value !== 'string') {
      throw new RequestError(400, 'Choose a valid character sheet field.');
    }
    for (let retry = 0; retry < 5; retry += 1) {
      const { state, revision, room: actor } = await currentState(room, authorize);
      const character = state.characters?.find((entry) => entry.id === characterId);
      if (!actor.player || character?.ownerId !== actor.player.id) throw new RequestError(403, 'You can edit only your assigned character sheets.');
      let edit = value;
      if (field === 'actions') {
        try { edit = preserveActionRulings(value, character.fields.actions); }
        catch (error) { throw new RequestError(400, error.message); }
      }
      character.fields = { ...character.fields, [field]: edit };
      state.characters = sanitizeCharacters(state.characters);
      const updated = await update(id, revision, { state });
      if (updated) return json({ revision: updated });
    }
    throw new RequestError(409, 'The table is busy. Try editing the sheet again.');
  }
  if (action === 'map' && request.method === 'GET') {
    const { state } = await currentState(room, authorize);
    if (state.mapKind !== 'upload') throw new RequestError(404, 'This room does not have an uploaded map.');
    let response;
    if (params.get('variant') === 'low') {
      response = await fetch(project + objectPath(id, state.mapVersion + '-low'), {
        headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey },
      });
      // Older rooms have no sibling. Only missing objects fall back; storage
      // outages remain errors instead of downloading a second large object.
      if (!response.ok && ![400, 404].includes(response.status)) throw new RequestError(502, 'The live map could not be reached.');
    }
    if (!response?.ok) response = await call(objectPath(id, state.mapVersion));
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
      const updated = await update(id, revision, { state: { ...state, cameraFocus } });
      if (updated) return json({ revision: updated });
    }
    throw new RequestError(409, 'The table is busy. Share the view again.');
  }
  if (action === 'invite' && request.method === 'POST') return registerInvite(request, room, authorize);
  if (action === 'invite-friend' && request.method === 'POST') return sendFriendInvite(request, room, authorize, accountId);
  if (action === 'map' && request.method === 'PUT') {
    const version = params.get('version');
    const type = request.headers.get('content-type');
    if (!uuid.test(version ?? '') || !imageTypes.has(type)) throw new RequestError(415, 'Choose a supported map image.');
    const variant = params.get('variant');
    if (variant !== null && variant !== 'low') throw new RequestError(400, 'The map variant is invalid.');
    if (variant === 'low' && type !== 'image/webp') throw new RequestError(415, 'Use a WebP low-data map.');
    const blob = await readBytes(request, variant === 'low' ? 4 * 1024 * 1024 : mapLimit);
    if (!blob.size) throw new RequestError(400, 'Choose a map image.');
    await call(objectPath(id, version + (variant === 'low' ? '-low' : '')), {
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
    const publicIds = new Set(Array.isArray(state?.handouts) ? state.handouts.map((entry) => entry?.id) : []);
    const targeted = state?.targetedHandouts === undefined
      ? saved.state.targetedHandouts?.filter(({ id }) => !publicIds.has(id)) : state.targetedHandouts;
    const next = sanitizeState({
      ...state,
      grid,
      initialView: state?.initialView === undefined && sameMap ? saved.state.initialView : state?.initialView,
      sceneScale: state?.sceneScale === undefined && sameMap ? saved.state.sceneScale : state?.sceneScale,
      vision: state?.vision === undefined && sameMap ? saved.state.vision : state?.vision,
      annotations: state?.annotations === undefined && sameMap ? saved.state.annotations : state?.annotations,
      regions: state?.regions === undefined && sameMap ? saved.state.regions : state?.regions,
      jukebox: state?.jukebox === undefined ? saved.state.jukebox : state.jukebox,
      movementPaused: state?.movementPaused ?? saved.state.movementPaused,
      discordVoiceUrl: state?.discordVoiceUrl === undefined ? saved.state.discordVoiceUrl : state.discordVoiceUrl,
      handouts: state?.handouts === undefined ? saved.state.handouts : state.handouts,
      targetedHandouts: targeted,
      characters: state?.characters === undefined ? saved.state.characters : state.characters,
    });
    if (saved.state.chat !== undefined) next.chat = saved.state.chat;
    if (saved.state.healthUpdates !== undefined) next.healthUpdates = saved.state.healthUpdates;
    if (saved.state.tableCall !== undefined) next.tableCall = saved.state.tableCall;
    if (saved.state.campaignRef !== undefined) next.campaignRef = saved.state.campaignRef;
    if (sameMap && saved.state.cameraFocus !== undefined) next.cameraFocus = saved.state.cameraFocus;
    if (saved.state.ping?.mapVersion === next.mapVersion && saved.state.mapKind === next.mapKind && (saved.state.sceneId ?? null) === next.sceneId) next.ping = saved.state.ping;
    const accepted = await update(id, revision, { state: next });
    if (!accepted) throw new RequestError(409, 'The room changed. Retrying the update may help.');
    const previousTurn = saved.state.tokens.find((token) => token.turnRound && !token.gmOnly);
    const currentTurn = next.tokens.find((token) => token.turnRound && !token.gmOnly);
    if (Boolean(saved.state.movementPaused) !== next.movementPaused || previousTurn?.id !== currentTurn?.id
      || previousTurn?.turnRound !== currentTurn?.turnRound) signalRoomUpdate(room, 'combat-changed');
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
    if (error instanceof RequestError) return json({ error: error.message, code: error.code }, error.status);
    console.error('Unexpected Tablewild function error', error?.name ?? 'Error');
    return json({ error: 'The live room is temporarily unavailable.' }, 500);
  }
});
