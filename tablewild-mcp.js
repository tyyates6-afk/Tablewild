import { createInterface } from 'node:readline';
import { createImportPackage, listCampaignInventory, stageImport } from './campaign-inbox.js';

const versions = new Set(['2025-03-26', '2025-06-18', '2025-11-25']);
const importProperties = {
  kind: { type: 'string', enum: ['map', 'note', 'handout', 'sheet'] },
  title: { type: 'string', maxLength: 80 },
  path: { type: 'string', description: 'Path to a local file chosen by the user. Required for a map or a sheet. Supports map images and Universal VTT, handout images/PDF/text, and character PDF/JSON.' },
  text: { type: 'string', maxLength: 12000, description: 'Optional note or handout text' },
};
const stageTool = {
  name: 'stage_campaign_import',
  description: 'Stage an approved local map, note, handout, or character sheet for a Tablewild GM. Ask for the campaign inbox code and use only files the user selected for import. The GM reviews and applies the staged item in Tablewild.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['inbox', 'kind', 'title'], properties: {
    inbox: { type: 'string', description: 'Code from Tablewild GM → Campaign imports' },
    ...importProperties,
  } },
  annotations: { title: 'Stage a campaign import', idempotentHint: false, readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};
const packageTool = {
  name: 'create_campaign_import_package',
  description: 'Create a local .tablewild-import file for a Tablewild GM to review in Scenes → Campaign imports → Open import package. Works with GitHub Pages and does not require an inbox code or a local web server. Use only files the user selected for import.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['kind', 'title'], properties: importProperties },
  annotations: { title: 'Create a campaign import package', idempotentHint: false, readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};
const inventoryTool = {
  name: 'list_campaign_inventory',
  description: 'Read only the title inventory a Tablewild GM explicitly shared for this inbox. Returns null when sharing is off. Contains campaign and item titles, kinds, and optional folder names only; never reads campaign files or item contents.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['inbox'], properties: {
    inbox: { type: 'string', description: 'Code from Tablewild GM → Campaign imports' },
  } },
  annotations: { title: 'Read approved campaign titles', idempotentHint: true, readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

let initialized = false;
const lines = createInterface({ input: process.stdin, terminal: false });
function send(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...result }) + '\n'); }
const reply = (value, isError = false) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }], ...(isError && { isError }) });

for await (const line of lines) {
  if (!line.trim()) continue;
  let request;
  try { request = JSON.parse(line); }
  catch { send(null, { error: { code: -32700, message: 'Parse error' } }); continue; }
  if (request?.jsonrpc !== '2.0' || typeof request.method !== 'string') {
    send(request?.id ?? null, { error: { code: -32600, message: 'Invalid request' } });
    continue;
  }
  const { id, method, params } = request;
  if (method === 'notifications/initialized') { initialized = true; continue; }
  if (id === undefined) continue;
  if (method === 'initialize') {
    send(id, { result: { protocolVersion: versions.has(params?.protocolVersion) ? params.protocolVersion : '2025-11-25',
      capabilities: { tools: {} }, serverInfo: { name: 'tablewild-campaign-helper', version: '1.0.0' } } });
  } else if (method === 'ping') send(id, { result: {} });
  else if (initialized && method === 'tools/list') send(id, { result: { tools: [stageTool, inventoryTool, packageTool] } });
  else if (initialized && method === 'tools/call' && params?.name === inventoryTool.name) {
    try { send(id, { result: reply(await listCampaignInventory(params.arguments ?? {})) }); }
    catch (error) { send(id, { result: reply(error.message, true) }); }
  }
  else if (initialized && method === 'tools/call' && params?.name === stageTool.name) {
    try { send(id, { result: reply(await stageImport(params.arguments ?? {})) }); }
    catch (error) { send(id, { result: reply(error.code ? 'The selected file could not be staged.' : error.message, true) }); }
  } else if (initialized && method === 'tools/call' && params?.name === packageTool.name) {
    try { send(id, { result: reply(await createImportPackage(params.arguments ?? {})) }); }
    catch (error) { send(id, { result: reply(error.code ? 'The import package could not be created. Check that the selected file is accessible.' : error.message, true) }); }
  } else send(id, { error: { code: -32601, message: 'Method unavailable' } });
}
