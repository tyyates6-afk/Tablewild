export const libraryByteLimit = 512 * 1024;
export const libraryLimits = { records: 250, tables: 100, entriesPerTable: 100, fieldText: 6000 };
const idPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const types = new Set(['character', 'item', 'spell', 'npc', 'note']);

export const defaultLibrary = {
  records: [
    { id: 'a1000000-0000-4000-8000-000000000001', type: 'item', name: 'Weathered brass compass', description: 'Its needle trembles near strong magic.', tags: ['curio'], system: {} },
    { id: 'a1000000-0000-4000-8000-000000000002', type: 'spell', name: 'Lantern mote', description: 'A mote of light follows a creature for a short while.', tags: ['utility'], system: {} },
    { id: 'a1000000-0000-4000-8000-000000000003', type: 'npc', name: 'Mira Fen', description: 'A practical courier who remembers every road and every debt.', tags: ['npc'], system: {} },
  ],
  tables: [
    { id: 'a2000000-0000-4000-8000-000000000001', name: 'Roadside complication', description: 'A quick travel prompt.', entries: [
      { id: 'a2100000-0000-4000-8000-000000000001', text: 'A broken wagon blocks the road; its owner is nowhere in sight.', weight: 2 },
      { id: 'a2100000-0000-4000-8000-000000000002', text: 'A traveler offers a useful warning in exchange for a small favor.', weight: 2 },
      { id: 'a2100000-0000-4000-8000-000000000003', text: 'Fresh tracks leave the road and vanish at a stream.', weight: 1 },
      { id: 'a2100000-0000-4000-8000-000000000004', text: 'The weather shifts suddenly, revealing an unexpected landmark.', weight: 1 },
    ] },
  ],
};

const textField = (v, max, label, required = false) => {
  if (typeof v !== 'string' || v.length > max || (required && !v.trim())) throw new Error(`Library ${label} is invalid.`);
  return v.trim();
};
function parseRecord(raw) {
  const r = raw ?? {};
  if (typeof r.id !== 'string' || !idPattern.test(r.id) || !types.has(r.type)) throw new Error('Library record is invalid.');
  const system = r.system ?? {};
  if (!system || typeof system !== 'object' || Array.isArray(system) || Object.keys(system).length > 40) throw new Error('Library record data is invalid.');
  const cleanSystem = {};
  for (const [key, value] of Object.entries(system)) {
    if (!/^[\w.-]{1,50}$/.test(key) || !['string', 'number', 'boolean'].includes(typeof value)
      || (typeof value === 'string' && value.length > 1000) || (typeof value === 'number' && !Number.isFinite(value))) throw new Error('Library record data is invalid.');
    cleanSystem[key] = value;
  }
  if (!Array.isArray(r.tags) || r.tags.length > 20 || r.tags.some((tag) => typeof tag !== 'string' || tag.length > 40)) throw new Error('Library tags are invalid.');
  const record = { id: r.id, type: r.type, name: textField(r.name, 120, 'name', true), description: textField(r.description ?? '', libraryLimits.fieldText, 'description'), tags: r.tags.map((t) => t.trim()), system: cleanSystem };
  if (r.sheet !== undefined) {
    if (!['character', 'npc'].includes(r.type)) throw new Error('Only character and NPC records can contain a sheet.');
    record.sheet = parseCharacter({ id: r.id, ownerId: null, fields: r.sheet }).fields;
    record.name = record.sheet.name;
  }
  return record;
}
function parseTable(raw) {
  const t = raw ?? {};
  if (typeof t.id !== 'string' || !idPattern.test(t.id) || !Array.isArray(t.entries) || !t.entries.length || t.entries.length > libraryLimits.entriesPerTable) throw new Error('Rollable table is invalid.');
  const entries = t.entries.map((e) => {
    if (typeof e?.id !== 'string' || !idPattern.test(e.id) || !Number.isSafeInteger(e.weight) || e.weight < 1 || e.weight > 10000) throw new Error('Rollable table entry is invalid.');
    return { id: e.id, text: textField(e.text, 1000, 'entry text', true), weight: e.weight };
  });
  if (new Set(entries.map((e) => e.id)).size !== entries.length) throw new Error('Rollable table has duplicate entries.');
  if (entries.reduce((n, e) => n + e.weight, 0) > 100000) throw new Error('Rollable table weights are too large.');
  return { id: t.id, name: textField(t.name, 120, 'table name', true), description: textField(t.description ?? '', 500, 'table description'), entries };
}
export function parseLibrary(value) {
  const lib = value ?? {};
  if (!Array.isArray(lib.records) || lib.records.length > libraryLimits.records || !Array.isArray(lib.tables) || lib.tables.length > libraryLimits.tables) throw new Error('Campaign library is too large or invalid.');
  const records = lib.records.map(parseRecord), tables = lib.tables.map(parseTable);
  const ids = [...records, ...tables].map((x) => x.id);
  if (new Set(ids).size !== ids.length) throw new Error('Campaign library contains duplicate IDs.');
  const clean = { records, tables };
  if (new TextEncoder().encode(JSON.stringify(clean)).length > libraryByteLimit) throw new Error('Campaign library exceeds its storage limit.');
  return clean;
}
import { parseCharacter } from './character-data.js';
