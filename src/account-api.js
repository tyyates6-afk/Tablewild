import { TERMS_VERSION } from '../supabase/functions/tablewild-accounts/terms-version.js';

const project = 'https://ulmohuyglnwvyrwktqfz.supabase.co';
const endpoint = `${project}/functions/v1/tablewild-accounts`;
const sessionKey = 'tablewild-account-session';
const discordAttemptKey = 'tablewild-discord-attempt';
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
  clearDiscordAttempt();
  const { session } = await request(action, credentials);
  if (attempt !== authAttempt) return null;
  replaceSession(session ?? null);
  return session ? { email: session.email } : null;
}

function clearDiscordAttempt() {
  try { sessionStorage.removeItem(discordAttemptKey); } catch {}
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function startDiscord(link) {
  const attempt = ++authAttempt;
  const context = link ? await activeSession() : null;
  if (link && !context) throw new Error('Sign in to your Tablewild account before connecting Discord.');
  if (!globalThis.crypto?.subtle) throw new Error('Discord sign-in requires a secure connection.');
  const returnTo = new URL(location.href);
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const termsVersion = link ? null : TERMS_VERSION;
  const { url, userId } = await request('discord-start', {
    challenge: base64url(new Uint8Array(digest)),
    redirectTo: new URL('./', returnTo).href,
    termsVersion,
  }, context?.session);
  if (attempt !== authAttempt) throw new Error('The account changed. Try again.');
  const authorize = new URL(url);
  if (authorize.origin !== (link ? 'https://discord.com' : project) || (link && !userId)) {
    throw new Error('Could not open Discord. Try again.');
  }
  try {
    sessionStorage.setItem(discordAttemptKey, JSON.stringify({ verifier, returnTo: returnTo.href, termsVersion, userId }));
  } catch {
    throw new Error('Allow browser session storage to sign in with Discord.');
  }
  location.assign(authorize.href);
}

async function completeDiscord() {
  const callback = new URL(location.href);
  const code = callback.searchParams.get('code');
  const fragment = new URLSearchParams(callback.hash.slice(1));
  const failed = callback.searchParams.has('error') || fragment.has('error');
  let pending;
  try { pending = JSON.parse(sessionStorage.getItem(discordAttemptKey) ?? 'null'); } catch {}
  if (!code && !(pending && (failed || fragment.has('access_token')))) return null;

  clearDiscordAttempt();
  for (const key of ['code', 'error', 'error_code', 'error_description']) callback.searchParams.delete(key);
  if (fragment.has('error') || fragment.has('access_token')) callback.hash = '';
  try {
    const original = new URL(pending?.returnTo);
    if (original.origin === callback.origin && new URL('./', original).href === new URL('./', callback).href) {
      callback.href = original.href;
    }
  } catch {}
  history.replaceState(history.state, '', callback.href);

  if (failed) return { error: 'Discord authorization could not be completed. Try again.' };
  if (!code || !pending?.verifier) return { error: 'Start Discord sign-in again in this tab.' };
  const attempt = ++authAttempt;
  try {
    const context = pending.userId ? await activeSession() : null;
    if (pending.userId && !context) throw new Error('Sign in to your Tablewild account and connect Discord again.');
    if (attempt !== authAttempt) return null;
    const { session } = await request('discord-exchange', {
      code, verifier: pending.verifier, termsVersion: pending.termsVersion, userId: pending.userId,
    }, context?.session);
    if (attempt !== authAttempt) return null;
    if (!session) throw new Error('Could not complete Discord sign-in. Try again.');
    replaceSession(session);
    return { success: pending.userId ? 'Discord connected.' : 'Signed in with Discord.' };
  } catch (error) {
    return attempt === authAttempt ? { error: error.message } : null;
  }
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
  signInWithDiscord: () => startDiscord(false),
  connectDiscord: () => startDiscord(true),
  completeDiscord,
  async signUp(email, password, acceptedTerms) {
    if (acceptedTerms !== true) throw new Error('Accept the Terms of Service to create an account.');
    return authenticate('sign-up', { email, password, termsVersion: TERMS_VERSION });
  },
  async signOut() {
    const session = readSession();
    authAttempt++;
    clearDiscordAttempt();
    replaceSession(null);
    if (session) await request('sign-out', {}, session).catch(() => {});
  },
  friends: () => authorized('friends'),
  setHandle: (handle) => authorized('set-handle', { handle }),
  requestFriend: (handle) => authorized('request-friend', { handle }),
  respondFriend: (id, action) => authorized('respond-friend', { id, action }),
};
