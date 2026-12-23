import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { serveCampaignInbox } from './campaign-inbox.js';
import { handler } from './supabase/functions/tablewild-tabletop/service.js';

const host = '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const localTabletop = process.env.TABLEWILD_LOCAL_TABLETOP === '1';
const rooms = new Map();
const handleTabletop = handler({
  async create(code, state) {
    const now = Date.now();
    for (const [key, row] of rooms) if (row.expires <= now) rooms.delete(key);
    if (rooms.size >= 100 || rooms.has(code)) throw new Error('Local room limit');
    rooms.set(code, { state, revision: 1, expires: now + 86400000 });
  },
  async read(code) {
    const row = rooms.get(code);
    if (row?.expires > Date.now()) return structuredClone(row);
  },
  async commit(code, revision, state) {
    if (rooms.get(code)?.revision !== revision) return false;
    if (state.players.length) rooms.set(code, { state, revision: revision + 1, expires: Date.now() + 86400000 });
    else rooms.delete(code);
    return true;
  },
}, async () => null);

async function serveTabletop(request, response) {
  const origin = 'http://' + host + ':' + server.address().port;
  if (request.headers.host !== new URL(origin).host
    || (request.headers.origin && request.headers.origin !== origin)) {
    response.writeHead(403).end();
    return;
  }
  try {
    const input = new Request(origin + '/local-tabletop', {
      method: request.method, headers: request.headers,
      ...(request.method === 'POST' && { body: Readable.toWeb(request), duplex: 'half' }),
    });
    const result = await handleTabletop(input);
    response.writeHead(result.status, Object.fromEntries(result.headers));
    if (result.body) await pipeline(Readable.fromWeb(result.body), response);
    else response.end();
  } catch {
    if (!response.headersSent) response.writeHead(503);
    response.end();
  }
}
function localBuildInfo() {
  const options = { cwd: new URL('.', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
  try {
    const frontendRevision = execFileSync('git', ['rev-parse', 'HEAD'], options).trim();
    const dirty = Boolean(execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], options).trim());
    return { frontendRevision, local: true, dirty };
  } catch {
    return { local: true };
  }
}
const files = {
  '/package.json': ['package.json', 'application/json'],
  '/src/version.js': ['src/version.js', 'text/javascript; charset=utf-8'],
  '/src/version.css': ['src/version.css', 'text/css; charset=utf-8'],
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/tabletop.html': ['tabletop.html', 'text/html; charset=utf-8'],
  '/src/dice-board.css': ['src/dice-board.css', 'text/css; charset=utf-8'],
  '/src/tabletop-rules.css': ['src/tabletop-rules.css', 'text/css; charset=utf-8'],
  '/src/tabletop-rules.js': ['src/tabletop-rules.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-war.js': ['src/tabletop-war.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-war.css': ['src/tabletop-war.css', 'text/css; charset=utf-8'],
  '/src/tabletop-chicken-foot.js': ['src/tabletop-chicken-foot.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-chicken-foot.css': ['src/tabletop-chicken-foot.css', 'text/css; charset=utf-8'],
  '/src/tabletop-purrgatory.js': ['src/tabletop-purrgatory.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-hand-and-foot.js': ['src/tabletop-hand-and-foot.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-purrgatory.css': ['src/tabletop-purrgatory.css', 'text/css; charset=utf-8'],
  '/src/tabletop-carpetball.js': ['src/tabletop-carpetball.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-carpetball.css': ['src/tabletop-carpetball.css', 'text/css; charset=utf-8'],
  '/src/tabletop-pool.js': ['src/tabletop-pool.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-pool.css': ['src/tabletop-pool.css', 'text/css; charset=utf-8'],
  '/src/tabletop-air-hockey.js': ['src/tabletop-air-hockey.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-air-hockey.css': ['src/tabletop-air-hockey.css', 'text/css; charset=utf-8'],
  '/supabase/functions/tablewild-tabletop/pool-table.js': ['supabase/functions/tablewild-tabletop/pool-table.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-hex-settlement.js': ['src/tabletop-hex-settlement.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-hex-settlement.css': ['src/tabletop-hex-settlement.css', 'text/css; charset=utf-8'],
  '/supabase/functions/tablewild-tabletop/hex-island.js': ['supabase/functions/tablewild-tabletop/hex-island.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-tabletop/purrgatory-cards.js': ['supabase/functions/tablewild-tabletop/purrgatory-cards.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop.css': ['src/tabletop.css', 'text/css; charset=utf-8'],
  '/src/tabletop-room.css': ['src/tabletop-room.css', 'text/css; charset=utf-8'],
  '/src/table-call.css': ['src/table-call.css', 'text/css; charset=utf-8'],
  '/src/tabletop-seats.js': ['src/tabletop-seats.js', 'text/javascript; charset=utf-8'],
  '/src/wildling.js': ['src/wildling.js', 'text/javascript; charset=utf-8'],
  '/src/wildling-editor.js': ['src/wildling-editor.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-tabletop/wildling-data.js': ['supabase/functions/tablewild-tabletop/wildling-data.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop.js': ['src/tabletop.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-games.js': ['src/tabletop-games.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-card-flight.js': ['src/tabletop-card-flight.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-more.js': ['src/tabletop-more.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-boards.js': ['src/tabletop-boards.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-party.js': ['src/tabletop-party.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-ink.js': ['src/tabletop-ink.js', 'text/javascript; charset=utf-8'],
  '/src/tabletop-api.js': ['src/tabletop-api.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-tabletop/catalog.js': ['supabase/functions/tablewild-tabletop/catalog.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-tabletop/world-map.js': ['supabase/functions/tablewild-tabletop/world-map.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-tabletop/conquest-rules.js': ['supabase/functions/tablewild-tabletop/conquest-rules.js', 'text/javascript; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/terms.html': ['terms.html', 'text/html; charset=utf-8'],
  '/privacy.html': ['privacy.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/home.css': ['home.css', 'text/css; charset=utf-8'],
  '/src/app.js': ['src/app.js', 'text/javascript; charset=utf-8'],
  '/src/install.js': ['src/install.js', 'text/javascript; charset=utf-8'],
  '/src/workspace-layout.js': ['src/workspace-layout.js', 'text/javascript; charset=utf-8'],
  '/src/chat.js': ['src/chat.js', 'text/javascript; charset=utf-8'],
  '/src/macros.js': ['src/macros.js', 'text/javascript; charset=utf-8'],
  '/src/table-call.js': ['src/table-call.js', 'text/javascript; charset=utf-8'],
  '/src/party-tools.js': ['src/party-tools.js', 'text/javascript; charset=utf-8'],
  '/src/token-conditions.js': ['src/token-conditions.js', 'text/javascript; charset=utf-8'],
  '/src/token-conditions.css': ['src/token-conditions.css', 'text/css; charset=utf-8'],
  '/src/friends.js': ['src/friends.js', 'text/javascript; charset=utf-8'],
  '/src/friends.css': ['src/friends.css', 'text/css; charset=utf-8'],
  '/src/account-api.js': ['src/account-api.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-accounts/terms-version.js': ['supabase/functions/tablewild-accounts/terms-version.js', 'text/javascript; charset=utf-8'],
  '/src/uvtt.js': ['src/uvtt.js', 'text/javascript; charset=utf-8'],
  '/src/scene-document.js': ['src/scene-document.js', 'text/javascript; charset=utf-8'],
  '/src/scene-import-dialog.js': ['src/scene-import-dialog.js', 'text/javascript; charset=utf-8'],
  '/src/session-plans.js': ['src/session-plans.js', 'text/javascript; charset=utf-8'],
  '/src/campaign-library.js': ['src/campaign-library.js', 'text/javascript; charset=utf-8'],
  '/src/campaign-assets.js': ['src/campaign-assets.js', 'text/javascript; charset=utf-8'],
  '/src/map-annotations.js': ['src/map-annotations.js', 'text/javascript; charset=utf-8'],
  '/src/scene-regions.js': ['src/scene-regions.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/chat-data.js': ['supabase/functions/tablewild-live/chat-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/call-data.js': ['supabase/functions/tablewild-live/call-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/conditions-data.js': ['supabase/functions/tablewild-live/conditions-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/combat-data.js': ['supabase/functions/tablewild-live/combat-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/dice-engine.js': ['supabase/functions/tablewild-live/dice-engine.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/library-data.js': ['supabase/functions/tablewild-live/library-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/annotations-data.js': ['supabase/functions/tablewild-live/annotations-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/regions-data.js': ['supabase/functions/tablewild-live/regions-data.js', 'text/javascript; charset=utf-8'],
  '/src/vision.js': ['src/vision.js', 'text/javascript; charset=utf-8'],
  '/src/jukebox.js': ['src/jukebox.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/jukebox-data.js': ['supabase/functions/tablewild-live/jukebox-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/scene-vision.js': ['supabase/functions/tablewild-live/scene-vision.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/scene-view.js': ['supabase/functions/tablewild-live/scene-view.js', 'text/javascript; charset=utf-8'],
  '/src/characters.js': ['src/characters.js', 'text/javascript; charset=utf-8'],
  '/src/sheet-actions.js': ['src/sheet-actions.js', 'text/javascript; charset=utf-8'],
  '/src/campaign-imports.js': ['src/campaign-imports.js', 'text/javascript; charset=utf-8'],
  '/src/campaign-search.js': ['src/campaign-search.js', 'text/javascript; charset=utf-8'],
  '/src/player-options.js': ['src/player-options.js', 'text/javascript; charset=utf-8'],
  '/src/live-map.js': ['src/live-map.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/character-data.js': ['supabase/functions/tablewild-live/character-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/action-data.js': ['supabase/functions/tablewild-live/action-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/sheet-actions.js': ['supabase/functions/tablewild-live/sheet-actions.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/handout-data.js': ['supabase/functions/tablewild-live/handout-data.js', 'text/javascript; charset=utf-8'],
  '/supabase/functions/tablewild-live/grid-shape.js': ['supabase/functions/tablewild-live/grid-shape.js', 'text/javascript; charset=utf-8'],
  '/src/character-pdf.js': ['src/character-pdf.js', 'text/javascript; charset=utf-8'],
  '/src/floating-windows.js': ['src/floating-windows.js', 'text/javascript; charset=utf-8'],
  '/src/live.js': ['src/live.js', 'text/javascript; charset=utf-8'],
  '/src/home.js': ['src/home.js', 'text/javascript; charset=utf-8'],
  '/src/board.js': ['src/board.js', 'text/javascript; charset=utf-8'],
  '/src/dice.js': ['src/dice.js', 'text/javascript; charset=utf-8'],
  '/src/dice-tray.js': ['src/dice-tray.js', 'text/javascript; charset=utf-8'],
  '/src/dice-collisions.js': ['src/dice-collisions.js', 'text/javascript; charset=utf-8'],
  '/src/dice-model.js': ['src/dice-model.js', 'text/javascript; charset=utf-8'],
  '/assets/dice/d4.glb': ['assets/dice/d4.glb', 'model/gltf-binary'],
  '/assets/dice/d6.glb': ['assets/dice/d6.glb', 'model/gltf-binary'],
  '/assets/dice/d8.glb': ['assets/dice/d8.glb', 'model/gltf-binary'],
  '/assets/dice/d10.glb': ['assets/dice/d10.glb', 'model/gltf-binary'],
  '/assets/dice/d12.glb': ['assets/dice/d12.glb', 'model/gltf-binary'],
  '/assets/dice/d20.glb': ['assets/dice/d20.glb', 'model/gltf-binary'],
  '/assets/dice/d10-tens.glb': ['assets/dice/d10-tens.glb', 'model/gltf-binary'],
  '/assets/dice/d10-ones.glb': ['assets/dice/d10-ones.glb', 'model/gltf-binary'],
  '/src/handout-data.js': ['src/handout-data.js', 'text/javascript; charset=utf-8'],
  '/src/handouts.js': ['src/handouts.js', 'text/javascript; charset=utf-8'],
  '/src/storage.js': ['src/storage.js', 'text/javascript; charset=utf-8'],
  '/assets/ashenwatch.webp': ['assets/ashenwatch.webp', 'image/webp'],
  '/assets/ashenwatch-low.webp': ['assets/ashenwatch-low.webp', 'image/webp'],
  '/vendor/qrcode/qrcode.js': ['vendor/qrcode/qrcode.js', 'text/javascript; charset=utf-8'],
  '/assets/tablewild-180.png': ['assets/tablewild-180.png', 'image/png'],
  '/assets/tablewild-192.png': ['assets/tablewild-192.png', 'image/png'],
  '/assets/tablewild-512.png': ['assets/tablewild-512.png', 'image/png'],
  '/vendor/pdfjs/pdf.min.mjs': ['vendor/pdfjs/pdf.min.mjs', 'text/javascript; charset=utf-8'],
  '/vendor/pdfjs/pdf.worker.min.mjs': ['vendor/pdfjs/pdf.worker.min.mjs', 'text/javascript; charset=utf-8'],
  '/vendor/pdfjs/LICENSE': ['vendor/pdfjs/LICENSE', 'text/plain; charset=utf-8'],
};

const server = createServer(async (request, response) => {
  if (localTabletop && request.url.split('?', 1)[0] === '/local-tabletop') {
    await serveTabletop(request, response);
    return;
  }
  if (request.url.split('?', 1)[0] === '/campaign-helper') {
    await serveCampaignInbox(request, response, new URL(request.url, 'http://localhost'));
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const route = request.url.split('?', 1)[0];
  if (route === '/build-info.json') {
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(request.method === 'HEAD' ? undefined : JSON.stringify(localBuildInfo()));
    return;
  }
  if (!Object.hasOwn(files, route)) {
    response.writeHead(404).end();
    return;
  }
  const [file, contentType] = files[route];
  try {
    const content = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, {
      'Cache-Control': 'no-cache',
      'Content-Type': contentType,
      'Content-Length': content.length,
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch {
    response.writeHead(500).end('The tabletop file could not be read.');
  }
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${port} is already in use. Set PORT and start the tabletop again.`
    : error.message);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  console.log(`Tablewild is running at http://${host}:${server.address().port}/`);
});
