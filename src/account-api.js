import { TERMS_VERSION } from '../supabase/functions/tablewild-accounts/terms-version.js';

const endpoint = 'https://ulmohuyglnwvyrwktqfz.supabase.co/functions/v1/tablewild-accounts';
const sessionKey = 'tablewild-account-session';
let cachedSession;
let refreshInProgress = null;
let accountVersion = 0;
let authAttempt = 0;

function setSession(session) {
  cachedSession = session;
  try {
    if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session));
    else sessionStorage.removeItem(sessionKey);
  } catch { /* Session remains available in memory for this page. */ }
}

function readSession() {
  if (cachedSession !== undefined) return cachedSession;
  cachedSession = null;
  try {
    const value = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null');
    if (typeof value?.accessToken === 'string' && typeof value?.refreshToken === 'string'
      && Number.isFinite(value.expiresAt)) cachedSession = value;
  } catch { /* Fall back to the current page's in-memory session. */ }
  return cachedSession;
}

function replaceSession(session) {
  accountVersion++;
  setSession(session);
}

function isCurrentSession({ session, version }) {
  return version === accountVersion && session === readSession();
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
    const { session } = await request('refresh', { refreshToken: current.session.refreshToken });
    if (!isCurrentSession(current)) return null;
    if (session) setSession(session);
    else replaceSession(null);
    return session ?? null;
  } catch (error) {
    if (!isCurrentSession(current)) return null;
    if (!rejectedCredentials(error)) throw error;
    replaceSession(null);
    return null;
  }
}

async function activeSession() {
  const session = readSession();
  if (!session) return null;
  const version = accountVersion;
  const current = { session, version };
  if (session.expiresAt * 1000 > Date.now() + 60000) return current;
  if (refreshInProgress?.session !== session || refreshInProgress.version !== version) {
    const refresh = { ...current };
    refresh.promise = refreshSession(current).finally(() => {
      if (refreshInProgress === refresh) refreshInProgress = null;
    });
    refreshInProgress = refresh;
  }
  const refreshed = await refreshInProgress.promise;
  return refreshed && version === accountVersion ? { session: refreshed, version } : null;
}

async function authenticate(action, credentials) {
  const attempt = ++authAttempt;
  const { session } = await request(action, credentials);
  if (attempt !== authAttempt) return null;
  replaceSession(session ?? null);
  return session ? { email: session.email } : null;
}

async function authorized(action, body) {
  const context = await activeSession();
  if (!context || context.version !== accountVersion) throw new Error('Sign in to your Tablewild account.');
  try {
    const result = await request(action, body, context.session);
    if (context.version !== accountVersion) throw new Error('The account changed. Try again.');
    return result;
  } catch (error) {
    if (error.status === 401 && isCurrentSession(context)) replaceSession(null);
    throw error;
  }
}

export const accountApi = {
  async accessToken() {
    const context = await activeSession();
    return context?.version === accountVersion ? context.session.accessToken : null;
  },
  async session() {
    const context = await activeSession();
    if (!context || context.version !== accountVersion) return null;
    try {
      const result = await request('session', null, context.session);
      return context.version === accountVersion ? result : null;
    } catch (error) {
      if (context.version !== accountVersion) return null;
      if (!rejectedCredentials(error)) throw error;
      if (isCurrentSession(context)) replaceSession(null);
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
    authAttempt++;
    replaceSession(null);
    if (session) await request('sign-out', {}, session).catch(() => {});
  },
  friends: () => authorized('friends'),
  setHandle: (handle) => authorized('set-handle', { handle }),
  requestFriend: (handle) => authorized('request-friend', { handle }),
  respondFriend: (id, action) => authorized('respond-friend', { id, action }),
};
