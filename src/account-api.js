import { TERMS_VERSION } from '../supabase/functions/tablewild-accounts/terms-version.js';

const endpoint = 'https://ulmohuyglnwvyrwktqfz.supabase.co/functions/v1/tablewild-accounts';
const sessionKey = 'tablewild-account-session';
let cachedSession = null;
let refreshInProgress = null;

function setSession(session) {
  cachedSession = session;
  try {
    if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session));
    else sessionStorage.removeItem(sessionKey);
  } catch { /* Session remains available in memory for this page. */ }
}

function readSession() {
  try {
    const value = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null');
    if (typeof value?.accessToken === 'string' && typeof value?.refreshToken === 'string'
      && Number.isFinite(value.expiresAt)) return value;
  } catch { /* Fall back to the current page's in-memory session. */ }
  return cachedSession;
}

async function request(action, data, session) {
  const url = new URL(endpoint);
  url.searchParams.set('action', action);
  const headers = {};
  if (data) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = 'Bearer ' + session.accessToken;
  const response = await fetch(url, {
    method: data ? 'POST' : 'GET', headers, body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer', cache: 'no-store',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 404 && result.code === 'NOT_FOUND'
      ? 'Accounts require the updated Tablewild account service.'
      : result.error || result.message || 'Could not reach the account service.';
    throw Object.assign(new Error(message), { status: response.status });
  }
  return result;
}

function rejectedCredentials(error) {
  return [400, 401, 403].includes(error.status);
}

async function refreshSession(current) {
  try {
    const { session } = await request('refresh', { refreshToken: current.refreshToken });
    setSession(session ?? null);
    return session;
  } catch (error) {
    if (!rejectedCredentials(error)) throw error;
    setSession(null);
    return null;
  }
}

async function activeSession() {
  const current = readSession();
  if (!current || current.expiresAt * 1000 > Date.now() + 60000) return current;
  refreshInProgress ??= refreshSession(current).finally(() => { refreshInProgress = null; });
  return refreshInProgress;
}

async function authenticate(action, credentials) {
  const { session } = await request(action, credentials);
  setSession(session ?? null);
  return session ? { email: session.email } : null;
}

async function authorized(action, body) {
  const session = await activeSession();
  if (!session) throw new Error('Sign in to your Tablewild account.');
  try {
    return await request(action, body, session);
  } catch (error) {
    if (error.status === 401) setSession(null);
    throw error;
  }
}

export const accountApi = {
  accessToken: async () => (await activeSession())?.accessToken ?? null,
  async session() {
    const session = await activeSession();
    if (!session) return null;
    try {
      return await request('session', null, session);
    } catch (error) {
      if (!rejectedCredentials(error)) throw error;
      setSession(null);
      return null;
    }
  },
  signIn: (email, password) => authenticate('sign-in', { email, password }),
  async signUp(email, password, acceptedTerms) {
    if (acceptedTerms !== true) throw new Error('Accept the Terms of Service to create an account.');
    return authenticate('sign-up', { email, password, termsVersion: TERMS_VERSION });
  },
  async signOut() {
    const session = readSession();
    setSession(null);
    if (session) await request('sign-out', {}, session).catch(() => {});
  },
  friends: () => authorized('friends'),
  setHandle: (handle) => authorized('set-handle', { handle }),
  requestFriend: (handle) => authorized('request-friend', { handle }),
  respondFriend: (id, action) => authorized('respond-friend', { id, action }),
};
