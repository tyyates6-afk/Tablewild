import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { test } from 'node:test';
import { TERMS_VERSION } from '../supabase/functions/tablewild-accounts/terms-version.js';

const storageKey = 'tablewild-account-session';
let moduleId = 0;

function sessionFor(name, secondsRemaining = 3600) {
  return {
    email: `${name}@example.test`,
    accessToken: `fixture-access-${name}`,
    refreshToken: `fixture-refresh-${name}`,
    expiresAt: Math.floor(Date.now() / 1000) + secondsRemaining,
  };
}

async function accountFixture(context, initialSession = null) {
  const storage = new Map();
  if (initialSession) storage.set(storageKey, JSON.stringify(initialSession));
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const requests = [];
  const counts = new Map();
  const events = new EventEmitter();

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: (url, options) => {
      const action = new URL(url).searchParams.get('action');
      counts.set(action, (counts.get(action) ?? 0) + 1);
      return new Promise((resolve) => {
        requests.push({
          action,
          authorization: options.headers.Authorization,
          body: options.body ? JSON.parse(options.body) : undefined,
          reply: (value, status = 200) => resolve(Response.json(value, { status })),
        });
        events.emit('request');
      });
    },
  });
  context.after(() => {
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage);
    else delete globalThis.sessionStorage;
    Object.defineProperty(globalThis, 'fetch', originalFetch);
  });

  const { accountApi } = await import(`../src/account-api.js?fixture=${++moduleId}`);
  return {
    accountApi,
    savedSession: () => JSON.parse(storage.get(storageKey) ?? 'null'),
    requestCount: (action) => counts.get(action) ?? 0,
    async nextRequest(action) {
      if (!requests.length) await once(events, 'request', { signal: AbortSignal.timeout(2000) });
      const request = requests.shift();
      assert.equal(request.action, action);
      return request;
    },
  };
}

test('a refresh response after sign-out cannot restore the signed-out account', async (context) => {
  const oldSession = sessionFor('old', -1);
  const { accountApi, nextRequest, savedSession } = await accountFixture(context, oldSession);
  const access = accountApi.accessToken();
  const refresh = await nextRequest('refresh');
  assert.deepEqual(refresh.body, { refreshToken: oldSession.refreshToken });

  const signOut = accountApi.signOut();
  const logout = await nextRequest('sign-out');
  assert.equal(logout.authorization, `Bearer ${oldSession.accessToken}`);
  logout.reply({});
  await signOut;
  refresh.reply({ session: sessionFor('rotated') });

  assert.equal(await access, null);
  assert.equal(await accountApi.accessToken(), null);
  assert.equal(savedSession(), null);
});

test('an old refresh rejection cannot clear a newly signed-in account', async (context) => {
  const { accountApi, nextRequest, savedSession } = await accountFixture(context, sessionFor('old', -1));
  const access = accountApi.accessToken();
  const refresh = await nextRequest('refresh');
  const newSession = sessionFor('new');
  const signIn = accountApi.signIn(newSession.email, 'fixture-password');
  (await nextRequest('sign-in')).reply({ session: newSession });
  assert.deepEqual(await signIn, { email: newSession.email });

  refresh.reply({ error: 'Expired refresh' }, 401);

  assert.equal(await access, null);
  assert.equal(await accountApi.accessToken(), newSession.accessToken);
  assert.deepEqual(savedSession(), newSession);
});

test('an old authorized request returning 401 cannot clear newer credentials', async (context) => {
  const oldSession = sessionFor('old');
  const { accountApi, nextRequest, savedSession } = await accountFixture(context, oldSession);
  const awaitingRejection = assert.rejects(accountApi.friends(), { status: 401 });
  const request = await nextRequest('friends');
  assert.equal(request.authorization, `Bearer ${oldSession.accessToken}`);
  const newSession = sessionFor('new');
  const signIn = accountApi.signIn(newSession.email, 'fixture-password');
  (await nextRequest('sign-in')).reply({ session: newSession });
  await signIn;
  request.reply({ error: 'Expired session' }, 401);

  await awaitingRejection;
  assert.equal(await accountApi.accessToken(), newSession.accessToken);
  assert.deepEqual(savedSession(), newSession);
});

test('simultaneous token checks share one refresh and receive the rotated token', async (context) => {
  const { accountApi, nextRequest, requestCount, savedSession } = await accountFixture(context, sessionFor('old', -1));
  const accesses = [accountApi.accessToken(), accountApi.accessToken(), accountApi.accessToken()];
  const refresh = await nextRequest('refresh');
  assert.equal(requestCount('refresh'), 1);
  const rotated = sessionFor('rotated');
  refresh.reply({ session: rotated });

  assert.deepEqual(await Promise.all(accesses), Array(3).fill(rotated.accessToken));
  assert.equal(requestCount('refresh'), 1);
  assert.deepEqual(savedSession(), rotated);
});

test('settling an old refresh keeps the new account refresh available to callers', async (context) => {
  const { accountApi, nextRequest, requestCount } = await accountFixture(context, sessionFor('old', -1));
  const staleAccess = accountApi.accessToken();
  const staleRefresh = await nextRequest('refresh');
  const newSession = sessionFor('new', -1);
  const signIn = accountApi.signIn(newSession.email, 'fixture-password');
  (await nextRequest('sign-in')).reply({ session: newSession });
  await signIn;

  const currentAccess = accountApi.accessToken();
  const currentRefresh = await nextRequest('refresh');
  assert.deepEqual(currentRefresh.body, { refreshToken: newSession.refreshToken });
  staleRefresh.reply({ session: sessionFor('old-rotated') });
  assert.equal(await staleAccess, null);

  const secondAccess = accountApi.accessToken();
  assert.equal(requestCount('refresh'), 2);
  const rotated = sessionFor('new-rotated');
  currentRefresh.reply({ session: rotated });
  assert.deepEqual(await Promise.all([currentAccess, secondAccess]), Array(2).fill(rotated.accessToken));
});

test('explicit sign-out supersedes a pending sign-in', async (context) => {
  const { accountApi, nextRequest, savedSession } = await accountFixture(context, sessionFor('old'));
  const newSession = sessionFor('new');
  const signIn = accountApi.signIn(newSession.email, 'fixture-password');
  const login = await nextRequest('sign-in');
  const signOut = accountApi.signOut();
  (await nextRequest('sign-out')).reply({});
  await signOut;
  login.reply({ session: newSession });

  assert.equal(await signIn, null);
  assert.equal(await accountApi.accessToken(), null);
  assert.equal(savedSession(), null);
});

function redirectFixture(context, initialUrl) {
  let currentUrl = initialUrl;
  let destination;
  const globals = {
    location: { get href() { return currentUrl; }, assign: (url) => { destination = url; } },
    history: { state: null, replaceState: (state, title, url) => { currentUrl = url; } },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    context.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  return { arrive: (url) => { currentUrl = url; }, destination: () => destination, currentUrl: () => currentUrl };
}

test('Discord exchanges the tab’s verifier and restores a room invite before the session arrives', async (context) => {
  const { accountApi, nextRequest, savedSession } = await accountFixture(context);
  const site = 'https://example.test/Tablewild/';
  const invite = `${site}?mode=player&room=fake-room#key=fake-key`;
  const browser = redirectFixture(context, invite);
  const launch = accountApi.signInWithDiscord();
  const start = await nextRequest('discord-start');
  assert.equal(start.body.redirectTo, site);
  assert.equal(start.body.termsVersion, TERMS_VERSION);
  assert.equal(start.authorization, undefined);
  const authorize = 'https://ulmohuyglnwvyrwktqfz.supabase.co/auth/v1/authorize?provider=discord';
  start.reply({ url: authorize });
  await launch;
  assert.equal(browser.destination(), authorize);

  browser.arrive(`${site}?code=fixture-code`);
  const returning = accountApi.completeDiscord();
  assert.equal(browser.currentUrl(), invite);
  const exchange = await nextRequest('discord-exchange');
  assert.equal(createHash('sha256').update(exchange.body.verifier).digest('base64url'), start.body.challenge);
  assert.equal(exchange.body.code, 'fixture-code');
  const session = sessionFor('discord');
  exchange.reply({ session });
  assert.deepEqual(await returning, { success: 'Signed in with Discord.' });
  assert.deepEqual(savedSession(), session);
  assert.equal(await accountApi.completeDiscord(), null);
});

test('a canceled Discord connection restores the original page and keeps the current account', async (context) => {
  const session = sessionFor('email');
  const { accountApi, nextRequest, savedSession, requestCount } = await accountFixture(context, session);
  const site = 'https://example.test/Tablewild/';
  const campaign = `${site}?mode=gm&campaign=example`;
  const browser = redirectFixture(context, campaign);
  const launch = accountApi.connectDiscord();
  const start = await nextRequest('discord-start');
  assert.equal(start.authorization, `Bearer ${session.accessToken}`);
  start.reply({ url: 'https://discord.com/api/oauth2/authorize', userId: 'fixture-user' });
  await launch;

  browser.arrive(`${site}#error=access_denied&error_description=Canceled`);
  assert.match((await accountApi.completeDiscord()).error, /Try again/);
  assert.equal(browser.currentUrl(), campaign);
  assert.deepEqual(savedSession(), session);
  assert.equal(requestCount('discord-exchange'), 0);
});
