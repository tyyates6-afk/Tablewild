import { TERMS_VERSION } from './terms-version.js';

const project = Deno.env.get('SUPABASE_URL') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const handlePattern = /^[a-z0-9_]{3,24}$/;
const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const pkcePattern = /^[A-Za-z0-9_-]{43}$/;
const bodyLimit = 16 * 1024;
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Max-Age': '600',
  'Cache-Control': 'no-store, max-age=0',
  Pragma: 'no-cache',
};

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function json(value, status = 200) { return Response.json(value, { status, headers }); }
function requireConfig() {
  if (!project || !anonKey || !serviceKey) throw new ApiError(503, 'Accounts are not configured.');
}
async function body(request) {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > bodyLimit) throw new ApiError(413, 'Request body is too large.');
  if (!request.body) throw new ApiError(400, 'Send a JSON object.');
  const reader = request.body.getReader(), chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > bodyLimit) throw new ApiError(413, 'Request body is too large.');
      chunks.push(value);
    }
  } finally { void reader.cancel().catch(() => {}); }
  if (!total) throw new ApiError(400, 'Send a JSON object.');
  let parsed;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { parsed = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new ApiError(400, 'Send valid JSON.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ApiError(400, 'Send a JSON object.');
  return parsed;
}
function bearer(request) {
  const match = /^Bearer\s+([^\s]+)$/i.exec(request.headers.get('authorization') ?? '');
  if (!match) throw new ApiError(401, 'Sign in to continue.');
  return match[1];
}
async function authFetch(path, init = {}, token) {
  const response = await fetch(`${project}/auth/v1/${path}`, {
    ...init,
    headers: { apikey: anonKey, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const upstreamMessage = data.msg || data.message || data.error_description;
    if (response.status === 429) {
      const emailLimit = (data.error_code ?? data.code) === 'over_email_send_rate_limit'
        || /email rate limit exceeded/i.test(String(upstreamMessage));
      throw new ApiError(429, emailLimit
        ? 'Tablewild reached its confirmation email limit. Try creating your account again after the email limit resets.'
        : 'Too many account attempts. Try again shortly.');
    }
    if (response.status >= 500) throw new ApiError(502, 'Account service is temporarily unavailable.');
    throw new ApiError(response.status, String(upstreamMessage || 'The account request could not be completed.').slice(0, 220));
  }
  return data;
}
async function currentUser(request) {
  const token = bearer(request);
  const user = await authFetch('user', { method: 'GET' }, token);
  if (typeof user.id !== 'string' || !uuidPattern.test(user.id) || user.is_anonymous === true) throw new ApiError(401, 'Sign in to continue.');
  return { id: user.id, email: typeof user.email === 'string' ? user.email : '', token, discordLinked: hasDiscord(user) };
}
function hasDiscord(user) {
  return Array.isArray(user?.identities) && user.identities.some(identity => identity.provider === 'discord');
}
function normalizedSession(data) {
  const session = data?.access_token && data?.refresh_token ? {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Number.isFinite(data.expires_at) ? data.expires_at : Math.floor(Date.now() / 1000) + (Number(data.expires_in) || 3600),
    email: String(data.user?.email ?? ''),
  } : null;
  return { session };
}

async function startDiscord(request) {
  const input = await body(request);
  const linking = request.headers.has('authorization');
  if (!linking && input.termsVersion !== TERMS_VERSION) {
    throw new ApiError(428, 'Review and accept the current Tablewild Terms of Service before continuing.');
  }
  if (typeof input.challenge !== 'string' || !pkcePattern.test(input.challenge)) {
    throw new ApiError(400, 'Start Discord sign-in again.');
  }
  const redirect = typeof input.redirectTo === 'string' ? URL.parse(input.redirectTo) : null;
  if (!redirect || redirect.username || redirect.password || redirect.search || redirect.hash
    || (redirect.protocol !== 'https:' && !(redirect.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(redirect.hostname)))) {
    throw new ApiError(400, 'The Discord return address is invalid.');
  }
  const params = new URLSearchParams({
    provider: 'discord', redirect_to: redirect.href, code_challenge: input.challenge, code_challenge_method: 's256',
  });
  if (!linking) return { url: `${project}/auth/v1/authorize?${params}` };

  const user = await currentUser(request);
  if (user.discordLinked) throw new ApiError(409, 'Discord is already connected to this account.');
  params.set('skip_http_redirect', 'true');
  const { url } = await authFetch(`user/identities/authorize?${params}`, { redirect: 'error' }, user.token);
  return { url, userId: user.id };
}

async function exchangeDiscord(request) {
  const input = await body(request);
  if (typeof input.code !== 'string' || !uuidPattern.test(input.code)
    || typeof input.verifier !== 'string' || !pkcePattern.test(input.verifier)) {
    throw new ApiError(400, 'Start Discord sign-in again.');
  }
  const linking = request.headers.has('authorization');
  if (linking) {
    const user = await currentUser(request);
    if (user.id !== input.userId) throw new ApiError(409, 'The account changed. Connect Discord again.');
  } else if (input.termsVersion !== TERMS_VERSION) {
    throw new ApiError(428, 'Review and accept the current Tablewild Terms of Service before continuing.');
  }
  const data = await authFetch('token?grant_type=pkce', {
    method: 'POST', body: JSON.stringify({ auth_code: input.code, code_verifier: input.verifier }),
  });
  const { session } = normalizedSession(data);
  if (!session || !hasDiscord(data.user) || (linking && data.user.id !== input.userId)) {
    throw new ApiError(400, 'Discord did not return the expected account. Start again.');
  }
  if (!linking && !data.user.user_metadata?.tablewild_terms?.accepted_at) {
    await authFetch('user', {
      method: 'PUT', body: JSON.stringify({ data: { tablewild_terms: { version: TERMS_VERSION, accepted_at: new Date().toISOString() } } }),
    }, session.accessToken);
  }
  return { session };
}
async function rest(path, init = {}) {
  const response = await fetch(`${project}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    console.error('Tablewild accounts storage operation failed', response.status);
    if (response.status === 409) throw new ApiError(409, 'A friend request already exists or the handle is taken.');
    throw new ApiError(502, 'The friends service could not reach storage.');
  }
  return response.status === 204 ? null : response.json().catch(() => null);
}
async function getProfile(userId) {
  const rows = await rest(`tablewild_profiles?user_id=eq.${encodeURIComponent(userId)}&select=user_id,handle&limit=1`);
  return rows?.[0] ?? null;
}
async function listFriends(user) {
  const profile = await getProfile(user.id);
  const rows = await rest(`tablewild_friendships?or=(user_low.eq.${encodeURIComponent(user.id)},user_high.eq.${encodeURIComponent(user.id)})&select=id,user_low,user_high,requested_by,accepted,created_at&order=created_at.desc&limit=100`);
  const ids = [...new Set((rows ?? []).map((r) => r.user_low === user.id ? r.user_high : r.user_low))];
  const profiles = ids.length ? await rest(`tablewild_profiles?user_id=in.(${ids.map(encodeURIComponent).join(',')})&select=user_id,handle`) : [];
  const handles = new Map((profiles ?? []).map((p) => [p.user_id, p.handle]));
  return {
    profile: profile ? { handle: profile.handle } : null,
    friends: (rows ?? []).map((r) => {
      const other = r.user_low === user.id ? r.user_high : r.user_low;
      return {
        id: r.id, handle: handles.get(other) ?? '', status: r.accepted ? 'accepted' : 'pending',
        direction: r.requested_by === user.id ? 'outgoing' : 'incoming',
      };
    }),
  };
}
async function setHandle(user, input) {
  const handle = typeof input.handle === 'string' ? input.handle.trim().toLowerCase() : '';
  if (!handlePattern.test(handle)) throw new ApiError(400, 'Handle must be 3 to 24 lowercase letters, numbers, or underscores.');
  const rows = await rest('tablewild_profiles?on_conflict=user_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({ user_id: user.id, handle }),
  });
  if (!rows?.[0]) throw new ApiError(409, 'That handle is already in use.');
  return { profile: { handle: rows[0].handle } };
}
async function requestFriend(user, input) {
  const handle = typeof input.handle === 'string' ? input.handle.trim().toLowerCase() : '';
  if (!handlePattern.test(handle)) throw new ApiError(400, 'Enter a valid handle.');
  if (!await getProfile(user.id)) throw new ApiError(409, 'Choose your handle before adding friends.');
  const matches = await rest(`tablewild_profiles?handle=eq.${encodeURIComponent(handle)}&select=user_id&limit=1`);
  const recipient = matches?.[0]?.user_id;
  if (!recipient) throw new ApiError(404, 'No account uses that handle.');
  if (recipient === user.id) throw new ApiError(400, 'You cannot add your own account.');
  const [low, high] = [user.id, recipient].sort();
  const prior = await rest(`tablewild_friendships?user_low=eq.${encodeURIComponent(low)}&user_high=eq.${encodeURIComponent(high)}&select=id,accepted,requested_by&limit=1`);
  if (prior?.[0]) return { id: prior[0].id, status: prior[0].accepted ? 'accepted' : 'pending', existing: true, direction: prior[0].requested_by === user.id ? 'outgoing' : 'incoming' };
  try {
    const rows = await rest('tablewild_friendships?on_conflict=user_low,user_high', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ user_low: low, user_high: high, requested_by: user.id, accepted: false }),
    });
    if (rows?.[0]) return { id: rows[0].id, status: 'pending' };
  } catch (error) {
    if (error.status !== 409) throw error;
  }
  const raced = await rest(`tablewild_friendships?user_low=eq.${encodeURIComponent(low)}&user_high=eq.${encodeURIComponent(high)}&select=id,accepted,requested_by&limit=1`);
  if (raced?.[0]) return { id: raced[0].id, status: raced[0].accepted ? 'accepted' : 'pending', existing: true, direction: raced[0].requested_by === user.id ? 'outgoing' : 'incoming' };
  throw new ApiError(409, 'The request could not be saved. Try again.');
}
async function respondFriend(user, input) {
  if (typeof input.id !== 'string' || !uuidPattern.test(input.id) || !['accept', 'remove'].includes(input.action)) throw new ApiError(400, 'Friend response is invalid.');
  const rows = await rest(`tablewild_friendships?id=eq.${encodeURIComponent(input.id)}&select=id,user_low,user_high,requested_by,accepted&limit=1`);
  const relation = rows?.[0];
  if (!relation || (relation.user_low !== user.id && relation.user_high !== user.id)) throw new ApiError(404, 'Friend request not found.');
  if (input.action === 'accept') {
    if (relation.accepted) return { ok: true, status: 'accepted' };
    if (relation.requested_by === user.id) throw new ApiError(403, 'Only the recipient can accept this request.');
    const participants = `&or=(user_low.eq.${encodeURIComponent(user.id)},user_high.eq.${encodeURIComponent(user.id)})`;
    const updated = await rest(`tablewild_friendships?id=eq.${encodeURIComponent(input.id)}&requested_by=neq.${encodeURIComponent(user.id)}&accepted=eq.false${participants}&select=id,accepted`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ accepted: true }),
    });
    if (!updated?.length) throw new ApiError(404, 'Friend request is no longer available.');
    return { ok: true, status: 'accepted' };
  }
  const participants = `&or=(user_low.eq.${encodeURIComponent(user.id)},user_high.eq.${encodeURIComponent(user.id)})`;
  await rest(`tablewild_friendships?id=eq.${encodeURIComponent(input.id)}${participants}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  return { ok: true, status: 'removed' };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  try {
    requireConfig();
    const action = new URL(request.url).searchParams.get('action') ?? '';
    if (action === 'discord-start' && request.method === 'POST') return json(await startDiscord(request));
    if (action === 'discord-exchange' && request.method === 'POST') return json(await exchangeDiscord(request));
    if (action === 'sign-up' && request.method === 'POST') {
      const input = await body(request);
      if (input.termsVersion !== TERMS_VERSION) {
        throw new ApiError(428, 'Review and accept the current Tablewild Terms of Service before creating an account.');
      }
      if (typeof input.email !== 'string' || input.email.length > 254 || typeof input.password !== 'string' || input.password.length < 8 || input.password.length > 128) throw new ApiError(400, 'Enter a valid email and a password of at least 8 characters.');
      const signup = {
        email: input.email.trim(),
        password: input.password,
        data: { tablewild_terms: { version: TERMS_VERSION, accepted_at: new Date().toISOString() } },
      };
      return json(normalizedSession(await authFetch('signup', { method: 'POST', body: JSON.stringify(signup) })));
    }
    if (action === 'sign-in' && request.method === 'POST') {
      const input = await body(request);
      if (typeof input.email !== 'string' || input.email.length > 254 || typeof input.password !== 'string' || input.password.length < 1 || input.password.length > 128) throw new ApiError(400, 'Enter your email and password.');
      return json(normalizedSession(await authFetch('token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: input.email.trim(), password: input.password }) })));
    }
    if (action === 'refresh' && request.method === 'POST') {
      const input = await body(request);
      if (typeof input.refreshToken !== 'string' || input.refreshToken.length > 4096) throw new ApiError(400, 'Refresh token is invalid.');
      return json(normalizedSession(await authFetch('token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: input.refreshToken }) })));
    }
    if (action === 'sign-out' && request.method === 'POST') {
      const user = await currentUser(request);
      await authFetch('logout?scope=local', { method: 'POST' }, user.token);
      return json({ ok: true });
    }
    if (action === 'session' && request.method === 'GET') {
      const user = await currentUser(request);
      return json({ email: user.email, discordLinked: user.discordLinked });
    }
    if (action === 'friends' && request.method === 'GET') return json(await listFriends(await currentUser(request)));
    const user = await currentUser(request);
    if (action === 'set-handle' && request.method === 'POST') return json(await setHandle(user, await body(request)));
    if (action === 'request-friend' && request.method === 'POST') return json(await requestFriend(user, await body(request)), 201);
    if (action === 'respond-friend' && request.method === 'POST') return json(await respondFriend(user, await body(request)));
    throw new ApiError(404, 'Account action not found.');
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    if (status === 500) console.error('Tablewild accounts request failed.');
    return json({ error: status === 500 ? 'The account service encountered an error.' : String(error.message).slice(0, 240) }, status);
  }
});
