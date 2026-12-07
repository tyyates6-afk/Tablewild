import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./.tablewild-inbox/', import.meta.url));
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const imageTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif' };
const mapTypes = { ...imageTypes, '.uvtt': 'application/json', '.dd2vtt': 'application/json', '.df2vtt': 'application/json' };
const types = { map: mapTypes, note: { '.md': 'text/plain', '.txt': 'text/plain' },
  handout: { ...imageTypes, '.md': 'text/plain', '.txt': 'text/plain', '.pdf': 'application/pdf' }, sheet: { '.json': 'application/json', '.pdf': 'application/pdf' } };
const limits = { map: 48 * 1024 * 1024, note: 48 * 1024, handout: 8 * 1024 * 1024, sheet: 25 * 1024 * 1024 };
const inventoryLimit = 512 * 1024;
const inventoryKinds = new Set(['scene', 'map', 'note', 'handout', 'sheet', 'character', 'folder']);

function inventoryError(status, message) { return Object.assign(new Error(message), { status }); }

function inventoryText(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 160 || /[\u0000-\u001f\u007f-\u009f]/.test(value)) {
    throw inventoryError(400, 'Use titles and folder names of 1 to 160 characters without control characters.');
  }
  return value.trim();
}

function inventoryFields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) {
    throw inventoryError(400, 'Share only the inventory title and item titles, kinds, and optional folder names.');
  }
}

function checkedInventory(value) {
  inventoryFields(value, ['title', 'items']);
  if (!Array.isArray(value.items) || value.items.length > 1000) throw inventoryError(400, 'Share up to 1,000 inventory items.');
  return { title: inventoryText(value.title), items: value.items.map((item) => {
    inventoryFields(item, ['kind', 'title', 'folder']);
    if (!inventoryKinds.has(item.kind)) throw inventoryError(400, 'Choose a supported inventory item kind.');
    return { kind: item.kind, title: inventoryText(item.title), ...(item.folder !== undefined && { folder: inventoryText(item.folder) }) };
  }) };
}

async function inventoryBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) throw inventoryError(415, 'Send a JSON title inventory.');
  if (Number(request.headers['content-length']) > inventoryLimit) {
    request.resume();
    throw inventoryError(413, 'The title inventory is too large.');
  }
  const text = await new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const cleanup = () => { request.off('data', data); request.off('end', end); request.off('error', fail); request.off('aborted', aborted); };
    const fail = (error) => { cleanup(); reject(error); };
    const aborted = () => fail(inventoryError(400, 'The inventory upload was interrupted.'));
    const data = (chunk) => {
      size += chunk.length;
      if (size > inventoryLimit) { cleanup(); request.resume(); reject(inventoryError(413, 'The title inventory is too large.')); }
      else chunks.push(chunk);
    };
    const end = () => { cleanup(); resolve(Buffer.concat(chunks).toString('utf8')); };
    request.on('data', data); request.once('end', end); request.once('error', fail); request.once('aborted', aborted);
  });
  try { return JSON.parse(text); }
  catch { throw inventoryError(400, 'Send a valid JSON title inventory.'); }
}

export async function listCampaignInventory({ inbox, ...extra }) {
  if (Object.keys(extra).length) throw inventoryError(400, 'Provide only the campaign inbox code.');
  const directory = join(root, checkedId(inbox));
  let reader;
  try {
    reader = await open(join(directory, 'inventory.json'), 'r');
    const info = await reader.stat();
    if (!info.isFile() || info.size > inventoryLimit) throw new Error('Invalid inventory file.');
    return { inventory: checkedInventory(JSON.parse(await reader.readFile('utf8'))) };
  } catch (error) {
    if (error.code === 'ENOENT') return { inventory: null };
    throw new Error('The approved campaign inventory is unavailable.');
  } finally { await reader?.close(); }
}

async function saveInventory(directory, inventory) {
  const text = JSON.stringify(inventory);
  if (Buffer.byteLength(text) > inventoryLimit) throw inventoryError(413, 'The title inventory is too large.');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, 'inventory-' + randomUUID() + '.tmp');
  try {
    await writeFile(temporary, text, { flag: 'wx', mode: 0o600 });
    await rename(temporary, join(directory, 'inventory.json'));
  } finally { await unlink(temporary).catch((error) => { if (error.code !== 'ENOENT') throw error; }); }
}

function checkedId(value) {
  if (typeof value !== 'string' || !idPattern.test(value)) throw new Error('Use the campaign inbox code from Tablewild.');
  return value.toLowerCase();
}

async function metadata(directory) {
  return JSON.parse(await readFile(join(directory, 'entry.json'), 'utf8'));
}

async function list(directory) {
  const ids = await readdir(directory).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  const rows = await Promise.all(ids.filter((id) => idPattern.test(id)).map((id) =>
    metadata(join(directory, id)).catch((error) => { if (error.code !== 'ENOENT') throw error; return null; })));
  return rows.filter(Boolean).sort((a, b) => a.createdAt - b.createdAt);
}

async function prepareImport({ kind, title, path, text = '' }) {
  if (!Object.hasOwn(types, kind) || typeof title !== 'string' || !title.trim() || title.trim().length > 80
    || typeof text !== 'string' || text.length > 12000 || path != null && typeof path !== 'string') {
    throw new Error('Choose a valid import type and title. Keep notes to 12,000 characters.');
  }
  if (!path && (kind === 'map' || kind === 'sheet' || !text.trim())) throw new Error('Provide a file or note text for this import.');
  let file;
  if (path) {
    const name = basename(path);
    const type = types[kind][extname(name).toLowerCase()];
    if (!type) throw new Error('That file format is unsupported for this import type.');
    const reader = await open(path, 'r');
    try {
      const info = await reader.stat();
      if (!info.isFile() || info.size > limits[kind]) throw new Error('Choose a smaller regular file.');
      file = { name, type, bytes: await reader.readFile() };
      if (file.bytes.length > limits[kind]) throw new Error('Choose a smaller file.');
    } finally { await reader.close(); }
  }
  const entry = { id: randomUUID(), kind, title: title.trim(), text: text.trim(), createdAt: Date.now(),
    ...(file && { file: { name: file.name, type: file.type } }) };
  return { entry, file };
}

export async function stageImport({ inbox, ...input }) {
  const directory = join(root, checkedId(inbox));
  const { entry, file } = await prepareImport(input);
  if ((await list(directory)).length >= 24) throw new Error('Review the pending imports before staging more.');
  const target = join(directory, entry.id);
  await mkdir(target, { recursive: true });
  if (file) await writeFile(join(target, 'asset'), file.bytes, { flag: 'wx' });
  await writeFile(join(target, 'entry.json'), JSON.stringify(entry), { flag: 'wx' });
  return { id: entry.id, kind: entry.kind, title: entry.title, queued: true };
}

export async function createImportPackage(input) {
  const { entry, file } = await prepareImport(input);
  if (file && (!file.bytes.length || file.name.length > 255)) throw new Error('Choose a nonempty file with a shorter name.');
  const directory = join(root, 'packages');
  const packagePath = join(directory, `${entry.id}.tablewild-import`);
  const temporary = join(directory, `${entry.id}.tmp`);
  const data = { format: 'tablewild-campaign-import', version: 1, entry,
    ...(file && { asset: file.bytes.toString('base64') }) };

  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await writeFile(temporary, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    await rename(temporary, packagePath);
  } finally { await unlink(temporary).catch((error) => { if (error.code !== 'ENOENT') throw error; }); }
  return { id: entry.id, kind: entry.kind, title: entry.title, packagePath };
}

export async function serveCampaignInbox(request, response, url) {
  const send = (code, body) => response.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
  if (!/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(request.headers.host ?? '') || request.headers['sec-fetch-site'] === 'cross-site') {
    send(403, { error: 'Open the local Tablewild site.' });
    return;
  }
  if (request.headers.origin) {
    let sameOrigin = false;
    try {
      const origin = new URL(request.headers.origin);
      sameOrigin = ['http:', 'https:'].includes(origin.protocol) && origin.host.toLowerCase() === request.headers.host.toLowerCase()
        && origin.origin === request.headers.origin;
    } catch { /* Invalid origins fail closed. */ }
    if (!sameOrigin) { send(403, { error: 'Open the local Tablewild site.' }); return; }
  }
  try {
    const inbox = request.headers['x-tablewild-inbox'];
    const directory = join(root, checkedId(inbox));
    if (url.searchParams.get('inventory') === '1') {
      if (url.searchParams.has('item')) throw inventoryError(400, 'Choose either an import or the campaign inventory.');
      if (request.method === 'GET') { send(200, await listCampaignInventory({ inbox })); return; }
      if (request.method === 'PUT') {
        const inventory = checkedInventory(await inventoryBody(request));
        await saveInventory(directory, inventory);
        send(200, { inventory }); return;
      }
      if (request.method === 'DELETE') {
        await unlink(join(directory, 'inventory.json')).catch((error) => { if (error.code !== 'ENOENT') throw error; });
        send(200, { removed: true }); return;
      }
      send(405, { error: 'Unsupported inventory operation.' }); return;
    }
    const item = url.searchParams.get('item');
    if (!item && request.method === 'GET') { send(200, { entries: await list(directory) }); return; }
    const target = join(directory, checkedId(item));
    if (request.method === 'DELETE') {
      await unlink(join(target, 'entry.json')).catch((error) => { if (error.code !== 'ENOENT') throw error; });
      await unlink(join(target, 'asset')).catch((error) => { if (error.code !== 'ENOENT') throw error; });
      await rmdir(target).catch((error) => { if (error.code !== 'ENOENT') throw error; });
      send(200, { removed: true });
    } else if (request.method === 'GET') {
      const entry = await metadata(target);
      if (!entry.file) { send(404, { error: 'This import does not have a file.' }); return; }
      const bytes = await readFile(join(target, 'asset'));
      response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Length': bytes.length,
        'X-Content-Type-Options': 'nosniff' }).end(bytes);
    } else send(405, { error: 'Unsupported inbox operation.' });
  } catch (error) {
    if (url.searchParams.get('inventory') === '1') {
      send(error.status ?? (!idPattern.test(request.headers['x-tablewild-inbox'] ?? '') ? 400 : 500),
        { error: error.status ? error.message : 'The campaign inventory was unavailable.' });
      return;
    }
    if (!idPattern.test(request.headers['x-tablewild-inbox'] ?? '') || !idPattern.test(url.searchParams.get('item') ?? '')) {
      send(400, { error: 'Choose a valid campaign inbox and import.' });
    } else send(error.code === 'ENOENT' ? 404 : 500, { error: 'This import was unavailable.' });
  }
}
