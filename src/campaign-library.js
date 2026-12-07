import { defaultLibrary as starterLibrary, parseLibrary } from '../supabase/functions/tablewild-live/library-data.js';
import { parseCharacter } from '../supabase/functions/tablewild-live/character-data.js';

export { parseLibrary };
export const defaultLibrary = parseLibrary(starterLibrary);

function node(tag, text, className = '') {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function randomBelow(max, cryptoSource = globalThis.crypto) {
  if (!Number.isSafeInteger(max) || max < 1) throw new Error('Random range is invalid.');
  const limit = Math.floor(0x100000000 / max) * max;
  const sample = new Uint32Array(1);
  do { cryptoSource.getRandomValues(sample); } while (sample[0] >= limit);
  return sample[0] % max;
}

export function rollTable(table, cryptoSource = globalThis.crypto) {
  const totalWeight = table.entries.reduce((sum, entry) => sum + entry.weight, 0);
  const ticket = randomBelow(totalWeight, cryptoSource);
  let remaining = ticket;
  const entry = table.entries.find((candidate) => (remaining -= candidate.weight) < 0);
  return { tableId: table.id, tableName: table.name, entryId: entry.id, text: entry.text, roll: ticket + 1, totalWeight };
}

export function exportLibraryPack(library) {
  return JSON.stringify({ format: 'tablewild-library', version: 1, library: parseLibrary(library) }, null, 2);
}

export function importLibraryPack(serialized) {
  if (typeof serialized !== 'string' || serialized.length > 700000) throw new Error('Pack file is too large.');
  const pack = JSON.parse(serialized);
  if (pack?.format !== 'tablewild-library' || pack.version !== 1) throw new Error('This is not a supported Tablewild library pack.');
  return parseLibrary(pack.library);
}

function mergePack(current, incoming) {
  const next = structuredClone(current);
  const used = new Set([...next.records, ...next.tables].map((x) => x.id));
  const addUnique = (item, list, kind) => {
    const copy = structuredClone(item);
    if (used.has(copy.id)) {
      const existing = list.find((x) => x.id === copy.id);
      if (JSON.stringify(existing) === JSON.stringify(copy)) return;
      copy.id = crypto.randomUUID();
      if (kind === 'table') for (const entry of copy.entries) entry.id = crypto.randomUUID();
      else if (copy.sheet) copy.sheet = { ...copy.sheet };
    }
    used.add(copy.id);
    list.push(copy);
  };
  for (const record of incoming.records) addUnique(record, next.records, 'record');
  for (const table of incoming.tables) addUnique(table, next.tables, 'table');
  return next;
}

export function createLibraryPanel(container, { library = defaultLibrary, characters = [], onChange = () => {}, onRoll = () => {}, onImportCharacter = () => {}, onCaptureCharacter = () => {} } = {}) {
  let data = parseLibrary(library);
  let roster = characters;
  let lastResult = null;
  const filter = node('input');
  filter.type = 'search';
  filter.placeholder = 'Filter records and tables…';
  filter.setAttribute('aria-label', 'Filter records and tables');
  const toolbar = node('div', undefined, 'library-toolbar');
  const status = node('p', '', 'campaign-library-status');
  status.setAttribute('aria-live', 'polite');

  function directory(title, createLabel) {
    const section = node('details', undefined, 'library-directory');
    const summary = node('summary', title);
    const count = node('span', '', 'library-directory-count');
    const body = node('div', undefined, 'library-directory-body');
    const rows = node('ul', undefined, 'library-directory-rows');
    const empty = node('p', '', 'field-help');
    const actions = node('div', undefined, 'library-entry-actions');
    const add = node('button', createLabel, 'button compact');
    add.type = 'button';
    actions.append(add);
    summary.append(count);
    body.append(actions, rows, empty);
    section.append(summary, body);
    section.open = true;
    return { section, count, rows, empty, actions, add };
  }

  const records = directory('Compendium', 'Add record');
  const tables = directory('Roll tables', 'New table');
  const exportButton = node('button', 'Export pack', 'button compact'); exportButton.type = 'button';
  const importButton = node('button', 'Import pack', 'button compact'); importButton.type = 'button';
  const file = node('input'); file.type = 'file'; file.accept = 'application/json,.json'; file.hidden = true;
  const captureSelect = node('select'); captureSelect.setAttribute('aria-label', 'Character to capture');
  const sendChat = node('button', 'Send roll to chat', 'button compact'); sendChat.type = 'button'; sendChat.hidden = true;
  records.actions.append(captureSelect);
  toolbar.append(filter, importButton, exportButton, file);
  const result = node('div', undefined, 'library-result');
  result.append(status, sendChat);
  container.replaceChildren(toolbar, result, records.section, tables.section);

  function applyFilter() {
    const terms = filter.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    for (const group of [records, tables]) {
      let visible = 0;
      for (const row of group.rows.children) {
        row.hidden = !terms.every((word) => row.dataset.search.includes(word));
        if (!row.hidden) visible++;
      }
      group.count.textContent = String(visible);
      group.empty.textContent = terms.length ? 'No matches.' : 'Nothing saved here yet.';
      group.empty.hidden = visible > 0;
    }
  }

  function entryRow(id, title, type, description, search, expanded) {
    const row = node('li', undefined, 'library-entry');
    row.dataset.search = search.toLocaleLowerCase();
    const details = node('details');
    details.dataset.entryId = id;
    details.open = expanded.has(id);
    const summary = node('summary');
    summary.append(node('strong', title), node('small', type, 'library-entry-type'));
    const body = node('div', undefined, 'library-entry-body');
    const actions = node('div', undefined, 'library-entry-actions');
    if (description) body.append(node('p', description));
    body.append(actions);
    details.append(summary, body);
    row.append(details);
    return { row, actions };
  }

  const commit = (next) => { const clean = parseLibrary(next); onChange(clean); data = clean; render(); };
  function render() {
    const expanded = new Set([...container.querySelectorAll('details[data-entry-id][open]')].map(({ dataset }) => dataset.entryId));
    records.rows.replaceChildren(); tables.rows.replaceChildren(); captureSelect.replaceChildren();
    captureSelect.append(new Option('Capture character…', ''));
    for (const character of roster) {
      const name = character.fields?.name || character.name || 'Unnamed character';
      captureSelect.append(new Option(name, character.id));
    }
    for (const record of data.records) {
      const label = record.type === 'npc' ? 'NPC' : record.type;
      const { row, actions } = entryRow(record.id, record.name, label, record.description,
        [record.name, record.type, ...record.tags].join(' '), expanded);
      const use = node('button', 'Use record', 'button compact'); use.type = 'button';
      use.hidden = !['character', 'npc'].includes(record.type);
      use.addEventListener('click', async () => { try { await onImportCharacter(record); } catch (error) { status.textContent = error.message || 'Could not use this record.'; } });
      const remove = node('button', 'Remove', 'button compact'); remove.type = 'button';
      remove.addEventListener('click', () => { try { commit({ ...data, records: data.records.filter((x) => x.id !== record.id) }); } catch (error) { status.textContent = error.message; } });
      actions.append(use, remove);
      records.rows.append(row);
    }
    for (const table of data.tables) {
      const entryCount = `${table.entries.length} ${table.entries.length === 1 ? 'entry' : 'entries'}`;
      const { row, actions } = entryRow(table.id, table.name, entryCount, table.description, table.name, expanded);
      row.classList.add('library-entry-roll');
      const roll = node('button', 'Roll', 'button compact'); roll.type = 'button';
      roll.setAttribute('aria-label', `Roll ${table.name}`);
      roll.addEventListener('click', () => { try { lastResult = rollTable(table); status.textContent = `${lastResult.tableName} (${lastResult.roll}/${lastResult.totalWeight}): ${lastResult.text}`; sendChat.hidden = false; } catch (error) { status.textContent = error.message; } });
      const edit = node('button', 'Edit', 'button compact'); edit.type = 'button';
      edit.addEventListener('click', () => {
        const name = globalThis.prompt('Table name', table.name); if (name === null) return;
        const raw = globalThis.prompt('Entries, one per line. Prefix with weight* to set a weight.', table.entries.map((e) => `${e.weight}*${e.text}`).join('\n')); if (raw === null) return;
        const entries = raw.split(/\r?\n/).map((line) => { const m = line.match(/^\s*(\d+)\s*\*\s*(.+)$/); return { id: crypto.randomUUID(), weight: m ? Number(m[1]) : 1, text: m ? m[2].trim() : line.trim() }; }).filter((e) => e.text);
        try { commit({ ...data, tables: data.tables.map((t) => t.id === table.id ? { ...t, name, entries } : t) }); } catch (error) { status.textContent = error.message; }
      });
      const remove = node('button', 'Remove', 'button compact'); remove.type = 'button';
      remove.addEventListener('click', () => { try { commit({ ...data, tables: data.tables.filter((x) => x.id !== table.id) }); } catch (error) { status.textContent = error.message; } });
      actions.append(edit, remove);
      row.append(roll);
      tables.rows.append(row);
    }
    applyFilter();
  }
  filter.addEventListener('input', applyFilter);
  records.add.addEventListener('click', () => {
    const name = globalThis.prompt('Record name'); if (!name?.trim()) return;
    const type = globalThis.prompt('Type: character, item, spell, npc, or note', 'item'); if (!type) return;
    const description = globalThis.prompt('Description', '') ?? '';
    try { commit({ ...data, records: [...data.records, { id: crypto.randomUUID(), type, name, description, tags: [], system: {} }] }); }
    catch (error) { status.textContent = error.message; }
  });
  tables.add.addEventListener('click', () => {
    const name = globalThis.prompt('Table name'); if (!name?.trim()) return;
    const content = globalThis.prompt('Enter one result per line'); if (!content?.trim()) return;
    try { commit({ ...data, tables: [...data.tables, { id: crypto.randomUUID(), name, description: '', entries: content.split(/\r?\n/).filter((x) => x.trim()).map((text) => ({ id: crypto.randomUUID(), text: text.trim(), weight: 1 })) }] }); }
    catch (error) { status.textContent = error.message; }
  });
  captureSelect.addEventListener('change', async () => {
    const id = captureSelect.value; captureSelect.value = '';
    if (!id) return;
    try {
      const captured = await onCaptureCharacter(id);
      const character = captured && parseCharacter({ id: captured.id, ownerId: null, fields: captured.fields });
      if (character?.fields?.name) {
        commit({ ...data, records: [...data.records, { id: character.id, type: 'character', name: character.fields.name, description: '', tags: [], system: {}, sheet: character.fields }] });
        status.textContent = 'Character added to the compendium.';
      }
    } catch (error) { status.textContent = error.message || 'Could not capture that character.'; }
  });
  sendChat.addEventListener('click', async () => { if (lastResult) try { await onRoll({ ...lastResult, sendToChat: true }); } catch (error) { status.textContent = error.message || 'Could not send the roll to chat.'; } });
  exportButton.addEventListener('click', () => {
    try { const blob = new Blob([exportLibraryPack(data)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = node('a'); link.href = url; link.download = 'tablewild-library.json'; link.click(); URL.revokeObjectURL(url); }
    catch (error) { status.textContent = error.message || 'Could not export pack.'; }
  });
  importButton.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    try { const pack = importLibraryPack(await file.files[0].text()); commit(mergePack(data, pack)); status.textContent = 'Pack imported. Matching records were skipped; changed ID conflicts were copied with new IDs.'; }
    catch (error) { status.textContent = error.message; } finally { file.value = ''; }
  });
  render();
  return { getLibrary: () => parseLibrary(data), render(value = data, charactersValue = roster) { data = parseLibrary(value); roster = Array.isArray(charactersValue) ? charactersValue : []; render(); }, exportPack: () => exportLibraryPack(data) };
}
