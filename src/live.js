import { sharedHandouts, targetedHandouts } from './handout-data.js';
import { recordBackendRevision } from './version.js';
import { defaultVision } from '../supabase/functions/tablewild-live/scene-vision.js';
import { defaultJukebox } from '../supabase/functions/tablewild-live/jukebox-data.js';
import { defaultAnnotations } from '../supabase/functions/tablewild-live/annotations-data.js';
import { defaultRegions } from '../supabase/functions/tablewild-live/regions-data.js';
import { accountApi } from './account-api.js';
import { defaultSceneScale } from '../supabase/functions/tablewild-live/scene-view.js';
import { lowDataMap } from './live-map.js';

const endpoint = 'https://ulmohuyglnwvyrwktqfz.supabase.co/functions/v1/tablewild-live';
const tokenKeys = ['name', 'x', 'y', 'size', 'color', 'image', 'gmOnly', 'controllerId', 'characterId', 'hp', 'maxHp', 'initiative', 'turnRound', 'partyMemberId',
  'rotation', 'flipX', 'flipY', 'movementLocked', 'tempHp'];

export function makeRoom() {
  const secret = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (value) => value.toString(16).padStart(2, '0')).join('');
  return { id: crypto.randomUUID(), key: secret(), inviteKey: secret() };
}

export async function makePlayerInviteKey(room, playerId) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(room.key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode('tablewild-player:' + room.id + ':' + playerId));
  return Array.from(new Uint8Array(signature), (value) => value.toString(16).padStart(2, '0')).join('');
}

export function readInvite() {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get('room');
  const key = params.get('invite');
  return /^[\da-f-]{36}$/i.test(id ?? '') && (key === null || /^[\da-f]{64}$/i.test(key)) ? { id, key, isGuest: true } : null;
}

export function inviteLink(room, publicSite = location.href) {
  const url = new URL(publicSite.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Enter the Tablewild site URL.');
  url.search = 'mode=player';
  url.hash = new URLSearchParams({ room: room.id, ...(room.inviteKey && { invite: room.inviteKey }) });
  return url.href;
}

export function readHandoff() {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get('room'), token = params.get('handoff');
  return /^[\da-f-]{36}$/i.test(id ?? '') && /^[\da-f]{64}$/i.test(token ?? '') ? { id, token } : null;
}

export function handoffLink(roomId, token, publicSite = location.href) {
  if (!/^[\da-f-]{36}$/i.test(roomId ?? '') || !/^[\da-f]{64}$/i.test(token ?? '')) throw new Error('The handoff is invalid.');
  const url = new URL(publicSite.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Enter the Tablewild site URL.');
  url.search = 'mode=player';
  url.hash = new URLSearchParams({ room: roomId, handoff: token });
  return url.href;
}

async function request(room, action, { method = 'GET', data, image, query = {}, keepalive = false, accessToken, signedIn = false } = {}) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({ action, ...(room && { room: room.id }), ...query });
  const headers = {};
  if (room?.key) headers['X-Tablewild-Key'] = room.key;
  const token = accessToken ?? ((signedIn || room?.isGuest) ? await accountApi.accessToken() : null);
  if (signedIn && !token) throw new Error('Sign in to your Tablewild account.');
  if (token) headers.Authorization = 'Bearer ' + token;
  if (image) headers['Content-Type'] = image.type;
  else if (data) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(url, {
      method, headers, body: image || (data && JSON.stringify(data)), keepalive,
      cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(image ? 120000 : 15000),
    });
  } catch (cause) {
    const failure = new Error(cause.name === 'TimeoutError' ? 'The live room took too long to answer.'
      : 'The live room could not be reached.', { cause });
    failure.action = action;
    failure.network = true;
    throw failure;
  }
  recordBackendRevision('RPG', response);
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    const failure = new Error(result.error || 'The live room could not be reached.');
    failure.action = action;
    failure.status = response.status;
    failure.code = result.code;
    throw failure;
  }
  return action === 'map' && method === 'GET' ? response.blob() : response.json();
}

export function subscribeToMoves(config, onChange) {
  if (typeof WebSocket !== 'function' || !/^tablewild-room-[\da-f]{64}$/.test(config?.topic)
    || typeof config.apiKey !== 'string' || !config.apiKey) return null;
  const url = new URL('/realtime/v1/websocket', endpoint);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = new URLSearchParams({ apikey: config.apiKey, vsn: '1.0.0' });
  const topic = 'realtime:' + config.topic;
  let socket, reconnect, notification;
  let retryDelay = 1000;
  let stopped = false;
  let chatChanged = false;

  function notify(event) {
    chatChanged ||= event === 'chat-changed';
    notification ??= setTimeout(() => {
      notification = null;
      const hasChat = chatChanged;
      chatChanged = false;
      if (!stopped) onChange(hasChat);
    }, 40);
  }

  function retry() {
    if (stopped) return;
    reconnect = setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30000);
  }

  function connect() {
    let connection;
    try { connection = new WebSocket(url); }
    catch { retry(); return; }
    socket = connection;
    let heartbeat;
    let heartbeatPending = null;
    let joined = false;
    let ref = 1;
    const joinTimeout = setTimeout(() => connection.close(), 8000);
    connection.addEventListener('open', () => {
      connection.send(JSON.stringify({ topic, event: 'phx_join', ref: '1', join_ref: '1',
        payload: { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false } } }));
    });
    connection.addEventListener('message', ({ data }) => {
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (!message) return;
      if (message.topic === 'phoenix' && message.event === 'phx_reply' && message.ref === heartbeatPending) heartbeatPending = null;
      if (message.topic !== topic) return;
      if (message.event === 'phx_close' || message.event === 'phx_error') { connection.close(); return; }
      if (message.event === 'phx_reply' && message.ref === '1' && !joined) {
        if (message.payload?.status !== 'ok') { connection.close(); return; }
        clearTimeout(joinTimeout);
        joined = true;
        retryDelay = 1000;
        heartbeat = setInterval(() => {
          if (heartbeatPending) { connection.close(); return; }
          heartbeatPending = String(++ref);
          connection.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', ref: heartbeatPending, payload: {} }));
        }, 20000);
        notify();
      }
      const change = message.payload?.event;
      if (joined && message.event === 'broadcast'
        && ['token-moved', 'combat-changed', 'chat-changed', 'player-color-changed'].includes(change)) notify(change);
    });
    connection.addEventListener('close', () => {
      clearTimeout(joinTimeout);
      clearInterval(heartbeat);
      retry();
    });
  }

  connect();
  return () => {
    stopped = true;
    clearTimeout(notification);
    clearTimeout(reconnect);
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
  };
}

export const liveApi = {
  create: (room, name, state, campaignRef) => request(room, 'create', { method: 'POST', data: { name, state, campaignRef, inviteKey: room.inviteKey } }),
  invite: (room, player, inviteKey) => request(room, 'invite', {
    method: 'POST', data: { playerId: player.id, name: player.name, inviteKey, color: player.color },
  }),
  inviteFriend: (room, friendId, player) => request(room, 'invite-friend', {
    method: 'POST', signedIn: true, data: { friendId, player },
  }),
  friendInvitations: () => request(null, 'friend-invitations', { signedIn: true }),
  state: (room, after = 0, viewer = undefined) => request(room, 'state', { query: viewer === undefined ? { after } : { after, viewer } }),
  claimPlayer: (room, accessToken) => request(room, 'claim-player', { method: 'POST', accessToken }),
  setPlayerColor: (room, color) => request(room, 'player-color', { method: 'POST', data: { color } }),
  chat: (room) => request(room, 'chat'),
  postChat: (room, entry) => request(room, 'chat', { method: 'POST', data: entry }),
  call: (room, session) => request(room, 'call', { query: { session } }),
  updateCall: (room, session, data) => request(room, 'call', {
    method: 'POST', data, query: { session }, keepalive: data.kind === 'leave',
  }),
  uploadMap: async (room, version, image) => {
    const result = await request(room, 'map', { method: 'PUT', image, query: { version } });
    const variant = await lowDataMap(image);
    if (variant) await request(room, 'map', { method: 'PUT', image: variant, query: { version, variant: 'low' } }).catch(() => {});
    return result;
  },
  map: (room, { lowData = false } = {}) => request(room, 'map', { query: lowData ? { variant: 'low' } : {} }),
  createHandoff: (room, context) => request(room, 'handoff', { method: 'POST', data: { context } }),
  consumeHandoff: ({ id, token }) => request({ id, isGuest: true }, 'consume-handoff', { method: 'POST', data: { token } }),
  write: (room, revision, state) => request(room, 'write', { method: 'POST', data: { revision, state } }),
  ping: (room, data) => request(room, 'ping', { method: 'POST', data }),
  shareView: (room, data) => request(room, 'share-view', { method: 'POST', data }),
  move: (room, tokenId, x, y, mapVersion, sceneId) => request(room, 'move', { method: 'POST', data: { tokenId, x, y, mapVersion, sceneId } }),
  undoMove: (room, data) => request(room, 'undo-move', { method: 'POST', data }),
  adjustTokenHealth: async (room, data) => {
    try {
      return await request(room, 'token-health', { method: 'POST', data: { id: crypto.randomUUID(), ...data } });
    } catch (error) {
      if (error.status === 404 && error.message === 'Unknown live room action.') {
        throw new Error('Live token health changes require an updated room service.');
      }
      throw error;
    }
  },
  editCharacter: (room, id, field, value) => request(room, 'edit-character', { method: 'POST', data: { id, field, value } }),
  end: (room) => request(room, 'end', { method: 'DELETE' }),
};

export function toLiveState(table, { width, height }) {
  const { mapName, mapKind, mapVersion, sceneId, grid, tokens } = table;
  return {
    mapName, mapKind, mapVersion, sceneId, width, height, grid, tokens, initialView: table.initialView ?? null,
    movementPaused: table.movementPaused === true,
    discordVoiceUrl: table.discordVoiceUrl ?? null,
    sceneScale: table.sceneScale ?? defaultSceneScale,
    vision: table.vision ?? defaultVision, jukebox: table.jukebox ?? defaultJukebox,
    annotations: table.annotations ?? defaultAnnotations, regions: table.regions ?? defaultRegions,
    handouts: sharedHandouts(table.handouts), targetedHandouts: targetedHandouts(table.handouts), characters: table.characters ?? [],
  };
}

function characterDelta(before = [], after = []) {
  const previous = new Map(before.map((character) => [character.id, character]));
  const updates = new Map();
  for (const character of after) {
    const old = previous.get(character.id);
    previous.delete(character.id);
    if (!old) {
      updates.set(character.id, { added: character });
      continue;
    }
    const keys = new Set([...Object.keys(old.fields), ...Object.keys(character.fields)]);
    const fields = Object.fromEntries([...keys].filter((key) => old.fields[key] !== character.fields[key])
      .map((key) => [key, character.fields[key] ?? '']));
    if (Object.keys(fields).length || old.ownerId !== character.ownerId) {
      updates.set(character.id, { fields, ...(old.ownerId !== character.ownerId && { ownerId: character.ownerId }) });
    }
  }
  if (!previous.size && !updates.size) return null;
  return (current = before) => {
    const characters = current.filter(({ id }) => !previous.has(id)).map((character) => {
      const patch = updates.get(character.id);
      if (!patch?.fields) return character;
      const { fields, ...ownership } = patch;
      return { ...character, ...ownership, fields: { ...character.fields, ...fields } };
    });
    for (const { added } of updates.values()) {
      if (added && !characters.some(({ id }) => id === added.id)) characters.push(added);
    }
    return characters;
  };
}

export function liveDelta(before, after, dimensions) {
  const updateCharacters = characterDelta(before.characters, after.characters);
  const discordVoiceUrl = after.discordVoiceUrl ?? null;
  const discordVoiceChanged = (before.discordVoiceUrl ?? null) !== discordVoiceUrl;
  if ((before.sceneId ?? null) !== (after.sceneId ?? null)) {
    return {
      image: after.mapFile, version: after.mapVersion,
      apply: (current = {}) => ({
        ...toLiveState(after, dimensions),
        discordVoiceUrl: discordVoiceChanged || current.discordVoiceUrl === undefined ? discordVoiceUrl : current.discordVoiceUrl,
        characters: updateCharacters ? updateCharacters(current.characters) : current.characters ?? after.characters ?? [],
      }),
    };
  }
  const previous = new Map((before.tokens ?? []).map((token) => [token.id, token]));
  const next = new Map((after.tokens ?? []).map((token) => [token.id, token]));
  const deleted = [...previous.keys()].filter((id) => !next.has(id));
  const changed = new Map();
  for (const [id, token] of next) {
    const old = previous.get(id);
    if (!old) {
      changed.set(id, { add: token });
      continue;
    }
    const patch = Object.fromEntries(tokenKeys.filter((key) => token[key] !== old[key]).map((key) => [key, token[key] ?? null]));
    if (JSON.stringify(token.aura ?? null) !== JSON.stringify(old.aura ?? null)) patch.aura = token.aura ?? null;
    if (JSON.stringify(token.conditions ?? []) !== JSON.stringify(old.conditions ?? [])) patch.conditions = token.conditions ?? [];
    if (Object.keys(patch).length) changed.set(id, { patch });
  }
  const properties = {};
  if (discordVoiceChanged) properties.discordVoiceUrl = discordVoiceUrl;
  if (Boolean(before.movementPaused) !== Boolean(after.movementPaused)) properties.movementPaused = after.movementPaused === true;
  if (JSON.stringify(before.initialView ?? null) !== JSON.stringify(after.initialView ?? null)) {
    properties.initialView = after.initialView ?? null;
  }
  if (JSON.stringify(before.sceneScale ?? defaultSceneScale) !== JSON.stringify(after.sceneScale ?? defaultSceneScale)) {
    properties.sceneScale = after.sceneScale ?? defaultSceneScale;
  }
  if (JSON.stringify(before.grid) !== JSON.stringify(after.grid)) properties.grid = after.grid;
  if (JSON.stringify(before.vision ?? defaultVision) !== JSON.stringify(after.vision ?? defaultVision)) {
    properties.vision = after.vision ?? defaultVision;
  }
  if (JSON.stringify(before.jukebox ?? defaultJukebox) !== JSON.stringify(after.jukebox ?? defaultJukebox)) {
    properties.jukebox = after.jukebox ?? defaultJukebox;
  }
  for (const [key, defaults] of [['annotations', defaultAnnotations], ['regions', defaultRegions]]) {
    if (JSON.stringify(before[key] ?? defaults) !== JSON.stringify(after[key] ?? defaults)) {
      properties[key] = after[key] ?? defaults;
    }
  }
  if (before.handouts !== after.handouts) {
    for (const [key, select] of [['handouts', sharedHandouts], ['targetedHandouts', targetedHandouts]]) {
      const handouts = select(after.handouts);
      if (JSON.stringify(select(before.handouts)) !== JSON.stringify(handouts)) properties[key] = handouts;
    }
  }
  const newMap = before.mapVersion !== after.mapVersion || before.mapKind !== after.mapKind;
  if (newMap) {
    const { mapName, mapVersion, mapKind, width, height } = toLiveState(after, dimensions);
    Object.assign(properties, { mapName, mapVersion, mapKind, width, height });
  } else if (before.mapName !== after.mapName) properties.mapName = after.mapName;
  if (!changed.size && !deleted.length && !Object.keys(properties).length && !updateCharacters) return null;
  return {
    image: newMap ? after.mapFile : null,
    version: after.mapVersion,
    apply(current) {
      const tokens = current.tokens.filter(({ id }) => !deleted.includes(id)).map((token) => {
        const update = changed.get(token.id)?.patch;
        return update ? { ...token, ...update } : token;
      });
      for (const { add } of changed.values()) {
        if (add && !tokens.some(({ id }) => id === add.id)) tokens.push(add);
      }
      return {
        ...current, ...properties, tokens,
        ...(updateCharacters && { characters: updateCharacters(current.characters) }),
      };
    },
  };
}
