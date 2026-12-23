import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { toLiveState } from '../src/live.js';

const profile = await mkdtemp(join(tmpdir(), 'tablewild-tabletop-'));
const chromePath = process.env.TABLEWILD_CHROME
  ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const server = spawn(process.execPath, ['server.js'], {
  env: { ...process.env, PORT: '0', TABLEWILD_LOCAL_TABLETOP: '1' },
});
const chrome = spawn(chromePath, [
  '--headless', '--no-first-run', '--disable-background-networking',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  '--remote-debugging-port=0', '--window-size=1280,900', '--user-data-dir=' + profile, 'about:blank',
]);
const clients = [];

async function output(stream, pattern) {
  let log = '';
  for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
    log += chunk;
    const match = pattern.exec(log);
    if (match) return match[1];
  }
  throw new Error(log);
}

try {
  const [origin, debug] = await Promise.race([
    Promise.all([
      output(server.stdout, /(http:\/\/127\.0\.0\.1:\d+)/),
      output(chrome.stderr, /DevTools listening on ws:\/\/([^/]+)/),
    ]),
    delay(12000, null, { ref: false }).then(() => { throw new Error('Browser or server did not start'); }),
  ]);
  const pageURL = origin + '/tabletop.html?localTabletop=1';

  async function tab(hash = '', mobile = false, url = pageURL, liveHandler) {
    const target = await (await fetch('http://' + debug + '/json/new?about:blank', { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    clients.push(ws);
    await once(ws, 'open');
    let nextId = 0;
    const pending = new Map();
    ws.onmessage = ({ data }) => {
      const result = JSON.parse(data);
      if (result.method === 'Fetch.requestPaused') {
        const { requestId, request } = result.params;
        void (async () => {
          const response = await liveHandler(new Request(request.url, {
            method: request.method, headers: request.headers, body: request.postData,
          }));
          await call('Fetch.fulfillRequest', {
            requestId, responseCode: response.status,
            responseHeaders: [...response.headers].map(([name, value]) => ({ name, value })),
            body: Buffer.from(await response.arrayBuffer()).toString('base64'),
          });
        })().catch(error => {
          console.error(error);
          void call('Fetch.failRequest', { requestId, errorReason: 'Failed' });
        });
      }
      pending.get(result.id)?.(result);
      pending.delete(result.id);
    };
    async function call(method, params = {}) {
      const id = ++nextId;
      const response = await new Promise(resolve => {
        pending.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
      assert.ok(!response.error, JSON.stringify(response.error));
      return response.result;
    }
    async function run(expression) {
      const response = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      assert.ok(!response.exceptionDetails, JSON.stringify(response.exceptionDetails));
      return response.result.value;
    }
    await call('Page.enable');
    await call('Page.addScriptToEvaluateOnNewDocument', { source: `
      Object.defineProperty(document, 'hidden', { get: () => false });
      window.runtimeErrors = [];
      window.addEventListener('error', event => runtimeErrors.push(event.message));
      window.addEventListener('unhandledrejection', event => runtimeErrors.push(String(event.reason)));
    ` });
    if (mobile) {
      await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await call('Emulation.setTouchEmulationEnabled', { enabled: true });
    }
    if (liveHandler) await call('Fetch.enable', { patterns: [{ urlPattern: '*/functions/v1/tablewild-live*' }] });
    await call('Page.navigate', { url: url + hash });
    return { call, run, mobile, close: () => fetch('http://' + debug + '/json/close/' + target.id) };
  }

  async function until(client, expression, timeout = 10000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const value = await client.run(expression);
      if (value) return value;
      await delay(80);
    }
    const state = await client.run(`[document.querySelector('#notice')?.textContent,
      document.querySelector('#status')?.textContent, window.runtimeErrors]`);
    throw new Error(expression + ' failed: ' + JSON.stringify(state));
  }

  async function action(client, label) {
    await until(client, `document.querySelector('.war-action')?.textContent === ${JSON.stringify(label)}`);
    if (!client.mobile) return client.run("document.querySelector('.war-action').click()");
    const point = await client.run(`(() => {
      const control = document.querySelector('.war-action');
      control.scrollIntoView({ block: 'center' });
      const { x, y, width, height } = control.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    })()`);
    await client.call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await client.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  async function startGame(game, guestNames = ['Bob']) {
    const host = await tab();
    await until(host, `!!document.querySelector('#game option[value=${game}]')`);
    await host.run(`document.querySelector('#game').value = ${JSON.stringify(game)};
      document.querySelector('#game').onchange();
      document.querySelector('#name').value = 'Alice'; document.querySelector('#enter').click()`);
    const invite = await until(host, 'location.hash');
    const guests = [];
    for (const name of guestNames) {
      const guest = await tab(invite, guests.length === 0);
      guests.push(guest);
      await until(guest, "document.querySelector('#enter')?.textContent === 'Join room'");
      await guest.run(`document.querySelector('#name').value = ${JSON.stringify(name)}; document.querySelector('#enter').click()`);
      await until(guest, "!document.querySelector('#room').hidden");
    }
    await until(host, `!document.querySelector('#start').disabled && document.querySelectorAll('#players > li').length === ${guests.length + 1}`);
    await host.run("document.querySelector('#start').click()");
    return [host, ...guests];
  }

  async function checkMobile(guest) {
    assert.equal(await guest.run("document.documentElement.scrollWidth === innerWidth"), true);
    await guest.run("document.querySelector('.rulebook-trigger').click()");
    assert.equal(await guest.run("document.querySelector('.rulebook').open && !!document.querySelector('.rulebook svg')"), true);
    await guest.run("document.querySelector('.rulebook-head button').click()");
  }

  if (process.argv.includes('--call-only')) {
    const [host, guest] = await startGame('war', ['']);
    const click = (client, id) => client.run(`document.getElementById('${id}').click()`);
    assert.match(await guest.run("document.querySelector('#players').textContent"), /Guest 1/);
    await click(guest, 'friends-open');
    await until(guest, "document.querySelector('#friends-dialog').open && !!document.querySelector('.friends-auth-tabs')");
    await guest.run("document.querySelector('#friends-dialog').close()");
    assert.equal(await guest.run("document.querySelector('#call-discord-settings').hidden"), true);
    const guestWrite = (type, data) => guest.run(`fetch('/local-tabletop', {
      method: 'POST',
      headers: { 'X-Tablewild-Key': sessionStorage.getItem('tablewild-tabletop-seat') },
      body: JSON.stringify({ type: ${JSON.stringify(type)}, code: location.hash.slice(7), ...${JSON.stringify(data)} }),
    }).then(response => response.status)`);
    const changeEditor = async (index) => {
      await click(host, 'manage');
      await host.run(`(() => {
        const select = document.querySelector('#discord-voice-editor');
        select.selectedIndex = ${index};
        select.dispatchEvent(new Event('change'));
      })()`);
      await until(host, "!document.querySelector('#manage').disabled");
    };
    const submitLink = (client, value) => client.run(`
      document.querySelector('#call-panel').open = true;
      document.querySelector('#call-discord-url').value = ${JSON.stringify(value)};
      document.querySelector('#call-discord-save').click();
    `);
    const delegatedLink = 'https://discord.gg/PlayerVoice';
    assert.equal(await guestWrite('discord-voice', { url: delegatedLink }), 403);
    await changeEditor(1);
    await until(guest, "!document.querySelector('#call-discord-settings').hidden");
    assert.equal(await guest.run("document.querySelector('#manage').hidden"), true);
    assert.equal(await guestWrite('discord-voice-editor', { playerId: null }), 403);
    await submitLink(guest, delegatedLink);
    await until(host, `document.querySelector('#call-discord-join').href === ${JSON.stringify(delegatedLink)}`);
    await submitLink(host, '');
    await until(guest, "document.querySelector('#call-discord-join').hidden");
    await changeEditor(0);
    assert.equal(await guestWrite('discord-voice', { url: delegatedLink }), 403);
    await until(guest, "document.querySelector('#call-discord-settings').hidden");
    console.log('Discord delegation passed grant, player update, host removal, and server rejection before grant and after revoke.');
    await host.run(`
      document.querySelector('#call-panel').open = true;
      document.querySelector('#call-discord-url').value = 'https://discord.gg/Tablewild';
      document.querySelector('#call-discord-save').click();
    `);
    await until(guest, "document.querySelector('#call-discord-join').href === 'https://discord.gg/Tablewild'");
    assert.equal(await guest.run("document.querySelector('#call-join').hidden"), false);
    for (const client of [host, guest]) {
      await client.run(`
        window.mediaRequests = 0;
        const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = (options) => { mediaRequests++; return capture(options); };
        document.querySelector('#call-panel').open = true;
      `);
      await click(client, 'call-join');
      await until(client, "!document.querySelector('#call-camera').hidden");
      assert.equal(await client.run('mediaRequests'), 0);
    }
    const remoteVideo = "document.querySelector('#call-participants video')";
    await until(guest, "document.querySelector('#call-participants').textContent.includes('Connected')", 20000);
    await click(host, 'call-camera');
    await until(host, "document.querySelector('#call-preview').videoWidth > 0");
    await until(guest, `!${remoteVideo}.hidden && ${remoteVideo}.videoWidth > 0`, 20000);
    await guest.run("navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); }");
    await click(guest, 'call-microphone');
    await until(guest, "document.querySelector('#call-status').textContent.includes('Permission denied')");
    await click(host, 'call-microphone');
    const remoteMic = "document.querySelector('#call-participants audio').srcObject?.getAudioTracks()[0]";
    await until(guest, `${remoteMic}?.muted === false`);
    await click(host, 'call-microphone');
    await until(host, "document.querySelector('#call-microphone').getAttribute('aria-pressed') === 'false'");
    await host.run("window.firstCamera = document.querySelector('#call-preview').srcObject.getVideoTracks()[0]");
    await click(host, 'call-camera');
    await until(guest, `${remoteVideo}.hidden`);
    assert.equal(await host.run("firstCamera.readyState"), 'ended');
    await click(host, 'call-camera');
    await until(guest, `!${remoteVideo}.hidden`);
    await guest.run("document.querySelector('#call-panel').open = false");
    await Promise.all([action(host, 'Ready'), action(guest, 'Ready')]);
    await action(host, 'Reveal card');
    await action(guest, 'Reveal card');
    await until(guest, "document.querySelectorAll('.war-card-revealed').length === 2");
    assert.equal(await guest.run('mediaRequests'), 0);
    await checkMobile(guest);
    await host.run("window.lastCamera = document.querySelector('#call-preview').srcObject.getVideoTracks()[0]");
    await click(host, 'call-leave');
    await until(guest, `!${remoteVideo}`);
    assert.equal(await host.run("lastCamera.readyState"), 'ended');
    await click(host, 'call-join');
    await until(guest, `!!${remoteVideo}`);
    assert.equal(await host.run("document.querySelector('#call-preview').srcObject"), null);
    for (const client of [host, guest]) assert.deepEqual(await client.run('window.runtimeErrors'), []);
    console.log('Call passed real WebRTC between desktop and 390px clients using fake devices, permission error, camera stop, mic mute, rejoin and camera-free gameplay.');
    await Promise.all([host.close(), guest.close()]);
    const roomId = '22222222-2222-4222-8222-222222222222';
    const keys = ['a'.repeat(64), 'b'.repeat(64)];
    const hash = value => createHash('sha256').update(value).digest('hex');
    const playerInvites = keys.map((key, index) => ({
      id: index ? '44444444-4444-4444-8444-444444444444' : '33333333-3333-4333-8333-333333333333',
      name: index ? 'Bryn' : 'Ari', hash: hash(key),
    }));
    let revision = 1;
    let state = toLiveState({
      mapKind: 'blank', mapName: 'Call test', tokens: [],
      grid: { size: 64, offsetX: 0, offsetY: 0, opacity: .5, snap: true, visible: true },
    }, { width: 720, height: 480 });
    let liveHandler;
    globalThis.Deno = {
      env: new Map([['SUPABASE_URL', 'https://fixture.invalid']]),
      serve: handler => { liveHandler = handler; },
    };
    const nativeFetch = globalThis.fetch;
    globalThis.fetch = (url, init) => {
      const fixture = new URL(url);
      if (fixture.hostname !== 'fixture.invalid') return nativeFetch(url, init);
      if (init.method === 'PATCH') {
        if (fixture.searchParams.get('revision') !== 'eq.' + revision) return Response.json([]);
        ({ revision, state } = JSON.parse(init.body));
        return Response.json([{ revision }]);
      }
      if (fixture.searchParams.get('select') === 'state,revision') return Response.json([{ state, revision }]);
      return Response.json([{ id: roomId, name: 'Call test', revision, player_invites: playerInvites }]);
    };
    await import('../supabase/functions/tablewild-live/index.ts');
    const [rpg, rpgMobile] = await Promise.all(keys.map((key, index) => tab(
      `#room=${roomId}&invite=${key}`, Boolean(index), origin + '/index.html?mode=player', liveHandler,
    )));
    for (const client of [rpg, rpgMobile]) {
      await until(client, "document.querySelector('.workspace')?.inert === false && document.querySelector('#call-join')?.disabled === false");
      if (client.mobile) await click(client, 'phone-controls');
      await click(client, 'call-tab');
      await click(client, 'call-join');
      await until(client, "!document.querySelector('#call-camera').hidden");
      assert.equal(await client.run("document.querySelector('#call-preview').srcObject"), null);
    }
    await click(rpg, 'call-camera');
    await until(rpgMobile, `${remoteVideo}?.videoWidth > 0 && ${remoteVideo}.getBoundingClientRect().width > 0`, 20000);
    await click(rpg, 'call-leave');
    await until(rpgMobile, `!${remoteVideo}`);
    assert.equal(await rpgMobile.run("document.documentElement.scrollWidth === innerWidth"), true);
    const quantity = await until(rpg, `(() => {
      const field = document.querySelector('#dice-quantity');
      const plus = document.querySelector('[data-quantity-step="1"]');
      const minus = document.querySelector('[data-quantity-step="-1"]');
      if (!field || !plus || !minus) return;
      field.value = '12';
      field.dispatchEvent(new Event('change'));
      plus.click();
      if (field.value !== '13') return;
      minus.click();
      if (field.value !== '12') return;
      plus.dispatchEvent(new MouseEvent('click', { shiftKey: true }));
      if (field.value !== '22') return;
      minus.dispatchEvent(new MouseEvent('click', { shiftKey: true }));
      return Number(field.value);
    })()`);
    assert.equal(quantity, 12);
    for (const client of [rpg, rpgMobile]) assert.deepEqual(await client.run('window.runtimeErrors'), []);
    console.log('TTRPG passed two-client face cam with the local live-room handler, 390px layout, and dice typing, ±1 and Shift ±10.');
    console.log('Tabletop Discord link and guest entry passed.');
    await Promise.all([rpg.close(), rpgMobile.close()]);
    globalThis.fetch = nativeFetch;
    delete globalThis.Deno;
  } else if (!process.argv.includes('--air-only') && !process.argv.includes('--hex-only')) {
    const [host, guest] = await startGame('war');
    await Promise.all([action(host, 'Ready'), action(guest, 'Ready')]);
    await action(host, 'Reveal card');
    await until(host, "document.querySelector('#status').textContent.includes('locked in')");
    assert.equal(await guest.run("document.querySelectorAll('.war-card-revealed').length"), 0);
    await guest.call('Page.reload');
    await until(guest, "document.querySelector('#players')?.textContent.includes('Bob (you)')");
    await action(guest, 'Reveal card');
    const faces = "Array.from(document.querySelectorAll('.war-card-revealed'), el => el.getAttribute('aria-label'))";
    await until(host, faces + '.length === 2');
    await until(guest, faces + '.length === 2');
    assert.deepEqual(await host.run(faces), await guest.run(faces));
    await checkMobile(guest);
    await guest.run(`document.querySelector('.table-chat').open = true;
      document.querySelector('#table-message').value = 'Good luck!';
      document.querySelector('#table-chat-form').requestSubmit()`);
    await until(host, "document.querySelector('#table-messages').textContent.includes('Bob Good luck!')");
    for (const client of [host, guest]) assert.deepEqual(await client.run('window.runtimeErrors'), []);
    console.log('War passed two-browser-client play, reconnect, 390px layout, illustrated rules, and chat.');
    await Promise.all([host.close(), guest.close()]);

    const domino = await startGame('chicken-foot');
    for (const client of domino) await until(client, "document.querySelectorAll('.cf-required').length === 4");
    let placed = false;
    for (let attempt = 0; attempt < 20 && !placed; attempt++) {
      for (const client of domino) {
        const didPlay = await client.run(`(() => {
          if (document.querySelector('#status').textContent !== 'Your turn') return false;
          const tile = document.querySelector('.cf-rack-tile:not(:disabled)');
          if (tile) {
            tile.click();
            document.querySelector('.cf-target').click();
            return true;
          }
          const draw = [...document.querySelectorAll('.cf-rack-actions button')].find(el => el.textContent === 'Draw a domino');
          if (draw) draw.click();
          return false;
        })()`);
        if (!didPlay) continue;
        await Promise.all(domino.map(tab => until(tab, "document.querySelectorAll('.cf-placed').length > 1")));
        placed = true;
        break;
      }
      if (!placed) await delay(1250);
    }
    assert.ok(placed, 'No opening branch was played');
    await domino[1].call('Page.reload');
    await until(domino[1], "document.querySelectorAll('.cf-placed').length > 1");
    await checkMobile(domino[1]);
    for (const client of domino) assert.deepEqual(await client.run('window.runtimeErrors'), []);
    console.log('Chicken Foot passed opening branches, synchronized placement, reconnect, and 390px layout.');
    await Promise.all(domino.map(client => client.close()));

    const cats = await startGame('purrgatory');
    for (const client of cats) await until(client, "document.querySelectorAll('.pur-hand-cards > li').length === 5");
    await cats[0].run("[...document.querySelectorAll('.pur-action')].find(el => el.textContent === 'Draw a card').click()");
    await until(cats[1], "!!document.querySelector('.pur-event')");
    await cats[1].call('Page.reload');
    await until(cats[1], "document.querySelectorAll('.pur-hand-cards > li').length === 5");
    await checkMobile(cats[1]);
    for (const client of cats) assert.deepEqual(await client.run('window.runtimeErrors'), []);
    console.log('Purrgatory passed private hands, synchronized draw, reconnect, and 390px layout.');
    await Promise.all(cats.map(client => client.close()));

    async function carpetButton(client, label) {
      const button = `[...document.querySelectorAll('.cb-controls button')].find(el => el.textContent === ${JSON.stringify(label)})`;
      await until(client, `!!(${button})`);
      await client.run(`(${button}).click()`);
    }
    const carpet = await startGame('carpetball');
    for (const client of carpet) await until(client, "document.querySelectorAll('.cb-ball').length === 14");
    assert.equal(await carpet[0].run(`[...document.querySelectorAll('.cb-ball')].every(ball =>
      ball.style.getPropertyValue('--ball-color').startsWith('#'))`), true);
    await checkMobile(carpet[1]);
    await Promise.all(carpet.map(client => carpetButton(client, 'Ready')));
    await carpetButton(carpet[0], 'Throw cue');
    await until(carpet[1], "!!document.querySelector('.cb-ball[data-side=cue]')");
    await carpet[1].call('Page.reload');
    await until(carpet[1], "Array.from(document.querySelectorAll('.cb-controls button')).some(button => button.textContent === 'Throw cue')");
    const drawButton = label => `[...document.querySelectorAll('#answers button')].find(button => button.textContent === ${JSON.stringify(label)})`;
    await until(carpet[0], `!!${drawButton('Offer handshake draw')}`);
    await carpet[0].run(`${drawButton('Offer handshake draw')}.click()`);
    await until(carpet[1], `!!${drawButton('Accept draw')}`);
    await carpet[1].run(`${drawButton('Accept draw')}.click()`);
    await until(carpet[0], "document.querySelector('#status').textContent === 'Handshake draw.'");
    for (const client of carpet) assert.deepEqual(await client.run('window.runtimeErrors'), []);
    console.log('Carpetball passed the seven-ball setup, shared throw replay, reconnect, and 390px layout.');
    await Promise.all(carpet.map(client => client.close()));

    const pool = await startGame('pool');
    for (const client of pool) await until(client, "!!document.querySelector('.pool-table')");
    await checkMobile(pool[1]);
    const breakControl = "[...document.querySelectorAll('#answers button')].find(el => el.textContent === 'Break')";
    const breaker = await pool[0].run(`!!(${breakControl})`) ? 0 : 1;
    await until(pool[breaker], `!!(${breakControl})`);
    await pool[breaker].run(`(${breakControl}).click()`);
    await until(pool[1 - breaker], "document.querySelector('#status').textContent.includes('shoots')");
    await pool[1 - breaker].call('Page.reload');
    await until(pool[1 - breaker], "!!document.querySelector('.pool-table')");
    for (const client of pool) assert.deepEqual(await client.run('window.runtimeErrors'), []);
    console.log('Eight-Ball Pool passed the rack, break, shared replay, reconnect, and 390px layout.');
    await Promise.all(pool.map(client => client.close()));

  }

  if (!process.argv.includes('--call-only') && !process.argv.includes('--air-only')) {
    const hex = await startGame('hex-settlement', ['Bob', 'Casey']);
    for (const client of hex) await until(client, "document.querySelectorAll('.hs-score').length === 3");
    await checkMobile(hex[1]);
    for (const seat of [0, 1, 2, 2, 1, 0]) {
      for (const target of ['corner', 'edge']) {
        const selector = JSON.stringify(`.hs-${target}-button:not([hidden])`);
        await until(hex[seat], `!!document.querySelector(${selector})`);
        await hex[seat].run(`document.querySelector(${selector}).click()`);
        await until(hex[seat], `!document.querySelector(${selector})`);
      }
    }
    const roll = "[...document.querySelectorAll('.hs-actions button')].find(el => el.textContent === 'Roll dice')";
    await until(hex[0], `!!(${roll})`);
    await hex[0].run(`(${roll}).click()`);
    const totalRoll = "document.querySelector('.hs-phase')?.textContent.match(/Rolled \\d+/)?.[0]";
    const results = await Promise.all(hex.map(client => until(client, totalRoll)));
    assert.equal(new Set(results).size, 1);
    await hex[1].call('Page.reload');
    await until(hex[1], totalRoll);
    for (const client of hex) assert.deepEqual(await client.run('window.runtimeErrors'), []);
    console.log('Hex Settlement passed three-client snake setup, shared dice, reconnect, and 390px layout.');
    await Promise.all(hex.map(client => client.close()));
  }

  if (!process.argv.includes('--call-only') && !process.argv.includes('--hex-only')) {
    const hockey = await startGame('air-hockey');
    const live = "document.querySelector('#status')?.textContent.includes('Play live')";
    for (const client of hockey) await until(client, live);
    await checkMobile(hockey[1]);
    await hockey[1].call('Network.enable');
    const network = (offline, latency) => ({
      offline, latency, downloadThroughput: 750000, uploadThroughput: 500000,
    });
    await hockey[1].call('Network.emulateNetworkConditions', network(false, 160));
    const point = async (client, fraction) => {
      const target = await client.run(`(() => {
      const surface = document.querySelector('.ah-surface');
      surface.scrollIntoView({ block: 'center' });
      const bounds = surface.getBoundingClientRect();
      const x = bounds.x + bounds.width * ${fraction};
      const y = bounds.y + bounds.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, hitsSurface: hit === surface, hit: hit?.className };
      })()`);
      assert.ok(target.hitsSurface, 'Air Hockey input hit ' + target.hit);
      return { x: target.x, y: target.y };
    };
    await hockey[0].call('Page.bringToFront');
    const left = await point(hockey[0], 0.27);
    await hockey[0].call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...left });
    await hockey[1].call('Page.bringToFront');
    const touchStart = await point(hockey[1], 0.82);
    const right = await point(hockey[1], 0.73);
    await hockey[1].call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchStart] });
    await hockey[1].call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [right] });
    await delay(200);
    await hockey[1].call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await until(hockey[1], "parseFloat(document.querySelectorAll('.ah-mallet')[0]?.style.left) > 23");
    await until(hockey[1], "['fair', 'high latency'].includes(document.querySelector('.ah-connection')?.dataset.quality)");
    await hockey[0].call('Page.bringToFront');
    await until(hockey[0], "parseFloat(document.querySelectorAll('.ah-mallet')[1]?.style.left) < 77");
    await hockey[1].call('Network.emulateNetworkConditions', network(true, 0));
    await until(hockey[0], "document.querySelector('.ah-overlay')?.textContent === 'Play paused'");
    await hockey[1].call('Network.emulateNetworkConditions', network(false, 0));
    await hockey[1].call('Network.setBlockedURLs', { urls: ['*/local-tabletop'] });
    await hockey[1].call('Page.reload');
    await until(hockey[1], "document.querySelector('#notice')?.textContent.includes('Failed to fetch')");
    await hockey[1].call('Network.setBlockedURLs', { urls: [] });
    await until(hockey[1], "document.querySelector('#room')?.hidden === false");
    await Promise.all(hockey.map(client => until(client, live)));
    for (const client of hockey) assert.deepEqual(await client.run('window.runtimeErrors'), []);
    console.log('Air Hockey passed simultaneous desktop/touch input, 160ms added latency, disconnect pause, reconnect, and 390px layout.');
  }
} finally {
  clients.forEach(ws => ws.close());
  server.kill();
  const stopped = chrome.exitCode === null ? once(chrome, 'exit') : Promise.resolve();
  chrome.kill();
  await Promise.race([stopped, delay(2000)]);
  const profilePath = resolve(profile);
  if (dirname(profilePath) === resolve(tmpdir()) && basename(profilePath).startsWith('tablewild-tabletop-')) {
    await rm(profilePath, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
