import { parseHandouts } from './handout-data.js';
import { normalizePlayerColor } from '../supabase/functions/tablewild-live/dice-engine.js';
import { parseAssets } from './campaign-assets.js';
import { characterIdPattern, parseCharacters } from '../supabase/functions/tablewild-live/character-data.js';
import { parseHiddenGridCells } from '../supabase/functions/tablewild-live/grid-shape.js';
import { parseVision } from '../supabase/functions/tablewild-live/scene-vision.js';
import { parseJukebox } from '../supabase/functions/tablewild-live/jukebox-data.js';
import { parseAnnotations } from '../supabase/functions/tablewild-live/annotations-data.js';
import { parseRegions } from '../supabase/functions/tablewild-live/regions-data.js';
import { defaultLibrary, parseLibrary } from '../supabase/functions/tablewild-live/library-data.js';
import { parseConditions } from '../supabase/functions/tablewild-live/conditions-data.js';
import { parseTokenCombat } from '../supabase/functions/tablewild-live/combat-data.js';
import { parseSceneScale, parseSceneView } from '../supabase/functions/tablewild-live/scene-view.js';
import { parsePartyPresets } from './party-tools.js';
import { parseDiscordVoiceUrl } from '../supabase/functions/tablewild-live/call-data.js';

const DATABASE_NAME = 'ultimate-vtt';
const DATABASE_VERSION = 3;
const LEGACY_STORE = 'tables';
const CAMPAIGN_STORE = 'campaigns';
const CHECKPOINT_STORE = 'campaign-checkpoints';
const CHECKPOINT_LIMIT = 4;
const TABLE_KEY = 'current';
const INITIALIZED_KEY = 'campaigns-initialized';
const CAMPAIGN_NAME_LIMIT = 80;
const SCENE_NOTES_LIMIT = 8000;
export const SESSION_PLAN_LIMIT = 12;
export const SESSION_PLAN_NAME_LIMIT = 80;
export const DELETED_SCENE_LIMIT = 5;
const PLAYER_ID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const BACKUP_FORMAT = 'ultimate-vtt-table';
const BACKUP_VERSION = 1;
const MAP_KINDS = new Set(['demo', 'blank', 'upload']);
const GENERIC_MAP_NAMES = new Set(['ashenwatch ruins', 'imported map', 'blank map', 'untitled map']);
const IMAGE_TYPES = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif',
]);
const ROLL_MODES = new Set(['normal', 'advantage', 'disadvantage']);

let databasePromise;

function openDatabase() {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = globalThis.indexedDB?.open(DATABASE_NAME, DATABASE_VERSION);
    } catch (error) {
      reject(new Error('This browser could not open local table storage.', { cause: error }));
      return;
    }
    if (!request) {
      reject(new Error('Local table storage is unavailable in this browser.'));
      return;
    }

    let blocked = false;
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(LEGACY_STORE)) {
        database.createObjectStore(LEGACY_STORE);
      }
      if (!database.objectStoreNames.contains(CAMPAIGN_STORE)) {
        database.createObjectStore(CAMPAIGN_STORE, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(CHECKPOINT_STORE)) {
        const checkpoints = database.createObjectStore(CHECKPOINT_STORE, { keyPath: 'id' });
        checkpoints.createIndex('campaignId', 'campaignId');
      }
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close other VTT tabs to unlock local table storage.'));
    };
    request.onerror = () => {
      reject(new Error('This browser could not open local table storage.', { cause: request.error }));
    };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) {
        database.close();
        return;
      }
      database.onversionchange = () => {
        database.close();
        databasePromise = undefined;
      };
      database.onclose = () => {
        databasePromise = undefined;
      };
      resolve(database);
    };
  });
}

function getDatabase() {
  databasePromise ??= openDatabase().catch((error) => {
    databasePromise = undefined;
    throw error;
  });
  return databasePromise;
}

async function transact(stores, mode, start) {
  const database = await getDatabase();
  const message = mode === 'readwrite'
    ? 'This browser could not save the table.'
    : 'This browser could not load the saved table.';

  return new Promise((resolve, reject) => {
    let transaction;
    let result;
    let failure;
    function observe(request, onSuccess = (value) => value) {
      request.onsuccess = () => {
        try {
          result = onSuccess(request.result);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
    }

    try {
      transaction = database.transaction(stores, mode);
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => {
        reject(failure ?? new Error(message, { cause: transaction.error }));
      };
      start(transaction, observe);
    } catch (error) {
      transaction?.abort();
      reject(new Error(message, { cause: error }));
    }
  });
}

export async function loadTable() {
  const snapshot = await transact(LEGACY_STORE, 'readonly', (transaction, observe) => {
    observe(transaction.objectStore(LEGACY_STORE).get(TABLE_KEY));
  });
  return snapshot ?? null;
}

export async function saveTable(snapshot) {
  await transact(LEGACY_STORE, 'readwrite', (transaction, observe) => {
    observe(transaction.objectStore(LEGACY_STORE).put(snapshot, TABLE_KEY));
  });
}

function mapKindFor(table) {
  return table.mapKind ?? (table.mapFile ? 'upload' : 'demo');
}

function parseCampaignName(name) {
  const title = typeof name === 'string' ? name.trim() : '';
  if (!title || title.length > CAMPAIGN_NAME_LIMIT) {
    throw new Error(`Enter a campaign name of 1 to ${CAMPAIGN_NAME_LIMIT} characters.`);
  }
  return title;
}

function makeCampaign(name, table) {
  const title = parseCampaignName(name);
  if (!isRecord(table)) throw new Error('The campaign needs a valid table.');

  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    name: title,
    createdAt: now,
    updatedAt: now,
    table: { ...table, mapKind: mapKindFor(table) },
  };
}

export async function initializeCampaigns({ name, table }) {
  return transact([LEGACY_STORE, CAMPAIGN_STORE], 'readwrite', (transaction, observe) => {
    const legacy = transaction.objectStore(LEGACY_STORE);
    const campaigns = transaction.objectStore(CAMPAIGN_STORE);
    observe(legacy.get(INITIALIZED_KEY), (id) => {
      if (id !== undefined) return id;

      observe(legacy.get(TABLE_KEY), (snapshot) => {
        const mapName = typeof snapshot?.mapName === 'string' ? snapshot.mapName.trim() : '';
        const title = mapName && !GENERIC_MAP_NAMES.has(mapName.toLowerCase())
          ? mapName.slice(0, CAMPAIGN_NAME_LIMIT)
          : name;
        const campaign = makeCampaign(title, snapshot ?? table);
        campaigns.add(campaign);
        legacy.put(campaign.id, INITIALIZED_KEY);
        return campaign.id;
      });
    });
  });
}

export async function listCampaigns() {
  const campaigns = await transact(CAMPAIGN_STORE, 'readonly', (transaction, observe) => {
    observe(transaction.objectStore(CAMPAIGN_STORE).getAll());
  });
  campaigns.sort((first, second) => second.updatedAt - first.updatedAt || second.createdAt - first.createdAt);
  return campaigns.map(({ id, name, createdAt, updatedAt, archived, table }) => ({
    id, name, createdAt, updatedAt, archived: Boolean(archived), mapName: table.mapName ?? null, mapKind: mapKindFor(table),
  }));
}

export async function createCampaign(name, table) {
  const campaign = makeCampaign(name, table);
  return transact(CAMPAIGN_STORE, 'readwrite', (transaction, observe) => {
    observe(transaction.objectStore(CAMPAIGN_STORE).add(campaign), () => campaign);
  });
}

export async function renameCampaign(id, name) {
  const title = parseCampaignName(name);
  return transact(CAMPAIGN_STORE, 'readwrite', (transaction, observe) => {
    const campaigns = transaction.objectStore(CAMPAIGN_STORE);
    observe(campaigns.get(id), (campaign) => {
      if (!campaign) throw new Error('That campaign could not be found.');
      if (campaign.name === title) return campaign;
      const renamed = { ...campaign, name: title };
      observe(campaigns.put(renamed), () => renamed);
    });
  });
}

export async function copyCampaign(id) {
  return transact(CAMPAIGN_STORE, 'readwrite', (transaction, observe) => {
    const campaigns = transaction.objectStore(CAMPAIGN_STORE);
    observe(campaigns.get(id), (original) => {
      if (!original) throw new Error('That campaign could not be found.');
      const suffix = ' (copy)';
      const copy = makeCampaign(original.name.slice(0, CAMPAIGN_NAME_LIMIT - suffix.length) + suffix,
        { ...original.table, onlineRoom: null });
      observe(campaigns.add(copy), () => copy);
    });
  });
}

export async function archiveCampaign(id, archived) {
  return transact(CAMPAIGN_STORE, 'readwrite', (transaction, observe) => {
    const campaigns = transaction.objectStore(CAMPAIGN_STORE);
    observe(campaigns.get(id), (campaign) => {
      if (!campaign) throw new Error('That campaign could not be found.');
      const record = { ...campaign, archived };
      observe(campaigns.put(record), () => record);
    });
  });
}

export async function loadCampaign(id) {
  const campaign = await transact(CAMPAIGN_STORE, 'readonly', (transaction, observe) => {
    observe(transaction.objectStore(CAMPAIGN_STORE).get(id));
  });
  return campaign ?? null;
}

function storeCheckpoint(transaction, observe, campaign, reason, onSaved = (checkpoint) => checkpoint) {
  const checkpoints = transaction.objectStore(CHECKPOINT_STORE);
  const { onlineRoom, ...table } = campaign.table;
  const checkpoint = { id: crypto.randomUUID(), campaignId: campaign.id, name: campaign.name,
    reason, createdAt: Date.now(), mapName: table.mapName, table };
  observe(checkpoints.index('campaignId').getAll(campaign.id), (existing) => {
    existing.sort((first, second) => second.createdAt - first.createdAt);
    for (const old of existing.slice(CHECKPOINT_LIMIT - 1)) checkpoints.delete(old.id);
    checkpoints.add(checkpoint);
    return onSaved(checkpoint);
  });
}

export async function saveCampaignCheckpoint(id, reason = 'Manual checkpoint') {
  return transact([CAMPAIGN_STORE, CHECKPOINT_STORE], 'readwrite', (transaction, observe) => {
    observe(transaction.objectStore(CAMPAIGN_STORE).get(id), (campaign) => {
      if (!campaign) throw new Error('That campaign could not be found.');
      storeCheckpoint(transaction, observe, campaign, reason);
    });
  });
}

export async function listCampaignCheckpoints(campaignId) {
  return transact(CHECKPOINT_STORE, 'readonly', (transaction, observe) => {
    observe(transaction.objectStore(CHECKPOINT_STORE).index('campaignId').getAll(campaignId), (records) =>
      records.sort((first, second) => second.createdAt - first.createdAt).map(({ table, ...checkpoint }) => checkpoint));
  });
}

export async function recoverCampaignCheckpoint(campaignId, checkpointId) {
  return transact([CAMPAIGN_STORE, CHECKPOINT_STORE], 'readwrite', (transaction, observe) => {
    observe(transaction.objectStore(CHECKPOINT_STORE).get(checkpointId), (checkpoint) => {
      if (!checkpoint || checkpoint.campaignId !== campaignId) throw new Error('That checkpoint is no longer available.');
      const suffix = ' (recovered)';
      const campaign = makeCampaign(checkpoint.name.slice(0, CAMPAIGN_NAME_LIMIT - suffix.length).trimEnd() + suffix, checkpoint.table);
      observe(transaction.objectStore(CAMPAIGN_STORE).add(campaign), () => campaign);
    });
  });
}

export async function patchCampaign(id, patchOrUpdater, { checkpoint } = {}) {
  const stores = checkpoint ? [CAMPAIGN_STORE, CHECKPOINT_STORE] : CAMPAIGN_STORE;
  return transact(stores, 'readwrite', (transaction, observe) => {
    const campaigns = transaction.objectStore(CAMPAIGN_STORE);
    observe(campaigns.get(id), (campaign) => {
      if (!campaign) throw new Error('That campaign could not be found.');

      const patch = typeof patchOrUpdater === 'function' ? patchOrUpdater(campaign.table) : patchOrUpdater;
      if (patch == null) return campaign;
      if (!isRecord(patch) || typeof patch.then === 'function') {
        throw new Error('A campaign update must be a synchronous table patch.');
      }

      const updated = {
        ...campaign,
        table: { ...campaign.table, ...patch },
        updatedAt: Math.max(Date.now(), campaign.updatedAt + 1),
      };
      const save = () => {
        campaigns.put(updated);
        return updated;
      };
      if (checkpoint) storeCheckpoint(transaction, observe, campaign, checkpoint, save);
      else return save();
    });
  });
}

function readDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The map image could not be read.', { cause: reader.error }));
    reader.readAsDataURL(blob);
  });
}

function parseImageUrl(value, label) {
  if (typeof value !== 'string') throw new Error(`${label} must be an embedded image.`);

  const comma = value.indexOf(',');
  if (comma < 0) throw new Error(`${label} must be an embedded image.`);
  const mimeType = /^data:(image\/[a-z0-9.+-]+);base64$/i.exec(value.slice(0, comma))?.[1].toLowerCase();
  const base64 = value.slice(comma + 1);
  if (!IMAGE_TYPES.has(mimeType) || !base64 || base64.length % 4 || !/^[a-z0-9+/]+={0,2}$/i.test(base64)) {
    throw new Error(`${label} must be a supported embedded image.`);
  }
  return { mimeType, base64 };
}

function restoreMap(value) {
  if (value == null) return null;

  const { mimeType, base64 } = parseImageUrl(value, 'The map');
  const decoded = atob(base64);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType });
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function inRange(value, minimum, maximum) {
  return Number.isFinite(value) && value >= minimum && value <= maximum;
}

function parseGrid(grid) {
  if (!isRecord(grid)) throw new Error('The table has invalid grid settings.');

  const { size, offsetX, offsetY, visible, snap, opacity } = grid;
  if (!inRange(size, 8, 512) || !Number.isFinite(offsetX) || !Number.isFinite(offsetY)
    || typeof visible !== 'boolean' || typeof snap !== 'boolean' || !inRange(opacity, 0, 1)) {
    throw new Error('The table has invalid grid settings.');
  }

  return { size, offsetX, offsetY, visible, snap, opacity, hiddenCells: parseHiddenGridCells(grid.hiddenCells) };
}

function parseTokens(tokens) {
  if (!Array.isArray(tokens)) throw new Error('The table has an invalid token list.');

  const identifiers = new Set();
  return tokens.map((token) => {
    if (!isRecord(token)) throw new Error('The table contains an invalid token.');

    const { id, name, x, y, color, size, image, gmOnly, playerMovable, controllerId, characterId, partyMemberId } = token;
    if (typeof id !== 'string' || !id.trim() || identifiers.has(id)
      || typeof name !== 'string' || !name.trim() || !Number.isFinite(x) || !Number.isFinite(y)
      || typeof color !== 'string' || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(color)
      || !inRange(size, 0.25, 8)
      || (controllerId != null && (typeof controllerId !== 'string' || !PLAYER_ID.test(controllerId)))
      || (characterId != null && (typeof characterId !== 'string' || !characterIdPattern.test(characterId)))
      || (partyMemberId != null && (typeof partyMemberId !== 'string' || !partyMemberId.trim() || partyMemberId.length > 120))
      || (gmOnly !== undefined && typeof gmOnly !== 'boolean')
      || (playerMovable !== undefined && typeof playerMovable !== 'boolean')) {
      throw new Error('The table contains an invalid token.');
    }

    identifiers.add(id);
    const result = { id, name, x, y, color, size, ...parseTokenCombat(token) };
    if (Number.isInteger(token.maxHp) && inRange(token.maxHp, 1, 99999)) {
      result.maxHp = token.maxHp;
      result.hp = Number.isInteger(token.hp) && inRange(token.hp, 0, token.maxHp) ? token.hp : token.maxHp;
    }
    if (Number.isInteger(token.initiative) && inRange(token.initiative, -999, 999)) {
      result.initiative = token.initiative;
      if (Number.isInteger(token.turnRound) && inRange(token.turnRound, 1, Number.MAX_SAFE_INTEGER)) result.turnRound = token.turnRound;
    }
    if (gmOnly !== undefined) result.gmOnly = gmOnly;
    if (controllerId !== undefined) result.controllerId = gmOnly ? null : controllerId?.toLowerCase() ?? null;
    if (characterId !== undefined) result.characterId = characterId;
    if (partyMemberId != null) result.partyMemberId = partyMemberId;
    if (token.conditions != null) result.conditions = parseConditions(token.conditions);
    if (playerMovable !== undefined) result.playerMovable = playerMovable;
    if (image != null && image !== '') {
      parseImageUrl(image, `The image for ${name}`);
      result.image = image;
    }
    return result;
  });
}

function parsePlayers(players) {
  if (!Array.isArray(players)) throw new Error('The table has an invalid player list.');
  const ids = new Set();
  return players.map((player) => {
    const id = typeof player?.id === 'string' ? player.id.toLowerCase() : '';
    const name = typeof player?.name === 'string' ? player.name.trim() : '';
    if (!PLAYER_ID.test(id) || ids.has(id) || !name || name.length > 60) throw new Error('The table has an invalid player.');
    ids.add(id);
    const color = normalizePlayerColor(player.color);
    return { id, name, ...(color && { color }) };
  });
}

function parseDiceHistory(history) {
  if (!Array.isArray(history)) throw new Error('The table has an invalid dice history.');

  return history.slice(0, 40).map((roll) => {
    if (!isRecord(roll)) throw new Error('The table contains an invalid dice roll.');

    const { expression, total, detail, mode, timestamp } = roll;
    if (typeof expression !== 'string' || !expression.trim() || expression.length > 140
      || !Number.isSafeInteger(total) || typeof detail !== 'string' || !ROLL_MODES.has(mode)
      || !Number.isSafeInteger(timestamp) || timestamp < 0) {
      throw new Error('The table contains an invalid dice roll.');
    }

    return { expression, total, detail, mode, timestamp };
  });
}

export function parseSceneNotes(value) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > SCENE_NOTES_LIMIT) {
    throw new Error(`GM notes must be text of up to ${SCENE_NOTES_LIMIT} characters.`);
  }
  return value;
}

function parseContents(contents) {
  const { mapName = null, grid, tokens, players, diceHistory, playerDiceHistory } = contents;
  if (mapName !== null && typeof mapName !== 'string') throw new Error('The table has an invalid map name.');

  const hasMap = Boolean(contents.mapFile || contents.mapData != null);
  const mapKind = contents.mapKind ?? (hasMap ? 'upload' : 'demo');
  if (!['upload', 'demo', 'blank'].includes(mapKind) || (mapKind === 'upload') !== hasMap) {
    throw new Error('The table has an invalid map type.');
  }

  const result = { mapName, mapKind, gmNotes: parseSceneNotes(contents.gmNotes) };
  if (contents.initialView !== undefined) result.initialView = parseSceneView(contents.initialView);
  if (contents.sceneScale !== undefined) result.sceneScale = parseSceneScale(contents.sceneScale);
  if (contents.sceneFolder !== undefined) result.sceneFolder = parseSceneFolder(contents.sceneFolder);
  if (contents.annotations !== undefined) result.annotations = parseAnnotations(contents.annotations);
  if (contents.regions !== undefined) result.regions = parseRegions(contents.regions);
  if (contents.vision !== undefined) result.vision = parseVision(contents.vision);
  if (grid !== undefined) result.grid = parseGrid(grid);
  if (tokens !== undefined) result.tokens = parseTokens(tokens);
  if (players !== undefined) result.players = parsePlayers(players);
  if (diceHistory !== undefined) result.diceHistory = parseDiceHistory(diceHistory);
  if (playerDiceHistory !== undefined) result.playerDiceHistory = parseDiceHistory(playerDiceHistory);
  return result;
}

export function parseSceneFolder(value) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') throw new Error('Choose a valid scene folder.');
  const segments = value.split('/').map((segment) => segment.trim());
  if (segments.length > 6 || segments.some((segment) => !segment || segment.length > 40 || /[\x00-\x1F\x7F]/.test(segment))) {
    throw new Error('Use up to six folder levels with names from 1 to 40 characters.');
  }
  return segments.join('/');
}

export function sceneFolderPaths(table) {
  const paths = new Set();
  for (const folder of [...(table.sceneFolders ?? []), table.sceneFolder, ...(table.scenes ?? []).map((scene) => scene.sceneFolder)]) {
    if (!folder) continue;
    const segments = folder.split('/');
    segments.forEach((_, index) => paths.add(segments.slice(0, index + 1).join('/')));
  }
  return paths;
}

export function deleteSceneFolder(table, path) {
  const folders = sceneFolderPaths(table);
  if (!folders.has(path)) throw new Error('That folder was already removed.');

  const parent = path.slice(0, path.lastIndexOf('/') + 1);
  const prefix = `${path}/`;
  const remaining = new Set([...folders].filter((folder) => !folder.startsWith(prefix)));
  const children = [...folders].filter((folder) => folder.startsWith(prefix))
    .map((folder) => folder.slice(prefix.length)).filter((folder) => !folder.includes('/'));
  const occupied = new Set([...remaining, ...children.map((child) => parent + child)]);
  const promoted = new Map();
  for (const child of children) {
    let destination = parent + child;
    if (remaining.has(destination)) {
      let copy = 2;
      do {
        const suffix = ` (${copy++})`;
        destination = parent + child.slice(0, 40 - suffix.length).trimEnd() + suffix;
      } while (occupied.has(destination));
      occupied.add(destination);
    }
    promoted.set(child, destination);
  }

  function moveFolder(folder) {
    folder ??= '';
    if (folder === path) return parent.slice(0, -1);
    if (!folder.startsWith(prefix)) return folder;
    const [child, ...descendants] = folder.slice(prefix.length).split('/');
    return [promoted.get(child), ...descendants].join('/');
  }

  return {
    sceneFolders: (table.sceneFolders ?? []).filter((folder) => folder !== path).map(moveFolder),
    sceneFolder: moveFolder(table.sceneFolder),
    scenes: (table.scenes ?? []).map((scene) => {
      const folder = moveFolder(scene.sceneFolder);
      return folder === (scene.sceneFolder ?? '') ? scene : { ...scene, sceneFolder: folder };
    }),
  };
}

function parseSceneFolders(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 200) throw new Error('The backup has an invalid scene folder list.');
  return [...new Set(value.map(parseSceneFolder))].filter(Boolean);
}

function parseSceneId(value) {
  if (value == null) return null;
  if (typeof value !== 'string' || !PLAYER_ID.test(value)) throw new Error('The backup has an invalid scene ID.');
  return value;
}

function sceneIdsFor(table) {
  return new Set([table.sceneId ?? null, ...(table.scenes ?? []).map(({ sceneId }) => sceneId)]);
}

export function readDeletedScenes(table) {
  if (!Array.isArray(table.deletedScenes)) return [];
  return table.deletedScenes.filter((record) => isRecord(record) && typeof record.id === 'string'
    && Number.isFinite(record.deletedAt) && Math.abs(record.deletedAt) <= 8.64e15 && isRecord(record.scene))
    .slice(0, DELETED_SCENE_LIMIT);
}

export function trashScene(table, scene) {
  const record = { id: crypto.randomUUID(), deletedAt: Date.now(), scene };
  return { deletedScenes: [record, ...readDeletedScenes(table)].slice(0, DELETED_SCENE_LIMIT) };
}

export function recoverScene(table, id) {
  const deletedScenes = readDeletedScenes(table);
  const record = deletedScenes.find((entry) => entry.id === id);
  if (!record) throw new Error('This scene is no longer available to restore.');
  if (sceneIdsFor(table).has(record.scene.sceneId ?? null)) throw new Error('This scene is already in the campaign.');
  return {
    scenes: [...(table.scenes ?? []), record.scene],
    deletedScenes: deletedScenes.filter((entry) => entry.id !== id),
  };
}

function normalizeSceneSequence({ entries, next } = {}, sceneIds) {
  if (!Array.isArray(entries)) return { entries: [], next: 0 };
  const visited = Number.isInteger(next) ? Math.max(0, Math.min(entries.length, next)) : 0;
  return {
    entries: entries.filter((id) => sceneIds.has(id)),
    next: entries.slice(0, visited).filter((id) => sceneIds.has(id)).length,
  };
}

export function readSceneSequence(table) {
  return normalizeSceneSequence(table.sceneSequence ?? undefined, sceneIdsFor(table));
}

function parseSessionPlanName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > SESSION_PLAN_NAME_LIMIT) throw new Error('Enter a session plan name up to 80 characters.');
  return name;
}

export function readSessionPlans(table) {
  const plans = table.sessionPlans;
  if (plans == null) return { id: 'default', name: 'Main session', alternatives: [] };
  if (!isRecord(plans) || !Array.isArray(plans.alternatives) || plans.alternatives.length >= SESSION_PLAN_LIMIT) {
    throw new Error('The campaign has an invalid session plan list.');
  }
  const sceneIds = sceneIdsFor(table);
  const ids = new Set();
  const names = new Set();
  function readPlan({ id, name: value } = {}) {
    if ((id !== 'default' && (typeof id !== 'string' || !PLAYER_ID.test(id))) || ids.has(id)) {
      throw new Error('The campaign has an invalid or duplicate session plan ID.');
    }
    const name = parseSessionPlanName(value);
    if (names.has(name.toLowerCase())) throw new Error('Session plan names must be different.');
    ids.add(id);
    names.add(name.toLowerCase());
    return { id, name };
  }
  const active = readPlan(plans);
  const alternatives = plans.alternatives.map((plan) => {
    if (!isRecord(plan) || !Array.isArray(plan.entries)) throw new Error('The campaign has an invalid session plan.');
    return { ...readPlan(plan), ...normalizeSceneSequence(plan, sceneIds) };
  });
  return { ...active, alternatives };
}

export function editSessionPlans(table, { action, id, name: value }) {
  const { id: activeId, name: activeName, alternatives } = readSessionPlans(table);
  const current = readSceneSequence(table);
  const active = { id: activeId, name: activeName, ...current };
  let selected;
  let remaining;
  if (action === 'switch' || action === 'delete') {
    selected = action === 'delete' ? alternatives[0] : alternatives.find((plan) => plan.id === id);
    if (!selected) throw new Error(action === 'delete' ? 'Keep at least one session plan.' : 'This session plan is no longer available.');
    remaining = alternatives.filter((plan) => plan.id !== selected.id);
    if (action === 'switch') remaining.push(active);
  } else if (action === 'new' || action === 'branch' || action === 'rename') {
    const name = parseSessionPlanName(value);
    const usedNames = action === 'rename' ? alternatives : [active, ...alternatives];
    if (usedNames.some((plan) => plan.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('A session plan already has that name.');
    }
    if (action === 'rename') return { sessionPlans: { id: activeId, name, alternatives } };
    if (alternatives.length + 1 >= SESSION_PLAN_LIMIT) throw new Error('A campaign can have up to 12 session plans.');
    const sequence = action === 'branch' ? current : { entries: [], next: 0 };
    selected = { id: crypto.randomUUID(), name, ...sequence };
    remaining = [...alternatives, active];
  } else {
    throw new Error('Invalid session plan action.');
  }
  return {
    sessionPlans: { id: selected.id, name: selected.name, alternatives: remaining },
    sceneSequence: { entries: selected.entries, next: selected.next },
  };
}

// Each non-final slice must contain a whole number of base64 groups.
const BACKUP_IMAGE_CHUNK_SIZE = 3 * 256 * 1024;

async function encodeBackupImage(image) {
  if (!image) return 'null';
  if (!IMAGE_TYPES.has(image.type) || !image.size) throw new Error('The map must be a supported embedded image.');
  const parts = [`"data:${image.type};base64,`];
  for (let offset = 0; offset < image.size; offset += BACKUP_IMAGE_CHUNK_SIZE) {
    const slice = image.slice(offset, offset + BACKUP_IMAGE_CHUNK_SIZE, image.type);
    const { base64 } = parseImageUrl(await readDataUrl(slice), 'The map');
    parts.push(new Blob([base64]));
  }
  parts.push('"');
  return new Blob(parts);
}

export async function exportTable(snapshot, { onProgress = () => {} } = {}) {
  const contents = parseContents(snapshot);
  const scenes = snapshot.scenes ?? [];
  if (!Array.isArray(scenes)) throw new Error('The campaign has an invalid scene list.');
  const total = scenes.length + 1;
  const metadata = JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    ...contents,
    handouts: parseHandouts(snapshot.handouts ?? []),
    characters: parseCharacters(snapshot.characters ?? []),
    jukebox: { ...parseJukebox(snapshot.jukebox), playback: null },
    library: parseLibrary(snapshot.library ?? defaultLibrary),
    assets: parseAssets(snapshot.assets),
    partyPresets: parsePartyPresets(snapshot.partyPresets),
    movementPaused: snapshot.movementPaused === true,
    discordVoiceUrl: parseDiscordVoiceUrl(snapshot.discordVoiceUrl),
    sceneId: parseSceneId(snapshot.sceneId),
    scenePosition: snapshot.scenePosition,
    sceneFolders: parseSceneFolders(snapshot.sceneFolders),
    sceneSequence: readSceneSequence(snapshot),
    sessionPlans: readSessionPlans(snapshot),
  });
  onProgress({ completed: 0, total });
  const parts = [metadata.slice(0, -1), ',"mapData":', await encodeBackupImage(snapshot.mapFile), ',"scenes":['];
  onProgress({ completed: 1, total });
  for (const [index, scene] of scenes.entries()) {
    const record = JSON.stringify({ ...parseContents(scene), sceneId: parseSceneId(scene.sceneId) });
    if (index > 0) parts.push(',');
    parts.push(record.slice(0, -1), ',"mapData":', await encodeBackupImage(scene.mapFile), '}');
    onProgress({ completed: index + 2, total });
  }
  parts.push(']}');
  return new Blob(parts, { type: 'application/json' });
}

export async function importTable(file) {
  let backup;
  try {
    backup = JSON.parse(await file.text());
  } catch (error) {
    throw new Error('This file could not be read as a VTT table.', { cause: error });
  }
  if (!isRecord(backup) || backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION) {
    throw new Error('This file is not a supported VTT table backup.');
  }

  const contents = parseContents(backup);
  const sceneId = parseSceneId(backup.sceneId);
  const ids = new Set([sceneId]);
  if (backup.scenes !== undefined && !Array.isArray(backup.scenes)) throw new Error('The backup has an invalid scene list.');
  const scenes = (backup.scenes ?? []).map((scene) => {
    if (!isRecord(scene)) throw new Error('The backup has an invalid scene.');
    const id = parseSceneId(scene.sceneId);
    if (ids.has(id)) throw new Error('The backup contains duplicate scenes.');
    ids.add(id);
    const mapFile = restoreMap(scene.mapData);
    return { ...parseContents(scene), sceneId: id, mapFile, mapVersion: mapFile ? crypto.randomUUID() : null };
  });
  const scenePosition = Number.isInteger(backup.scenePosition)
    ? Math.max(0, Math.min(scenes.length, backup.scenePosition))
    : 0;
  const handouts = parseHandouts(backup.handouts === undefined ? [] : backup.handouts);
  const characters = parseCharacters(backup.characters === undefined ? [] : backup.characters);
  const jukebox = { ...parseJukebox(backup.jukebox), playback: null };
  const library = parseLibrary(backup.library ?? defaultLibrary);
  const assets = parseAssets(backup.assets);
  const partyPresets = parsePartyPresets(backup.partyPresets);
  const sceneSequence = readSceneSequence({ sceneId, scenes, sceneSequence: backup.sceneSequence });
  const sessionPlans = readSessionPlans({ sceneId, scenes, sessionPlans: backup.sessionPlans });
  return { ...contents, handouts, characters, jukebox, library, assets, partyPresets, movementPaused: backup.movementPaused === true,
    discordVoiceUrl: parseDiscordVoiceUrl(backup.discordVoiceUrl), sceneId, scenePosition, scenes,
    sceneFolders: parseSceneFolders(backup.sceneFolders), sceneSequence, sessionPlans, mapFile: restoreMap(backup.mapData) };
}
