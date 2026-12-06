import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readdir, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { serveCampaignInbox, listCampaignInventory } from './campaign-inbox.js';

const inbox = randomUUID(), otherInbox = randomUUID();
const directory = resolve('.tablewild-inbox', inbox);
const server = createServer((req, res) => serveCampaignInbox(req, res, new URL(req.url, 'http://localhost')));
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const endpoint = base + '/campaign-helper?inventory=1';
async function request(method = 'GET', body, headers = {}) {
  const response = await fetch(endpoint, { method, headers: { 'x-tablewild-inbox': inbox, ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers }, ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
async function mcp() {
  const child = spawn(process.execPath, ['tablewild-mcp.js'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let output = '', error = '';
  child.stdout.on('data', c => output += c);
  child.stderr.on('data', c => error += c);
  child.stdin.end([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_campaign_inventory', arguments: { inbox } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_campaign_inventory', arguments: { inbox: otherInbox } } },
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_campaign_inventory', arguments: { inbox, path: 'unapproved' } } },
  ].map(JSON.stringify).join('\n') + '\n');
  await new Promise((done, fail) => { child.on('error', fail); child.on('exit', code => code === 0 ? done() : fail(new Error(error))); });
  return output.trim().split('\n').map(JSON.parse);
}
try {
  assert.deepEqual((await request()).body, { inventory: null });
  const approved = { title: 'Approved campaign', items: [{ kind: 'scene', title: 'Hall', folder: 'Academy' }, { kind: 'note', title: 'First session' }] };
  assert.equal((await request('PUT', approved, { Origin: 'https://evil.test' })).status, 403);
  assert.equal((await request('PUT', approved, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await request('PUT', { ...approved, secret: 'no' })).status, 400);
  assert.equal((await request('PUT', { title: 'Bad\ntitle', items: [] })).status, 400);
  assert.equal((await request('PUT', { title: 'Bad', items: [{ kind: 'note', title: 'Valid', contents: 'no' }] })).status, 400);
  assert.equal((await request('PUT', { title: 'Bad', items: Array.from({ length: 1001 }, () => ({ kind: 'note', title: 'N' })) })).status, 400);
  assert.equal((await request('PUT', '{')).status, 400);
  assert.equal((await request('PUT', approved, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await request('PUT', ' '.repeat(512 * 1024 + 1))).status, 413);
  assert.equal((await request('PUT', approved, { Origin: base })).status, 200);
  assert.deepEqual((await request()).body, { inventory: approved });
  assert.deepEqual(await listCampaignInventory({ inbox: otherInbox }), { inventory: null });
  const replies = await mcp();
  assert.equal(replies.find(x => x.id === 2).result.tools.find(x => x.name === 'list_campaign_inventory').annotations.readOnlyHint, true);
  assert.deepEqual(JSON.parse(replies.find(x => x.id === 3).result.content[0].text), { inventory: approved });
  assert.deepEqual(JSON.parse(replies.find(x => x.id === 4).result.content[0].text), { inventory: null });
  assert.equal(replies.find(x => x.id === 5).result.isError, true);
  await Promise.all(Array.from({ length: 8 }, (_, i) => request('PUT', { title: 'Version ' + i, items: [] })));
  assert.equal((await request()).status, 200);
  assert.deepEqual(await readdir(directory), ['inventory.json']);
  assert.equal((await request('DELETE')).status, 200);
  assert.deepEqual(await listCampaignInventory({ inbox }), { inventory: null });
  assert.equal((await request('DELETE')).status, 200);
  console.log('Passed HTTP/MCP: default-off, explicit titles only, strict schema/text/item/body limits, origin denial, same-origin save, UUID isolation, read-only MCP, atomic concurrent writes, no temporary leftovers, revocation.');
} finally {
  await request('DELETE').catch(() => {});
  await new Promise(done => server.close(done));
  await rmdir(directory).catch(error => { if (error.code !== 'ENOENT') throw error; });
}
