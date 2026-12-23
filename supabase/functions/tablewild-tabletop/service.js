import { createRoom, updateRoom, viewRoom } from './room.js';
import { requireMove } from './validation.js';
import { normalizeWildling } from './wildling-data.js';
import { callSessionId, callView, changeCall } from '../tablewild-live/call-data.js';
import { games } from './catalog.js';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-tablewild-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '600',
  'Cache-Control': 'no-store',
};
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const json = (body, status = 200) => Response.json(body, { headers, status });
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), n => alphabet[n % 32]).join('');

async function identify(request, account) {
  const token = request.headers.get('authorization');
  if (token) {
    const user = /^Bearer \S+$/i.test(token) && await account(token);
    if (!user?.id) fail(401, 'Sign in again from the main menu.');
    return {
      identity: 'account:' + user.id, token, userId: user.id,
      appearance: user.appearance ? normalizeWildling(user.appearance) : undefined,
    };
  }
  const key = request.headers.get('x-tablewild-key');
  if (!/^[a-f0-9]{64}$/.test(key ?? '')) fail(401, 'A private seat key is required.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return { identity: 'guest:' + btoa(String.fromCharCode(...new Uint8Array(digest))) };
}

async function input(request) {
  const reader = request.body?.getReader();
  if (!reader) fail(400, 'Missing action.');
  const bytes = new Uint8Array(48000);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) fail(413, 'Action too large.');
      bytes.set(value, length);
      length += value.length;
    }
  } finally { await reader.cancel().catch(() => {}); }
  let action;
  try { action = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length))); }
  catch { fail(400, 'Invalid action.'); }
  if (length > 4096 && !(action?.type === 'call-update' && action.kind === 'description')) fail(413, 'Action too large.');
  return action;
}

export function handler(store, account, saveAppearance) {
  return async request => {
    if (request.method === 'OPTIONS') return new Response(null, { headers });
    try {
      if (request.method !== 'POST') fail(405, 'Use POST.');
      const action = await input(request);
      requireMove(typeof action?.type === 'string', 'Missing action.');
      const { identity, token, userId, appearance } = await identify(request, account);
      if (action.type === 'friend-invitations') {
        if (!userId) fail(401, 'Sign in to view friend invitations.');
        const rows = await store.invitations(userId);
        return json({ invitations: rows.flatMap(({ code, game, invites }) => {
          const invite = invites?.find(item => item.recipient === userId);
          return invite ? [{ id: code, name: games.find(item => item.id === game)?.title ?? 'Tabletop room', inviter: invite.inviter }] : [];
        }) });
      }
      if (action.type === 'wildling-profile') return json({ signedIn: !!token, appearance });
      if (action.type === 'save-wildling') {
        if (!token) fail(401, 'Sign in to save your Wildling to your account.');
        requireMove(action.appearance && typeof action.appearance === 'object'
          && !Array.isArray(action.appearance), 'Choose an appearance.');
        const saved = normalizeWildling(action.appearance);
        await saveAppearance(token, saved);
        return json({ appearance: saved });
      }
      // Signed-in seats always reflect their verified account, never a client override.
      if (token) action.appearance = appearance ?? null;
      if (action.type === 'create') {
        const now = Date.now();
        const room = createRoom(identity, action, now);
        const code = newCode();
        await store.create(code, room);
        return json({ code, ...viewRoom(room, identity, now) });
      }
      const { code } = action;
      requireMove(typeof code === 'string' && /^[A-Z2-9]{10}$/.test(code), 'Enter the 10-character room code.');
      let friend;
      // Retry on simultaneous submissions, always rechecking the turn and seat.
      for (let attempt = 0; attempt < 8; attempt++) {
        const row = await store.read(code);
        if (!row) fail(404, 'Room closed or code incorrect.');
        const now = Date.now();
        if (action.type === 'invite-friend') {
          if (!userId) fail(401, 'Sign in to invite a friend.');
          if (row.state.players[0]?.identity !== identity) fail(403, 'Only the host can send friend invitations.');
          requireMove(typeof action.friendId === 'string' && uuid.test(action.friendId), 'Choose a friend.');
          friend ??= await store.friend(userId, action.friendId);
          if (!friend) fail(404, 'This friend connection is unavailable.');
          const invites = (row.state.friendInvites ?? []).filter(item => item.recipient !== friend.recipient);
          row.state.friendInvites = [...invites.slice(-99), friend];
          if (!await store.commit(code, row.revision, row.state)) continue;
          return json({ invited: true });
        }
        if (action.type === 'call-read' || action.type === 'call-update') {
          const seat = row.state.players.find(player => player.identity === identity);
          if (!seat) fail(403, 'Your seat is no longer active.');
          if (!callSessionId(action.session)) fail(400, 'Invalid call session.');
          if (action.type === 'call-read') {
            const view = callView(row.state.tableCall, seat, action.session, now);
            if (!view) fail(410, 'Your table call session ended. Join again to reconnect.');
            return json(view);
          }
          const result = changeCall(row.state.tableCall, seat, action, now);
          if (result.error) fail(result.status, result.error);
          if (result.call) {
            row.state.tableCall = result.call;
            if (!await store.commit(code, row.revision, row.state)) continue;
          }
          return json(action.kind === 'leave' ? { left: true } : callView(result.call, seat, action.session, now));
        }
        const changed = updateRoom(row.state, identity, action, now);
        if (changed && !await store.commit(code, row.revision, row.state)) continue;
        return json(action.type === 'leave' ? { left: true } : { code, serverTime: Date.now(), ...viewRoom(row.state, identity, now) });
      }
      fail(409, 'Table busy. Try again.');
    } catch (error) {
      return error.status ? json({ error: error.message }, error.status)
        : json({ error: 'Table service unavailable. Try again shortly.' }, 503);
    }
  };
}
