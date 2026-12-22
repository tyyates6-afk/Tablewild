import { createRoom, updateRoom, viewRoom } from './room.js';
import { requireMove } from './validation.js';
import { normalizeWildling } from './wildling-data.js';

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
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), n => alphabet[n % 32]).join('');

async function identify(request, account) {
  const token = request.headers.get('authorization');
  if (token) {
    const user = /^Bearer \S+$/i.test(token) && await account(token);
    if (!user?.id) fail(401, 'Sign in again from the main menu.');
    return {
      identity: 'account:' + user.id, token,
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
  const bytes = new Uint8Array(4096);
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
  try { return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length))); }
  catch { fail(400, 'Invalid action.'); }
}

export function handler(store, account, saveAppearance) {
  return async request => {
    if (request.method === 'OPTIONS') return new Response(null, { headers });
    try {
      if (request.method !== 'POST') fail(405, 'Use POST.');
      const action = await input(request);
      requireMove(typeof action?.type === 'string', 'Missing action.');
      const { identity, token, appearance } = await identify(request, account);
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
      // Retry on simultaneous submissions, always rechecking the turn and seat.
      for (let attempt = 0; attempt < 8; attempt++) {
        const row = await store.read(code);
        if (!row) fail(404, 'Room closed or code incorrect.');
        const now = Date.now();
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
