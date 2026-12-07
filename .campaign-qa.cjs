const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createServer } = require('node:http');
const { readFile, writeFile, mkdir, mkdtemp, rm, unlink } = require('node:fs/promises');
const { createInterface } = require('node:readline');
const { join, resolve, dirname } = require('node:path');

const delay = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(check, message, wait = 8000) {
  const deadline = Date.now() + wait;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(100);
  }
  throw Error(message);
}
function listen(server) {
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));
}

async function main() {
  const { TERMS_VERSION } = await import('./supabase/functions/tablewild-accounts/terms-version.js');
  const root = resolve('.');
  const profile = await mkdtemp(join(root, '.campaign-qa-profile-ui-'));
  const temp = createServer();
  const mainPort = await listen(temp);
  await new Promise((done) => temp.close(done));
  const preview = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(mainPort) }, stdio: 'ignore' });
  let chrome, socket;
  let email = null, handle = null, accepted = false;
  let signupVersion;
  const proxy = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      if (url.pathname === '/mock-accounts') {
        const action = url.searchParams.get('action');
        const input = request.method === 'POST' ? JSON.parse(await new Response(request).text()) : {};
        let data;
        if (action === 'sign-up') {
          signupVersion = input.termsVersion;
          assert.equal(signupVersion, TERMS_VERSION);
          data = { session: null };
        } else if (action === 'sign-in') {
          email = input.email;
          data = { session: { email, accessToken: 'fixture-only-access', refreshToken: 'fixture-only-refresh', expiresAt: Date.now() / 1000 + 3600 } };
        } else {
          assert.equal(request.headers.authorization, 'Bearer fixture-only-access');
          if (action === 'session') data = { email };
          if (action === 'friends') data = { profile: handle && { handle }, friends: [{ id: 'fixture', handle: 'requester', direction: 'incoming', status: accepted ? 'accepted' : 'pending' }] };
          if (action === 'set-handle') { handle = input.handle.toLowerCase(); data = { profile: { handle } }; }
          if (action === 'respond-friend') { accepted = input.action === 'accept'; data = { ok: true }; }
          if (action === 'sign-out') { email = null; data = { ok: true }; }
        }
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
        return;
      }
      const forwardedHeaders = request.headers['x-tablewild-inbox'] ? { 'X-Tablewild-Inbox': request.headers['x-tablewild-inbox'] } : {};
      const served = await fetch('http://127.0.0.1:' + mainPort + request.url, { method: request.method, headers: forwardedHeaders });
      let body = Buffer.from(await served.arrayBuffer());
      if (url.pathname === '/src/account-api.js') {
        body = Buffer.from(body.toString().replace(/https:\/\/[^']+\/tablewild-accounts/,
          'http://127.0.0.1:' + proxy.address().port + '/mock-accounts'));
      }
      response.writeHead(served.status, { 'Content-Type': served.headers.get('content-type') || 'text/plain', 'Cache-Control': 'no-store' }).end(body);
    } catch (error) { response.writeHead(500).end(error.message); }
  });
  try {
    await until(async () => (await fetch('http://127.0.0.1:' + mainPort).catch(() => null))?.ok, 'Static preview did not start');
    const port = await listen(proxy);
    const origin = `http://127.0.0.1:${port}`;
    const hostedOrigin = `http://tablewild.test:${port}`;
    chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', '--no-sandbox', '--disable-background-timer-throttling', '--remote-debugging-port=0', '--remote-allow-origins=*', '--user-data-dir=' + profile,
      '--no-proxy-server', '--host-resolver-rules=MAP tablewild.test 127.0.0.1', '--unsafely-treat-insecure-origin-as-secure=' + hostedOrigin, 'about:blank'], { stdio: 'ignore' });
    const cdpPort = await until(async () => Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(/\r?\n/)[0]), 'Chrome debug port unavailable', 20000);
    const browser = await fetch('http://127.0.0.1:' + cdpPort + '/json/version').then((reply) => reply.json());
    socket = new WebSocket(browser.webSocketDebuggerUrl);
    await new Promise((done, reject) => { socket.onopen = done; socket.onerror = reject; });
    let sequence = 0;
    const messages = new Map();
    socket.onmessage = ({ data }) => {
      const reply = JSON.parse(data);
      if (messages.has(reply.id)) { messages.get(reply.id)(reply); messages.delete(reply.id); }
    };
    const cdp = (method, params = {}, sessionId) => new Promise((done) => {
      const id = ++sequence;
      messages.set(id, done);
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
    const target = await cdp('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await cdp('Target.attachToTarget', { targetId: target.result.targetId, flatten: true });
    await cdp('Network.enable', {}, sessionId);
    await cdp('Network.setBlockedURLs', { urls: ['*supabase.co*'] }, sessionId);
    await cdp('Page.navigate', { url: origin + '/' }, sessionId);
    const query = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result?.result?.value;
    const js = async (expression) => {
      const packet = await cdp('Runtime.evaluate', { expression, returnByValue: true }, sessionId);
      if (packet.error || packet.result?.exceptionDetails) throw Error(packet.result?.exceptionDetails?.exception?.description ?? JSON.stringify(packet.error));
      return packet.result?.result?.value;
    };
    const click = (selector) => js('document.querySelector(' + JSON.stringify(selector) + ').click()');
    const see = (expr, message) => until(() => query(expr), message);
    const text = (selector, words) => see('document.querySelector(' + JSON.stringify(selector) + ')?.innerText.includes(' + JSON.stringify(words) + ')', selector + ' did not show ' + words);
    await see("document.querySelector('[data-campaign-mode=gm]')?.href", 'Campaign did not boot');
    for (const [path, title] of [['/terms.html', 'Terms of Service'], ['/privacy.html', 'Privacy Policy']]) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 200);
      assert.ok((await response.text()).includes(`<h1>${title}</h1>`));
    }
    await click('#friends-open');
    await text('#friends-dialog', 'Sign in');
    await click('.friends-auth-tabs button:nth-child(2)');
    assert.equal(await query("document.querySelector('.friends-consent a[href$=\"terms.html\"]').target"), '_blank');
    assert.equal(await query("document.querySelector('.friends-consent a[href$=\"privacy.html\"]').target"), '_blank');
    assert.equal(await js(`(() => {
      const signup = document.querySelector('.friends-auth-form');
      signup.email.value = 'register@example.test';
      signup.password.value = 'fictional-qa-password';
      signup.requestSubmit();
      return signup.checkValidity();
    })()`), false);
    await delay(150);
    assert.equal(signupVersion, undefined);
    await js("document.querySelector('.friends-consent input').click(); document.querySelector('.friends-auth-form').requestSubmit()");
    await text('#friends-status, .friends-status', 'Check your email for a confirmation link.');
    assert.equal(signupVersion, TERMS_VERSION);
    console.log('Both policy pages loaded. Registration required explicit Terms agreement and submitted the current version.');

    await js("form = document.querySelector('.friends-auth-form'); form.email.value='fixture@example.test'; form.password.value='fictional-qa-password'; form.requestSubmit()");
    await text('#friends-dialog', 'Choose your handle');
    await js("form = document.querySelector('.friends-handle-form'); form.handle.value='fixture_name'; form.requestSubmit()");
    await text('#friends-dialog', '@fixture_name');
    await click('.friends-row .primary');
    await text('#friends-dialog', 'Friend request accepted.');
    await click('.friends-signout');
    await text('#friends-dialog', 'Signed out.');
    assert.equal(email, null);
    await js("document.querySelector('#friends-dialog').close()");
    console.log('Integrated Friends UI checked sign-in, handle setup, acceptance and sign-out with a localhost account service.');

    await click('[data-campaign-mode=gm]');
    await see("document.querySelector('.workspace')?.inert === false && !document.querySelector('.workspace').hidden", 'GM tabletop did not boot');
    await click('.macros-heading button');
    await click('.macros-manage-list > button');
    await js("form = document.querySelector('.macros-form'); form.querySelector('input').value='Check'; form.querySelector('textarea').value='1d6+10'; form.requestSubmit()");
    await click('.macros-hotbar .macro-action');
    await see("Number(document.querySelector('#dice-total').textContent) >= 11", 'Dice macro did not roll');
    await click('.macros-manage-list > button');
    await js("form = document.querySelector('.macros-form'); form.querySelector('input').value='Say ready'; form.querySelector('select').value='chat'; form.querySelector('select').dispatchEvent(new Event('change')); form.querySelector('textarea').value='Ready locally'; form.requestSubmit()");
    await js("Array.from(document.querySelectorAll('.macros-hotbar button')).find(x=>x.innerText==='Say ready').click()");
    await click('#chat-tab');
    await text('#chat-panel', 'Ready locally');
    await cdp('Page.reload', {}, sessionId);
    await text('.macros-hotbar', 'Say ready');
    await text('.macros-hotbar', 'Check');
    console.log('Dice and public chat macros ran and persisted across a page reload.');

    await click('#tokens-tab');
    await js("Array.from(document.querySelectorAll('.token-row')).find(x=>x.innerText.includes('Scout')).click()");
    await js("form=document.querySelector('.token-condition-editor-form'); form.querySelectorAll('input')[0].value='Slowed'; form.querySelectorAll('input')[1].value='2'; form.querySelectorAll('input')[2].value='1'; form.requestSubmit()");
    await see("Array.from(document.querySelectorAll('.board-token-condition')).some(x=>x.textContent==='Slowed ×2')", 'Condition badge did not appear');
    await click('#initiative-tab');
    await js("document.querySelector('#initiative-score').value='18'; document.querySelector('#initiative-form').requestSubmit()");
    await text('#initiative-list', 'Slowed');
    await click('#initiative-next');
    await text('#initiative-round', 'Round 1');
    await click('#initiative-next');
    await text('#initiative-round', 'Round 2');
    assert.equal(await query("document.querySelectorAll('.board-token-condition').length"), 0);
    console.log('The GM set a stacked condition, saw it on the token and initiative, and advanced the round to expire it.');

    await click('#tokens-tab');
    await js("document.querySelector('.party-tools-name').value='Scout preset'; Array.from(document.querySelectorAll('#party-tools button')).find(x=>x.textContent==='Save selected token').click()");
    await text('.party-tools-status', 'Token preset saved.');
    await js("document.querySelector('.party-tools-select').selectedIndex=1; document.querySelector('.party-tools-select').dispatchEvent(new Event('change'))");
    const placeButton = "Array.from(document.querySelectorAll('#party-tools button')).find(x=>x.textContent==='Place preset').click()";
    await js(placeButton);
    await see("Array.from(document.querySelectorAll('.token-row')).filter(x=>x.innerText.includes('Scout')).length === 2", 'First generic copy unavailable');
    await js(placeButton);
    await see("Array.from(document.querySelectorAll('.token-row')).filter(x=>x.innerText.includes('Scout')).length === 3", 'Second generic copy unavailable');

    await click('#live-open');
    await js("document.querySelector('#live-player-name').value='Alice'; document.querySelector('#live-player-form').requestSubmit()");
    await js("document.querySelector('#live-dialog').close()");
    await click('#edit-token');
    await see("document.querySelector('#token-controller')?.options.length === 2", 'Player is not available for token ownership');
    await js("document.querySelector('#token-controller').selectedIndex=1; document.querySelector('#token-form').requestSubmit()");
    await text('#token-list', 'Alice');
    await js("document.querySelector('.party-tools-name').value='Traveling Party'; Array.from(document.querySelectorAll('#party-tools button')).find(x=>x.textContent==='Save player roster').click()");
    await text('.party-tools-status', 'Party preset saved.');
    await click('#scenes-open');
    await js("document.querySelector('#scene-name').value='Second Scene'; document.querySelector('#scene-add-form').requestSubmit()");
    await see("!document.querySelector('#scene-party-field')?.hidden && document.querySelector('#scene-party')?.options.length===2", 'Could not choose a party to place on scene arrival');
    await js("document.querySelector('#scene-party').selectedIndex=1; document.querySelector('#scene-switch-form').requestSubmit()");
    await text('#map-title', 'Second Scene');
    await text('#token-list', 'Alice');
    assert.equal(await query("document.querySelectorAll('.token-row').length"), 1);
    await js("document.querySelector('.party-tools-select').selectedIndex=2; document.querySelector('.party-tools-select').dispatchEvent(new Event('change'))");
    await js(placeButton);
    await text('.party-tools-status', 'This party is already in the scene.');
    assert.equal(await query("document.querySelectorAll('.token-row').length"), 1);
    console.log('Repeated generic placement, party placement on arrival, ownership and duplicate prevention passed.');

    await js(`(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      canvas.getContext('2d').fillRect(0, 0, canvas.width, canvas.height);
      const image = canvas.toDataURL('image/png').split(',')[1];
      window.fixtureMap = {
        format: 0.3, image,
        resolution: { map_origin: {x: 2.25, y: 1}, map_size: {x: 8, y: 6}, pixels_per_grid: 40 },
        line_of_sight: [[{x: 2, y: 2}, {x: 4.25, y: 2}]],
        portals: [{closed: true, bounds: [{x: 4.25, y: 2}, {x: 5.25, y: 2}]}],
        lights: [{position: {x: 5.25, y: 3}, range: 2}],
      };
      window.uploadFixture = (name, value, type) => {
        const input = document.querySelector('#map-file');
        const transfer = new DataTransfer();
        transfer.items.add(new File([value], name, {type}));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', {bubbles:true}));
      };
      uploadFixture('fixture.dd2vtt', JSON.stringify(fixtureMap), 'application/json');
    })()`);
    await see("document.querySelector('#map-image')?.naturalWidth === 320 && document.querySelector('#grid-size')?.value === '40'", 'Universal VTT image and grid did not load');
    await click('#vision-tab');
    await text('#vision-count', '2 walls and barriers · 1 lights');
    await js(`fixtureMap.resolution.map_size.x = 7; uploadFixture('bad.uvtt', JSON.stringify(fixtureMap), 'application/json')`);
    await text('#toast', 'image and grid dimensions do not match');
    assert.equal(await query("document.querySelector('#map-image').naturalWidth"), 320);
    await text('#vision-count', '2 walls and barriers · 1 lights');
    console.log('Universal VTT imported the image, grid, wall, door and light. A mismatched image left the scene intact.');

    await click('#zoom-fit');
    const fittedZoom = Number.parseInt(await query("document.querySelector('#zoom-level').textContent"));
    await click('#zoom-in');
    const savedZoom = Number.parseInt(await query("document.querySelector('#zoom-level').textContent"));
    assert.ok(savedZoom > fittedZoom);
    await click('#scenes-open');
    await click('#scene-view-save');
    await text('#scene-message', 'Starting view saved.');
    await cdp('Page.reload', {}, sessionId);
    await see(`!document.querySelector('.workspace')?.inert && parseInt(document.querySelector('#zoom-level').textContent, 10) === ${savedZoom}`, 'Saved camera framing did not return after reload');
    await click('#scenes-open');
    await click('#scene-view-clear');
    await text('#scene-message', 'Starting view reset.');
    await cdp('Page.reload', {}, sessionId);
    await see(`!document.querySelector('.workspace')?.inert && parseInt(document.querySelector('#zoom-level').textContent, 10) === ${fittedZoom}`, 'Reset camera did not return to fit after reload');
    console.log('Saving and resetting the scene camera both survived a full reload.');

    const playerUrl = await query("document.querySelector('#player-window').href");
    const playerTarget = await cdp('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId: playerSession } } = await cdp('Target.attachToTarget', { targetId: playerTarget.result.targetId, flatten: true });
    await cdp('Network.enable', {}, playerSession);
    await cdp('Network.setBlockedURLs', { urls: ['*supabase.co*'] }, playerSession);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 720, height: 900, deviceScaleFactor: 1, mobile: false }, playerSession);
    await cdp('Page.navigate', { url: playerUrl }, playerSession);
    const playerQuery = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true }, playerSession)).result?.result?.value;
    const playerZoom = () => playerQuery("parseInt(document.querySelector('#zoom-level').textContent, 10)");
    await until(() => playerQuery("!document.querySelector('.workspace')?.inert && document.querySelector('#map-image')?.naturalWidth === 320"), 'Player tabletop did not open the imported map');
    const playerFit = await playerZoom();
    await click('#zoom-in');
    await click('#share-view');
    await text('#toast', 'Map view shared.');
    await delay(500);
    assert.equal(await playerZoom(), playerFit);
    await playerQuery("document.querySelector('#follow-view').click()");
    await until(async () => (await playerZoom()) > playerFit, 'The opted-in player did not follow the shared view');
    console.log('The GM shared a view across different viewport sizes. The player camera stayed put until Follow GM was enabled.');
    await cdp('Target.closeTarget', { targetId: playerTarget.result.targetId });
    await cdp('Page.bringToFront', {}, sessionId);

    await click('#scenes-open');
    await click('#campaign-imports-open');
    await text('#campaign-imports-dialog', 'Campaign inbox code');
    const campaignId = await query("new URLSearchParams(location.search).get('campaign')");
    const inbox = await query("document.querySelector('#campaign-inbox-code').value");
    assert.ok(campaignId && inbox);
    const fixtureDir = join(root, `.campaign-import-fixtures-${process.pid}`);
    await mkdir(fixtureDir, { recursive: true });
    const image = await query("(() => { const c=document.createElement('canvas'); c.width=64; c.height=64; c.getContext('2d').fillRect(0,0,64,64); return c.toDataURL('image/png').split(',')[1]; })()");
    const mapPath = join(fixtureDir, 'fixture.uvtt');
    const sheetPath = join(fixtureDir, 'fixture.json');
    await writeFile(mapPath, JSON.stringify({ format: 0.3, image, resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 1, y: 1 }, pixels_per_grid: 64 }, line_of_sight: [[{ x: 0, y: 0.25 }, { x: 1, y: 0.25 }]] }));
    await writeFile(sheetPath, JSON.stringify({ name: 'QA Import Ranger', className: 'Ranger', level: '3', notes: 'Synthetic fixture sheet' }));
    const helper = spawn(process.execPath, [join(root, 'tablewild-mcp.js')], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
    const helperLines = createInterface({ input: helper.stdout });
    const replies = new Map();
    helperLines.on('line', (line) => { const packet = JSON.parse(line); if (replies.has(packet.id)) { replies.get(packet.id)(packet); replies.delete(packet.id); } });
    let requestId = 0;
    const rpc = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++requestId;
      const timeout = setTimeout(() => { replies.delete(id); reject(new Error(`MCP ${method} timed out`)); }, 10000);
      replies.set(id, (packet) => { clearTimeout(timeout); packet.error ? reject(Error(packet.error.message)) : resolve(packet.result); });
      helper.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
    let packagePath;
    try {
      const initialized = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'synthetic-qa', version: '1' } });
      assert.equal(initialized.serverInfo.name, 'tablewild-campaign-helper');
      helper.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      const listed = await rpc('tools/list');
      assert.equal(listed.tools[0].name, 'stage_campaign_import');
      const call = async (kind, title, path, textValue) => {
        const result = await rpc('tools/call', { name: 'stage_campaign_import', arguments: { inbox, kind, title, ...(path && { path }), ...(textValue && { text: textValue }) } });
        assert.equal(result.isError, undefined);
        return JSON.parse(result.content[0].text);
      };
      await call('map', 'QA Import Map', mapPath);
      await call('sheet', 'QA Import Ranger', sheetPath);
      await call('note', 'QA Private Note', undefined, 'Synthetic private note for import QA.');
      console.log('Campaign helper stdio initialize, tools/list, and map, JSON sheet, and note tools/call passed.');

      const before = await js(`(() => ({scenes: document.querySelectorAll('#scene-choice option').length, characters: document.querySelectorAll('#character-list [data-character-id]').length, handouts: document.querySelectorAll('#handout-list [data-handout-id]').length}))()`);
      await click('#campaign-inbox-refresh');
      await text('#campaign-imports-dialog', '3 ready to review.');
      const staged = await js(`(() => ({scenes: document.querySelectorAll('#scene-choice option').length, characters: document.querySelectorAll('#character-list [data-character-id]').length, handouts: document.querySelectorAll('#handout-list [data-handout-id]').length}))()`);
      assert.deepEqual(staged, before, 'Staging unexpectedly changed campaign records before approval');
      const importStaged = async (title) => {
        await js(`Array.from(document.querySelectorAll('.campaign-inbox-list li')).find(x=>x.innerText.includes(${JSON.stringify(title)})).querySelector('button').click()`);
        await text('#campaign-inbox-status', `Imported ${title}.`);
      };
      await importStaged('QA Import Map');
      await see("Array.from(document.querySelectorAll('#scene-choice option')).some(x=>x.textContent.includes('QA Import Map'))", 'Approved map was not added to the scene list');
      await importStaged('QA Import Ranger');
      await see("Array.from(document.querySelectorAll('#character-list [data-character-id]')).some(x=>x.innerText.includes('QA Import Ranger') && x.innerText.includes('GM only'))", 'Imported sheet was not GM only');
      await importStaged('QA Private Note');
      const privateNote = "Array.from(document.querySelectorAll('#handout-list [data-handout-id]')).some(x=>x.textContent.includes('QA Private Note') && x.querySelector('small')?.textContent==='GM only')";
      await see(privateNote, 'Imported note was not private by default');
      console.log('Staged items stayed unapplied until Import; approved map, GM-only character sheet, and GM-only note appeared.');
      const campaignUrl = await query('location.href');

      const packageTool = listed.tools.find(({ name }) => name === 'create_campaign_import_package');
      assert.deepEqual(packageTool?.inputSchema.required, ['kind', 'title']);
      const result = await rpc('tools/call', { name: packageTool.name,
        arguments: { kind: 'sheet', title: 'QA Hosted Sheet', path: sheetPath } });
      assert.equal(result.isError, undefined, result.content[0].text);
      ({ packagePath } = JSON.parse(result.content[0].text));
      assert.ok(packagePath.endsWith('.tablewild-import'));

      await cdp('Network.setBlockedURLs', { urls: ['*supabase.co*', '*/campaign-helper*'] }, sessionId);
      await cdp('Page.navigate', { url: hostedOrigin + '/' }, sessionId);
      await see("location.hostname === 'tablewild.test' && document.querySelector('[data-campaign-mode=gm]')?.href", 'Static campaign did not boot');
      await click('[data-campaign-mode=gm]');
      await see("!document.querySelector('.workspace')?.inert && !document.querySelector('.workspace')?.hidden", 'Static GM tabletop did not open');
      await click('#scenes-open');
      await click('#campaign-imports-open');
      await text('#campaign-imports-dialog', 'Open a package prepared by your assistant');
      assert.equal(await query("document.querySelector('#campaign-inbox-local').hidden"), true);
      const { result: { root: documentRoot } } = await cdp('DOM.getDocument', {}, sessionId);
      const { result: { nodeId } } = await cdp('DOM.querySelector', { nodeId: documentRoot.nodeId, selector: '#campaign-package-file' }, sessionId);
      const selected = await cdp('DOM.setFileInputFiles', { nodeId, files: [packagePath] }, sessionId);
      assert.equal(selected.error, undefined);
      await text('#campaign-inbox-status', 'Package ready to review.');
      assert.equal(await query("document.querySelector('#character-list').textContent.includes('QA Import Ranger')"), false);
      await importStaged('QA Hosted Sheet');
      await see("Array.from(document.querySelectorAll('#character-list [data-character-id]')).some(x=>x.innerText.includes('QA Import Ranger') && x.innerText.includes('GM only'))", 'Packaged sheet was not imported as GM only');
      console.log('The static site reviewed and imported an MCP-generated sheet package with the local inbox blocked.');

      await cdp('Network.setBlockedURLs', { urls: ['*supabase.co*'] }, sessionId);
      const reopened = await cdp('Page.navigate', { url: campaignUrl }, sessionId);
      assert.equal(reopened.error || reopened.result?.errorText, undefined);
      try {
        await see("location.hostname === '127.0.0.1' && document.querySelector('.workspace')?.inert === false && !document.querySelector('.workspace')?.hidden", 'GM campaign did not reopen');
      } catch (error) {
        const status = await query(`({ route: location.pathname + location.search, view: document.body?.dataset.view,
          state: document.readyState, error: document.querySelector('#campaign-home-error')?.textContent })`);
        throw new Error(`${error.message}. ${JSON.stringify(status)}`);
      }
      await click('#scenes-open');
      await see("Array.from(document.querySelectorAll('#scene-choice option')).some(x=>x.textContent.includes('QA Import Map'))", 'Imported map did not persist after reload');
      await click('#characters-tab');
      await see("Array.from(document.querySelectorAll('#character-list [data-character-id]')).some(x=>x.innerText.includes('QA Import Ranger') && x.innerText.includes('GM only'))", 'Private imported sheet did not persist after reload');
      await click('#handouts-tab');
      await see(privateNote, 'Private imported note did not persist after reload');
      await click('#scenes-open');
      await click('#campaign-imports-open');
      await text('#campaign-inbox-status', 'No imports waiting.');
      console.log('Reopening preserved all three approved imports and their GM-only defaults; inbox was empty.');
    } finally {
      helper.stdin.end();
      helper.kill();
      helperLines.close();
      if (packagePath) await unlink(packagePath);
      await rm(fixtureDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
      if (/^[0-9a-f-]{36}$/i.test(inbox)) await rm(join(root, '.tablewild-inbox', inbox), { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
    }
  } finally {
    socket?.close();
    chrome?.kill();
    preview.kill();
    proxy.close();
    await delay(500);
    if (dirname(profile) === root) await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
