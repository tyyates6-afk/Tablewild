import { tokenControllerId } from '../supabase/functions/tablewild-live/character-data.js';
import { parseTokenCombat } from '../supabase/functions/tablewild-live/combat-data.js';

const DEFAULT_COLOR = '#77d7be';
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function uid() { return crypto.randomUUID(); }
function cleanMember(token, partyMemberId, keepStats) {
  const member = {
    partyMemberId, name: String(token.name || 'Party member').trim().slice(0, 60) || 'Party member',
    color: /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(token.color ?? '') ? token.color : DEFAULT_COLOR,
    size: Number.isFinite(token.size) ? Math.min(8, Math.max(0.25, token.size)) : 1,
    gmOnly: Boolean(token.gmOnly), controllerId: token.gmOnly ? null : token.controllerId ?? null,
    ...parseTokenCombat(keepStats ? token : { ...token, tempHp: null }),
  };
  if (token.image) member.image = token.image;
  if (token.characterId) member.characterId = token.characterId;
  if (keepStats && Number.isInteger(token.maxHp) && token.maxHp >= 1) {
    member.maxHp = token.maxHp;
    member.hp = Number.isInteger(token.hp) ? Math.min(token.maxHp, Math.max(0, token.hp)) : token.maxHp;
  }
  if (keepStats && Number.isInteger(token.initiative)) member.initiative = token.initiative;
  return member;
}

export function createPartyPreset(name, tokens, { keepStats = false, idFactory = uid, kind = 'party' } = {}) {
  const label = String(name ?? '').trim();
  if (!label || label.length > 80) throw new Error('Enter a preset name of up to 80 characters.');
  if (!Array.isArray(tokens) || !tokens.length || tokens.length > 100) throw new Error('Choose between 1 and 100 tokens.');
  return { id: idFactory(), kind, name: label, members: tokens.map((token, i) => cleanMember(token, token.partyMemberId ?? token.id ?? `member-${i + 1}`, keepStats)) };
}

export function parsePartyPresets(value) {
  const presets = value ?? [];
  if (!Array.isArray(presets) || presets.length > 100) throw new Error('Party presets are invalid or exceed the limit.');
  const ids = new Set();
  const result = presets.map((raw) => {
    if (!raw || !UUID.test(raw.id ?? '') || ids.has(raw.id) || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 80
      || !Array.isArray(raw.members) || !raw.members.length || raw.members.length > 100
      || !['token', 'party', 'encounter'].includes(raw.kind ?? 'party') || (raw.kind === 'token' && raw.members.length !== 1)) {
      throw new Error('A party preset is invalid.');
    }
    ids.add(raw.id);
    const members = raw.members.map((m) => {
      if (typeof m?.partyMemberId !== 'string' || !m.partyMemberId.trim() || m.partyMemberId.length > 120
        || typeof m.name !== 'string' || !m.name.trim() || m.name.length > 60
        || !Number.isFinite(m.size) || m.size < 0.25 || m.size > 8 || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(m.color)
        || (m.controllerId != null && !UUID.test(m.controllerId))
        || (m.characterId != null && !UUID.test(m.characterId))
        || (m.initiative != null && (!Number.isInteger(m.initiative) || Math.abs(m.initiative) > 999))
        || (m.image != null && (typeof m.image !== 'string' || m.image.length > 400000
          || !/^data:image\/(?:webp|png|jpeg|gif|avif);base64,[\da-z+/]+={0,2}$/i.test(m.image)))) {
        throw new Error('A party member is invalid.');
      }
      const out = cleanMember(m, m.partyMemberId, true);
      if (m.maxHp !== undefined && (!Number.isInteger(m.maxHp) || m.maxHp < 1 || m.maxHp > 99999)) throw new Error('Party member hit points are invalid.');
      if (m.maxHp !== undefined) { out.maxHp = m.maxHp; out.hp = Number.isInteger(m.hp) && m.hp >= 0 && m.hp <= m.maxHp ? m.hp : m.maxHp; }
      return out;
    });
    if (new Set(members.map((m) => m.partyMemberId)).size !== members.length) throw new Error('A party preset has duplicate members.');
    return { id: raw.id, kind: raw.kind ?? 'party', name: raw.name.trim(), members };
  });
  if (new TextEncoder().encode(JSON.stringify(result)).length > 512 * 1024) throw new Error('Party presets exceed their storage limit.');
  return result;
}

function centers(edge, halfSize, gridSize, offset) {
  const start = offset + gridSize / 2;
  const first = start + Math.ceil((halfSize - start) / gridSize) * gridSize;
  const values = [];
  for (let point = first; point <= edge - halfSize; point += gridSize) values.push(point);
  return values.length ? values : [edge / 2];
}
function nextOpenPoint(token, occupied, { grid, map }) {
  const size = grid?.size ?? 64;
  const width = map?.width ?? size * 20;
  const height = map?.height ?? size * 15;
  const half = size * token.size / 2;
  if (half * 2 > Math.min(width, height)) throw new Error(`“${token.name}” is too large for this map.`);
  const xs = centers(width, half, size, grid?.offsetX ?? 0);
  for (const y of centers(height, half, size, grid?.offsetY ?? 0)) {
    const row = occupied.filter((other) => Math.abs(y - other.y) < half + other.half - 0.01);
    const x = xs.find((point) => !row.some((other) => Math.abs(point - other.x) < half + other.half - 0.01));
    if (x === undefined) continue;
    occupied.push({ x, y, half });
    return { x, y };
  }
  throw new Error('There is no free in-bounds space for every party member on this map.');
}

/** Save a selected token as a reusable, stat-free generic preset. */
export function createTokenPreset(name, token, options) {
  if (!token) throw new Error('Select a token first.');
  return createPartyPreset(name, [{ ...token, characterId: null, controllerId: null }], { ...options, keepStats: false, kind: 'token' });
}

/** Save a named player's roster, preserving ownership and current HP/initiative. */
export function createPlayerPartyPreset(name, tokens, options) {
  if (!Array.isArray(tokens) || !tokens.length || tokens.some((token) => !tokenControllerId(token, options?.characters))) {
    throw new Error('Choose tokens assigned to named players.');
  }
  return createPartyPreset(name, tokens, { ...options, keepStats: true, kind: 'party' });
}

export function createEncounterPreset(name, foes, options) {
  if (!Array.isArray(foes) || !foes.length || foes.some((token) => tokenControllerId(token, options?.characters))) {
    throw new Error('Choose at least one GM-controlled foe.');
  }
  return createPartyPreset(name, foes, { ...options, keepStats: true, kind: 'encounter' });
}

export function placeEncounter(preset, sceneTokens, { grid, map, idFactory = uid, rollInitiative = () => 1 + Math.floor(Math.random() * 20) } = {}) {
  if (preset?.kind !== 'encounter' || !Array.isArray(preset.members)) throw new Error('This encounter is invalid.');
  const tokens = [...sceneTokens];
  const existing = new Map(tokens.map((token, index) => [token.partyMemberId ?? token.id, index]));
  const occupied = tokens.map(({ x, y, size }) => ({ x, y, half: (grid?.size ?? 64) * size / 2 }));
  let added = 0, updated = 0;
  for (const member of preset.members) {
    const index = existing.get(member.partyMemberId);
    const initiative = () => member.initiative ?? rollInitiative();
    if (index !== undefined) {
      if (!Number.isInteger(tokens[index].initiative)) {
        tokens[index] = { ...tokens[index], initiative: initiative() };
        updated += 1;
      }
      continue;
    }
    if (tokens.length >= 500) throw new Error('A scene can hold up to 500 live tokens.');
    const foe = cleanMember(member, member.partyMemberId, true);
    const point = nextOpenPoint(foe, occupied, { grid, map });
    tokens.push({ ...foe, ...point, id: idFactory(), initiative: initiative() });
    added += 1;
  }
  return { tokens, added, updated };
}

/** Party placement is idempotent by identity; generic single-token presets can be placed repeatedly. */
export function placeParty(preset, sceneTokens = [], options = {}) {
  if (!preset || !Array.isArray(preset.members)) throw new Error('This preset is invalid.');
  const tokens = Array.isArray(sceneTokens) ? [...sceneTokens] : [];
  const isPlayerToken = (token) => Boolean(tokenControllerId(token, options.characters));
  const namedTokens = tokens.filter(isPlayerToken);
  const tokenIds = new Set(tokens.map(({ id }) => id));
  const memberIds = new Set(namedTokens.map(({ partyMemberId }) => partyMemberId));
  const characterCounts = new Map();
  for (const m of preset.members) if (m.characterId) characterCounts.set(m.characterId, (characterCounts.get(m.characterId) ?? 0) + 1);
  const characterIds = new Set(namedTokens.filter(({ characterId }) => characterCounts.get(characterId) === 1).map(({ characterId }) => characterId));
  const namedSources = (options.sourceTokens ?? []).filter(isPlayerToken);
  const bySourceId = new Map(namedSources.map((token) => [token.partyMemberId ?? token.id, token]));
  const missing = preset.kind === 'token' ? preset.members : preset.members.filter((m) =>
    !tokenIds.has(m.partyMemberId) && !memberIds.has(m.partyMemberId) && !characterIds.has(m.characterId));
  if (missing.length && tokens.length + missing.length > 500) throw new Error('A scene can hold up to 500 live tokens.');
  const occupied = tokens.map(({ x, y, size }) => ({ x, y, half: (options.grid?.size ?? 64) * size / 2 }));
  const makeId = options.idFactory ?? uid;
  for (const member of missing) {
    const source = bySourceId.get(member.partyMemberId) ?? (characterCounts.get(member.characterId) === 1
      ? namedSources.find((token) => token.characterId === member.characterId) : null);
    const placed = cleanMember(preset.kind === 'party' && source ? source : member,
      member.partyMemberId, preset.kind === 'party');
    if (preset.kind === 'token') {
      placed.controllerId = null;
      delete placed.characterId;
      delete placed.partyMemberId;
    }
    const point = nextOpenPoint(placed, occupied, options);
    tokens.push({ ...placed, ...point, id: makeId() });
  }
  return { tokens, added: missing.length, addedTokens: missing.length ? tokens.slice(-missing.length) : [] };
}

/** Mount compact GM controls. Callbacks own campaign persistence and scene mutation. */
export function setupPartyTools(mount, { getState, onSave, onPlace, onRemove } = {}) {
  if (!mount) throw new Error('Provide a mount element.');
  mount.classList.add('party-tools');
  const name = document.createElement('input'); name.maxLength = 80; name.placeholder = 'Preset name'; name.setAttribute('aria-label', 'Preset name'); name.className = 'party-tools-name';
  const select = document.createElement('select'); select.setAttribute('aria-label', 'Party preset'); select.className = 'party-tools-select';
  const heading = document.createElement('h3'); heading.textContent = 'Token and party presets';
  const buttons = {};
  for (const label of ['Save selected token', 'Save player roster', 'Place preset', ...(onRemove ? ['Remove preset'] : [])]) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.className = 'button compact'; buttons[label] = button;
  }
  const status = document.createElement('p'); status.className = 'party-tools-status field-help'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  mount.replaceChildren(heading, name, buttons['Save selected token'], buttons['Save player roster'],
    select, buttons['Place preset'], ...(onRemove ? [buttons['Remove preset']] : []), status);
  let busy = false;
  const perform = async (action) => {
    if (busy || !getState?.().isGM) return;
    busy = true;
    status.textContent = '';
    render();
    try { status.textContent = await action(); }
    catch (error) { status.textContent = error?.message || 'Party preset action failed.'; }
    finally { busy = false; render(); }
  };
  buttons['Save selected token'].addEventListener('click', () => perform(async () => {
    const state = getState?.() ?? {}, token = (state.tokens ?? []).find((t) => t.id === state.selectedTokenId);
    if (!token) throw new Error('Select a token first.');
    await onSave?.(createTokenPreset(name.value, token));
    name.value = '';
    return 'Token preset saved.';
  }));
  buttons['Save player roster'].addEventListener('click', () => perform(async () => {
    const { tokens = [], characters } = getState?.() ?? {};
    const roster = tokens.filter((token) => tokenControllerId(token, characters));
    await onSave?.(createPlayerPartyPreset(name.value, roster, { characters }));
    name.value = '';
    return 'Party preset saved.';
  }));
  buttons['Place preset'].addEventListener('click', () => perform(async () => {
    const state = getState?.() ?? {}, preset = (state.presets ?? []).find((p) => p.id === select.value);
    if (!preset) throw new Error('Choose a party preset first.');
    const added = await onPlace?.(preset);
    return added ? `${added} token${added === 1 ? '' : 's'} added.` : 'This party is already in the scene.';
  }));
  buttons['Remove preset']?.addEventListener('click', () => perform(async () => {
    if (!select.value) throw new Error('Choose a preset first.');
    await onRemove(select.value);
    return 'Preset removed.';
  }));
  const render = () => {
    const state = getState?.() ?? {}, presets = (state.presets ?? []).filter(({ kind }) => kind !== 'encounter');
    mount.hidden = !state.isGM;
    const selected = select.value;
    const options = [new Option('Choose party preset', ''), ...presets.map((p) => new Option(`${p.name} (${p.kind ?? (p.members?.length === 1 ? 'token' : 'party')})`, p.id))];
    select.replaceChildren(...options);
    if (presets.some((p) => p.id === selected)) select.value = selected;
    buttons['Save selected token'].disabled = busy || !(state.tokens ?? []).some((t) => t.id === state.selectedTokenId);
    buttons['Save player roster'].disabled = busy || !(state.tokens ?? []).some((token) => tokenControllerId(token, state.characters));
    buttons['Place preset'].disabled = busy || !select.value;
    if (buttons['Remove preset']) buttons['Remove preset'].disabled = busy || !select.value;
  };
  select.addEventListener('change', render);
  render();
  return { render, destroy() { mount.replaceChildren(); mount.hidden = true; } };
}

export function setupEncounters(mount, { getState, onSave, onPlace, onRemove }) {
  const form = mount.querySelector('form');
  const foeList = mount.querySelector('.encounter-foes');
  const select = mount.querySelector('select');
  const save = form.querySelector('[type="submit"]');
  const place = mount.querySelector('[data-place-encounter]');
  const remove = mount.querySelector('[data-remove-encounter]');
  const notice = mount.querySelector('[role="status"]');
  const picked = new Set();
  let rosterKey = '';
  let encounteredScene;
  let presetsKey = '';
  let busy = false;

  function render() {
    const { tokens, characters, presets, sceneId, isGM } = getState();
    mount.hidden = !isGM;
    const foes = tokens.filter((token) => !tokenControllerId(token, characters));
    if (encounteredScene !== sceneId) picked.clear();
    encounteredScene = sceneId;
    const valid = new Set(foes.map(({ id }) => id));
    for (const id of picked) if (!valid.has(id)) picked.delete(id);
    const key = JSON.stringify([sceneId, foes.map(({ id, name, initiative }) => [id, name, initiative])]);
    if (key !== rosterKey) {
      rosterKey = key;
      foeList.replaceChildren(...foes.map((token) => {
        const label = document.createElement('label'); label.className = 'check-line';
        const input = document.createElement('input'); input.type = 'checkbox'; input.checked = picked.has(token.id);
        input.addEventListener('change', () => {
          if (input.checked) picked.add(token.id);
          else picked.delete(token.id);
          save.disabled = busy || !picked.size;
        });
        label.append(input, token.name + (Number.isInteger(token.initiative) ? ` (${token.initiative})` : ''));
        return label;
      }));
      if (!foes.length) foeList.textContent = 'Add a GM-controlled token to prepare an encounter.';
    }
    const encounters = presets.filter(({ kind }) => kind === 'encounter');
    const currentPresetsKey = JSON.stringify(encounters.map(({ id, name }) => [id, name]));
    if (currentPresetsKey !== presetsKey) {
      presetsKey = currentPresetsKey;
      const selected = select.value;
      select.replaceChildren(new Option('Choose an encounter', ''), ...encounters.map(({ id, name }) => new Option(name, id)));
      if (encounters.some(({ id }) => id === selected)) select.value = selected;
    }
    save.disabled = busy || !picked.size;
    place.disabled = remove.disabled = busy || !select.value;
  }

  async function perform(action) {
    if (busy || !getState().isGM) return;
    busy = true;
    render();
    try { notice.textContent = await action(); }
    catch (error) { notice.textContent = error.message; }
    finally { busy = false; render(); }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void perform(async () => {
      const { tokens, characters } = getState();
      const preset = createEncounterPreset(form.elements.encounterName.value, tokens.filter(({ id }) => picked.has(id)), { characters });
      await onSave(preset);
      form.reset();
      picked.clear();
      rosterKey = '';
      render();
      select.value = preset.id;
      return 'Encounter saved.';
    });
  });
  place.addEventListener('click', () => void perform(async () => {
    const { added, updated } = await onPlace(select.value);
    return added || updated ? 'Encounter placed. Its foes are in initiative.' : 'This encounter is already prepared on the map.';
  }));
  remove.addEventListener('click', () => void perform(async () => { await onRemove(select.value); return 'Encounter preset removed.'; }));
  select.addEventListener('change', render);
  render();
  return { render };
}
