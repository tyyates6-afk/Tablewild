import { createBoard } from './board.js';
import { checkBonus, normalizeField, parseCharacter, parseCharacters, saveKey, tokenControllerId } from '../supabase/functions/tablewild-live/character-data.js';
import { withBonus } from '../supabase/functions/tablewild-live/action-data.js';
import { setupCharacters } from './characters.js';
import { evaluateRoll, setupDice } from './dice.js';
import { setupChat } from './chat.js';
import { setupMacros } from './macros.js';
import { setupTableCall } from './table-call.js';
import { parseDiscordVoiceUrl } from '../supabase/functions/tablewild-live/call-data.js';
import { parseUvtt } from './uvtt.js';
import { setupFoundrySceneImport } from './scene-import-dialog.js';
import { setupFriends } from './friends.js';
import { accountApi } from './account-api.js';
import { advanceConditionRound, createConditionEditor, renderConditionBadges } from './token-conditions.js';
import { parsePartyPresets, placeEncounter, placeParty, setupEncounters, setupPartyTools } from './party-tools.js';
import { adjustTokenHealth, movementRestriction, parseTokenCombat, tokenHealth } from '../supabase/functions/tablewild-live/combat-data.js';
import { applyChatReaction, chatForViewer, chatLimit, chatSpeaker, makeChatEntry } from '../supabase/functions/tablewild-live/chat-data.js';
import { applySheetAction, explainAction, runSheetAction } from '../supabase/functions/tablewild-live/sheet-actions.js';
import { crossesWall, defaultVision, parseVision, visiblePoint } from '../supabase/functions/tablewild-live/scene-vision.js';
import { crossesErasedGrid } from '../supabase/functions/tablewild-live/grid-shape.js';
import { defaultSceneScale, parseSceneScale, parseSceneView } from '../supabase/functions/tablewild-live/scene-view.js';
import { visionObjectAt } from './vision.js';
import { defaultJukebox, jukeboxForPlayer, parseJukebox } from '../supabase/functions/tablewild-live/jukebox-data.js';
import { setupJukebox } from './jukebox.js';
import { createMapAnnotations } from './map-annotations.js';
import { setupSceneRegions, regionTransitionEvents } from './scene-regions.js';
import { createLibraryPanel } from './campaign-library.js';
import { artworkFile, fillArtworkOptions, parseAssets, setupAssets } from './campaign-assets.js';
import { annotationsForPlayer, defaultAnnotations, parseAnnotations } from '../supabase/functions/tablewild-live/annotations-data.js';
import { defaultRegions, parseRegions, regionsForPlayer } from '../supabase/functions/tablewild-live/regions-data.js';
import { defaultLibrary, parseLibrary } from '../supabase/functions/tablewild-live/library-data.js';
import { setupFloatingWindows } from './floating-windows.js';
import { setupCampaignHome } from './home.js';
import { setupCampaignImports } from './campaign-imports.js';
import { setupCampaignSearch } from './campaign-search.js';
import { setupPlayerOptions } from './player-options.js';
import { HANDOUT_IMAGE_LENGTH, parseHandouts, sharedHandouts } from './handout-data.js';
import { setupHandouts } from './handouts.js';
import { setupSessionPlans } from './session-plans.js';
import { handoffLink, inviteLink, liveApi, liveDelta, makePlayerInviteKey, makeRoom, readHandoff, readInvite, subscribeToMoves, toLiveState } from './live.js';
import { archiveCampaign, copyCampaign, createCampaign, DELETED_SCENE_LIMIT, deleteSceneFolder, editSessionPlans, exportTable, importTable, initializeCampaigns, listCampaigns, loadCampaign, parseSceneFolder, parseSceneNotes, patchCampaign, readDeletedScenes, readSceneSequence, readSessionPlans, recoverScene, renameCampaign, sceneFolderPaths, trashScene } from './storage.js';
import { listCampaignCheckpoints, recoverCampaignCheckpoint, saveCampaignCheckpoint } from './storage.js';

const $ = (id) => document.getElementById(id);
const STARTER_MAP = {
  kind: 'demo',
  version: null,
  name: 'Ashenwatch Ruins',
  width: 1536,
  height: 1024,
  url: './assets/ashenwatch.webp',
};
const BLANK_MAP = { kind: 'blank', version: null, name: 'Untitled scene', width: 1536, height: 1024, url: null };
const STARTER_TOKENS = [
  { id: 'scout', name: 'Scout', x: 736, y: 736, size: 1, color: '#70dbc0' },
  { id: 'warden', name: 'Warden', x: 864, y: 672, size: 1, color: '#ccaaff' },
  { id: 'sentinel', name: 'Sentinel', x: 736, y: 352, size: 1, color: '#f7ad83', gmOnly: true },
];
const IMAGE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};
const MAP_LIMIT = 32 * 1024 * 1024;
const PORTRAIT_LIMIT = 8 * 1024 * 1024;
const DEFAULT_COLORS = ['#77d7be', '#bfa5ff', '#f7ad83', '#88b7f3', '#ed91ac'];

const defaultGrid = () => ({ size: 64, offsetX: 0, offsetY: 0, visible: true, snap: true, opacity: 0.32, hiddenCells: [] });
const bootPath = location.pathname;
const discordReturn = accountApi.completeDiscord().then((result) => {
  if (result && location.pathname !== bootPath && location.pathname.endsWith('/tabletop.html')) location.reload();
  return result;
});
const route = new URLSearchParams(window.location.search);
const requestedCampaignId = route.get('campaign');
const role = route.get('mode');
const isGM = role === 'gm';
const rollHistoryKey = isGM ? 'diceHistory' : 'playerDiceHistory';
let onlineGuest = role === 'player' ? readInvite() : null;
const incomingHandoff = role === 'player' ? readHandoff() : null;
const lowDataKey = 'tablewild-low-data';
let lowData = Boolean(navigator.connection?.saveData || navigator.connection?.effectiveType?.endsWith('2g'));
try {
  const saved = JSON.parse(localStorage.getItem(lowDataKey));
  if (typeof saved === 'boolean') lowData = saved;
} catch {}
const state = {
  map: BLANK_MAP,
  mapFile: null,
  initialView: null,
  grid: defaultGrid(),
  vision: defaultVision,
  jukebox: defaultJukebox,
  localChat: [],
  annotations: defaultAnnotations,
  regions: defaultRegions,
  library: defaultLibrary,
  assets: [],
  partyPresets: [],
  movementPaused: false,
  discordVoiceUrl: null,
  tokens: [],
  sceneId: null,
  scenes: [],
  deletedScenes: [],
  scenePosition: 0,
  sceneFolder: '',
  gmNotes: '',
  sceneFolders: [],
  sceneSequence: { entries: [], next: 0 },
  sessionPlans: readSessionPlans({}),
  sceneScale: defaultSceneScale,
  players: [],
  handouts: [],
  characters: [],
  diceHistory: [],
  playerDiceHistory: [],
  selectedTokenId: null,
  alignmentPoints: [],
};
const tabs = [...$('table-panel-tabs').querySelectorAll('[role="tab"]')]
  .filter((tab) => !tab.hasAttribute(isGM ? 'data-player-only' : 'data-gm-only'));
const tabNames = tabs.map((tab) => tab.id.slice(0, -'-tab'.length));
const tokenButtons = new Map();
let activeTab = 'dice';
let mode = 'select';
let rulerWidth = 5;
let gridDraft = null;
let gridShapeDraft = null;
let visionTool = null;
let previewVision = false;
let namedVisionViewer = false;
let onlinePlayerId = null;
let onlinePlayerColor = null;
let onlineColorRevision = 0;
let partySourceTokens = [];
let preloadedScene = null;
let lastSceneSequenceView;
const uploadedSceneMaps = new Set();
let hasRestoredTable = false;
let followSharedView = false;
let latestSharedView = null;
let lastSharedViewId = null;
let chatRoomId = null;
let chatRevision = 0;
let chatHistoryReady = false;
let roomMessages = [];
let chatLoading = null;
let lastChatRefresh = { room: null, viewer: null, at: 0 };
let diceFeed = { room: null, viewer: null, seen: new Set() };
let editingTokenId = null;
let tokenDialogSession = 0;
let activeCampaign = null;
let lastAppliedAt = 0;
let changeCount = 0;
let syncGeneration = 0;
let writeQueue = Promise.resolve();
let onlineRoom = null;
let onlineCampaignRef = null;
let onlineRevision = 0;
let onlineTimer;
let onlinePulling = false;
let onlinePullRequested = null;
let onlineFailures = 0;
let joinRetry = false;
let onlineFlush = null;
let realtimeUpdates = null;
let onlineStarting = false;
let namedInvite = null;
let onlinePlayerWrites = Promise.resolve();
let pendingCharacterWrites = 0;
let pendingPlayerMoves = 0;
const onlineChanges = [];
let tableFileBusy = false;
let backupExporting = false;
let movementPauseSaving = false;
let tokenHealthSaving = false;
let undoMoveSaving = false;
const gmTokenMoves = [];
let checkpointBusy = false;
let toastTimeout;
const workspace = document.querySelector('.workspace');
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('tablewild-campaigns') : null;
const home = setupCampaignHome({
  onCreate: async (name) => {
    const campaign = await createCampaign(name, emptyTable(BLANK_MAP));
    channel?.postMessage({ id: campaign.id });
    return { ...campaign, mapKind: campaign.table.mapKind, mapName: campaign.table.mapName };
  },
  onRename: async (id, name) => {
    await renameCampaign(id, name);
    channel?.postMessage({ id });
    return listCampaigns();
  },
  onCopy: async ({ id }) => {
    const copy = await copyCampaign(id);
    channel?.postMessage({ id: copy.id });
    return { id: copy.id, records: await listCampaigns() };
  },
  onArchive: async ({ id, archived }) => {
    await archiveCampaign(id, !archived);
    channel?.postMessage({ id });
    return { id, records: await listCampaigns() };
  },
});
const friends = setupFriends({
  dialog: $('friends-dialog'), openButton: $('friends-open'), api: accountApi,
  beforeDiscordRedirect: () => writeQueue,
  onSessionChange: () => { if (onlineGuest) location.reload(); },
  roomInvites: {
    list: liveApi.friendInvitations,
    link: (id) => inviteLink({ id }),
    room: () => isGM && onlineRoom ? { id: onlineRoom.id, players: state.players } : null,
    send: inviteRoomFriend,
  },
});

const board = createBoard({
  viewport: $('viewport'),
  world: $('world'),
  mapLayer: $('map-layer'),
  mapImage: $('map-image'),
  gridLayer: $('grid-layer'),
  tokenLayer: $('token-layer'),
  alignmentLayer: $('alignment-layer'),
  gridEditLayer: $('grid-edit-layer'),
  gridBrushCell: $('grid-brush-cell'),
  visionCover: $('vision-cover'),
  visionEditor: $('vision-editor'),
  onVisionGesture: editVisionOnMap,
  onMapOverlay: drawSceneOverlays,
  onMapClick: openMapPin,
  rulerElements: {
    layer: $('ruler-layer'),
    distanceLabel: $('ruler-distance'),
    status: $('ruler-status'),
  },
  onSelect: selectToken,
  onOpenToken: openTokenSheet,
  onTokenMove: moveToken,
  onAlignPoint: takeAlignmentPoint,
  onGridAdjust: previewGridAdjustment,
  onGridPaint: previewGridShape,
  onZoom: (scale) => { $('zoom-level').textContent = `${Math.round(scale * 100)}%`; },
  onPointer: showCoordinates,
  onPing: pingMap,
});
const dice = setupDice({
  panel: $('dice-panel'),
  onRoll: postDiceRoll,
  onPlayerColor: setMyPlayerColor,
  onChange: (history) => {
    state[rollHistoryKey] = history;
    markChanged({ [rollHistoryKey]: history });
  },
});
const chat = setupChat({ panel: $('chat-panel'), tab: $('chat-tab'), onSend: postChat, onReact: (reaction) => postChat({ kind: 'reaction', ...reaction }),
  onOpenHandout: (id) => {
    if (state.handouts.some((handout) => handout.id === id && handout.shared === true)) handouts.openWindow(id);
  },
  onApplyAction: isGM ? (entryId, tokenId, portion) => postChat({ kind: 'apply-sheet-action', entryId, tokenId, portion }) : null,
  onActionSave: async (id, save, name) => {
    const character = state.characters.find((entry) => entry.id === id);
    if (!character) throw new Error('Select a token with an available character sheet.');
    const value = checkBonus(character.fields, saveKey(save.key), save.key);
    await dice.roll(withBonus('d20', value), `${character.fields.name} · ${save.ability} save vs. ${name} (DC ${save.dc})`);
  },
});
const tableCall = setupTableCall($('call-panel'), {
  async saveDiscordVoice(url) {
    if (!isGM || !activeCampaign || workspace.inert) throw new Error('Open the campaign in GM mode to edit its Discord link.');
    await markChanged({ discordVoiceUrl: url });
    state.discordVoiceUrl = url;
    renderDiscordVoice();
  },
});
const macros = setupMacros({
  mount: $('macros-mount'),
  context: () => ({
    campaignId: activeCampaign?.id,
    identityId: isGM ? 'gm' : onlinePlayerId ?? 'local-player',
    role: isGM ? 'gm' : 'player',
  }),
  canEdit: () => Boolean(canPostChat()),
  validateRoll: (expression) => evaluateRoll(expression, { random: () => 0 }),
  onRoll: async (expression, name) => {
    if (await dice.roll(expression, name) === undefined) throw new Error('The roll could not be sent. See the Dice panel.');
  },
  onChat: postChat,
});
const conditionEditor = isGM ? createConditionEditor($('token-condition-editor'), (id, conditions) =>
  changeTokenFields(new Map([[id, { conditions }]]))) : null;
const partyTools = isGM ? setupPartyTools($('party-tools'), {
  getState: () => ({
    isGM: Boolean(activeCampaign), selectedTokenId: state.selectedTokenId, tokens: state.tokens,
    presets: state.partyPresets, characters: state.characters,
  }),
  onSave: (preset) => changePartyPresets((presets) => [...presets, preset]),
  onRemove: (id) => changePartyPresets((presets) => presets.filter((preset) => preset.id !== id)),
  onPlace: placePartyInScene,
}) : null;
const encounterTools = isGM ? setupEncounters($('prepared-encounters'), {
  getState: () => ({ ...state, isGM: Boolean(activeCampaign), presets: state.partyPresets }),
  onSave: (preset) => changePartyPresets((presets) => [...presets, preset]),
  onRemove: (id) => changePartyPresets((presets) => presets.filter((preset) => preset.id !== id)),
  onPlace: placeEncounterInScene,
}) : null;
const playerOptions = setupPlayerOptions({ root: $('personal-options-mount'), isGM,
  getScope: () => isGM || !activeCampaign || onlineGuest && !onlineRoom ? null
    : { roomId: onlineCampaignRef ?? activeCampaign.id, playerId: onlineGuest ? onlinePlayerId ?? 'spectator' : 'local-player' },
  getAudience: () => [{ name: 'Spectators', role: 'spectator' }, ...state.players.map(({ name }) => ({ name, role: 'player' }))],
  onChange() {
    renderTokens();
    renderBoard();
    jukebox.refreshPreferences();
    regions.refreshPreferences();
  },
});
const jukebox = setupJukebox({ isGM, onChange: changeJukebox, getPreferences: playerOptions.preferences });
const floatingWindows = setupFloatingWindows($('floating-windows'));
let gmNotesWindow = null;
const handouts = setupHandouts({ isGM, onChange: changeHandout, prepareImage: prepareHandoutImage, floatingWindows, getAssets: () => state.assets,
  onPostToChat: (id) => postChat({ kind: 'handout', audience: 'public', handoutId: id }),
  confirmShare: playerOptions.confirmShare,
  getShareLinks(id) {
    return [{ mapName: state.map.name, annotations: state.annotations }, ...state.scenes].flatMap((scene) => {
      const count = (scene.annotations ?? []).filter((pin) => pin.type === 'pin' && pin.handoutId === id && pin.visibility !== 'gm').length;
      return count ? [{ description: `${scene.mapName} has ${count} linked player ${count === 1 ? 'pin' : 'pins'} that will become visible when sharing this handout.` }] : [];
    });
  },
});
const characters = setupCharacters({
  isGM, floatingWindows, onCreate: createCharacter, onEdit: editCharacter,
  onRemove: (id) => changeCharacter(id, () => null),
  onOwner: (id, ownerId) => changeCharacter(id, (entry) => ({ ...entry, ownerId })),
  onRoll: dice.roll,
  onAction: useCharacterAction,
  hotbarContext: () => isGM && activeCampaign ? `campaign:${activeCampaign.id}`
    : onlineRoom && onlinePlayerId ? `player:${onlineRoom.id}:${onlinePlayerId}` : '',
});
const annotations = createMapAnnotations({
  canvas: $('map-annotations'), panel: $('annotation-controls'), isGM,
  onChange: (value) => updateSceneTools('annotations', parseAnnotations(value)),
  onTool: (tool) => startMapTool(tool, 'annotate'),
  onOpenHandout: handouts.openWindow,
  async confirmShare(handout) {
    const campaign = activeCampaign;
    const scene = state.sceneId;
    const version = state.map.version;
    const accepted = await playerOptions.confirmShare({ kind: 'Map pin', item: { title: handout.title, text: `Pin on ${state.map.name}` },
      linked: [{ title: handout.title, visible: handout.shared }] });
    return accepted && campaign === activeCampaign && scene === state.sceneId && version === state.map.version
      && state.handouts.some((item) => item.id === handout.id && item.shared === handout.shared);
  },
  onError: (error) => toast(error?.message ?? String(error)),
});
const regions = setupSceneRegions({
  root: $('regions-panel'), isGM,
  onChange: (value) => updateSceneTools('regions', parseRegions(value)),
  onTool: (tool) => startMapTool(tool, 'regions'),
  getPreferences: playerOptions.preferences,
  getOwnedTokenPositions: visionOrigins,
});
const library = isGM ? createLibraryPanel($('library-content'), {
  onChange(value) {
    state.library = parseLibrary(value);
    markChanged({ library: state.library });
  },
  onCaptureCharacter: (id) => state.characters.find((item) => item.id === id),
  onImportCharacter: (record) => characters.openSheet(createCharacter(record.sheet ?? { name: record.name.slice(0, 100), notes: record.description })),
  onRoll: (result) => result.sendToChat
    ? postChat({ kind: 'text', audience: 'public', text: `${result.tableName}: ${result.text} (${result.roll}/${result.totalWeight})` })
    : undefined,
}) : null;
const artwork = isGM ? setupAssets($('campaign-assets'), {
  prepareImage: prepareHandoutImage,
  onChange(value) {
    state.assets = parseAssets(value);
    artwork.render(state.assets);
    markChanged({ assets: state.assets });
  },
}) : null;

function emptyTable(map) {
  return { mapName: map.name, mapKind: map.kind, mapFile: null, grid: defaultGrid(), tokens: [], players: [], diceHistory: [], playerDiceHistory: [] };
}

function mapSnapshot() {
  return { mapFile: state.mapFile, mapName: state.map.name, mapKind: state.map.kind, mapVersion: state.map.version };
}

function snapshot() {
  return {
    ...mapSnapshot(),
    sceneId: state.sceneId,
    scenes: state.scenes,
    scenePosition: state.scenePosition,
    sceneFolder: state.sceneFolder,
    sceneFolders: state.sceneFolders,
    ...(isGM && { sceneSequence: state.sceneSequence, sessionPlans: state.sessionPlans, gmNotes: state.gmNotes, deletedScenes: state.deletedScenes }),
    sceneScale: state.sceneScale,
    initialView: state.initialView,
    grid: state.grid,
    vision: state.vision,
    jukebox: state.jukebox,
    annotations: state.annotations,
    regions: state.regions,
    ...(isGM && { library: state.library, assets: state.assets }),
    ...(isGM && { partyPresets: state.partyPresets }),
    movementPaused: state.movementPaused,
    discordVoiceUrl: state.discordVoiceUrl,
    tokens: state.tokens,
    players: state.players,
    handouts: state.handouts,
    characters: state.characters,
    diceHistory: state.diceHistory,
    playerDiceHistory: state.playerDiceHistory,
  };
}

function saveStatus(text, status, title = '') {
  $('save-text').textContent = text;
  $('save-status').dataset.status = status;
  $('save-status').title = title;
}

function markChanged(change, map = state.map, move = null, options) {
  if (!activeCampaign || onlineGuest) return;
  const { id } = activeCampaign;
  const ticket = ++changeCount;
  saveStatus('Saving…', 'saving');
  const room = isGM ? onlineRoom : null;
  const dimensions = { width: map.width, height: map.height };
  const savedChange = writeQueue.then(async () => {
    const previous = !move && room && room === onlineRoom ? await loadCampaign(id) : null;
    let savedMove = null;
    const saved = await patchCampaign(id, move ? (table) => {
      const patch = change(table);
      if (patch) savedMove = move;
      return patch;
    } : change, options);
    if (room && room === onlineRoom) {
      const delta = savedMove ? { move: savedMove } : previous && liveDelta(previous.table, saved.table, dimensions);
      if (delta) {
        onlineChanges.push(delta);
        requestOnlinePull();
      }
    }
    channel?.postMessage({ id });
    if (ticket === changeCount) {
      saveStatus('Saved locally', 'saved');
      if (!onlineRoom) void synchronizeCampaign();
    }
    return saved;
  });
  writeQueue = savedChange.catch((error) => {
    if (ticket === changeCount) saveStatus('Save unavailable', 'error', error.message);
  });
  return savedChange;
}

async function synchronizeCampaign() {
  if (!activeCampaign || workspace.inert || onlineGuest) return;
  const { id } = activeCampaign;
  const ticket = ++syncGeneration;
  const pending = writeQueue;
  const isCurrent = () => ticket === syncGeneration && pending === writeQueue && !workspace.inert;
  try {
    await pending;
    const campaign = await loadCampaign(id);
    if (!isCurrent() || !campaign) return;
    if (campaign.name !== activeCampaign.name) {
      activeCampaign.name = campaign.name;
      renderCampaignTitle();
      renderMapDetail();
    }
    if (!onlineRoom && campaign.updatedAt > lastAppliedAt && await restoreTable(campaign.table, isCurrent)) {
      lastAppliedAt = Math.max(lastAppliedAt, campaign.updatedAt);
    }
  } catch (error) {
    if (isCurrent()) saveStatus('Sync unavailable', 'error', error.message);
  }
}

function showOnline(text, error = false, retry = false) {
  $('live-status').textContent = text;
  $('live-status').hidden = !text;
  $('live-status').dataset.error = String(error);
  const button = $('live-retry');
  if (button) {
    button.hidden = !retry;
    button.disabled = navigator.onLine === false;
  }
  if (isGM) $('live-panel-status').textContent = text;
}

function renderInvitePlayers(selected = $('live-invite-player').value) {
  const select = $('live-invite-player');
  select.replaceChildren(new Option('Spectator (view only)', ''), ...state.players.map(({ id, name }) => new Option(name, id)));
  select.value = state.players.some(({ id }) => id === selected) ? selected : '';
}

function addCampaignPlayer(event) {
  event.preventDefault();
  if (!isGM || !activeCampaign) return;
  const field = $('live-player-name');
  const name = field.value.trim();
  if (!name) return;
  const player = { id: crypto.randomUUID(), name };
  state.players = [...state.players, player];
  markChanged({ players: state.players });
  field.value = '';
  renderInvitePlayers(player.id);
  updateInvite();
  $('live-panel-status').textContent = name + ' added.';
}

async function inviteRoomFriend(roomId, friendId, playerId) {
  const room = onlineRoom;
  if (!isGM || !room || room.id !== roomId) throw new Error('Start a live room to invite a friend.');
  const selected = state.players.find(({ id }) => id === playerId) ?? null;
  if (playerId && !selected) throw new Error('Choose an existing player slot or create a new one.');
  const { player } = await liveApi.inviteFriend(room, friendId, selected);
  if (onlineRoom === room && !state.players.some(({ id }) => id === player.id)) {
    state.players = [...state.players, player];
    renderInvitePlayers(player.id);
    updateInvite();
    render();
    await markChanged((table) => ({ players: (table.players ?? []).some(({ id }) => id === player.id)
      ? table.players : [...(table.players ?? []), player] }));
  }
  return player;
}

function updateInvite() {
  const link = $('live-invite');
  if (!onlineRoom?.inviteKey) {
    link.value = '';
    $('live-copy').disabled = true;
    return;
  }
  try {
    const playerId = $('live-invite-player').value;
    const key = playerId
      ? namedInvite?.room === onlineRoom && namedInvite.playerId === playerId ? namedInvite.key : null
      : onlineRoom.inviteKey;
    const url = inviteLink({ ...onlineRoom, inviteKey: key ?? onlineRoom.inviteKey }, $('live-site').value || location.href);
    link.value = key ? url : '';
    $('live-copy').disabled = false;
  } catch {
    link.value = '';
    $('live-copy').disabled = true;
  }
}

function updateOnlineControls() {
  updateLiveFeatures();
  $('live-start').hidden = Boolean(onlineRoom);
  $('live-end').hidden = !onlineRoom;
  $('live-invite-field').hidden = !onlineRoom;
  $('live-open').textContent = onlineRoom ? 'Live room' : 'Go live';
  if (isGM && activeCampaign) {
    $('player-window').href = onlineRoom ? inviteLink(onlineRoom) : '?campaign=' + encodeURIComponent(activeCampaign.id) + '&mode=player';
  }
  renderInvitePlayers();
  updateInvite();
}

function renderDiscordVoice() {
  tableCall.setDiscordVoice(onlineGuest && !onlineRoom ? null : state.discordVoiceUrl, Boolean(isGM && activeCampaign));
}

function updateLiveFeatures() {
  if (realtimeUpdates && realtimeUpdates.room !== onlineRoom) {
    realtimeUpdates.close();
    realtimeUpdates = null;
  }
  tableCall.setRoom(onlineRoom, isGM || namedVisionViewer);
  renderDiscordVoice();
  macros.refresh();
}

function updateRoomPlayer(packet) {
  const previousPlayer = onlinePlayerId;
  namedVisionViewer = Boolean(packet.playerName);
  onlinePlayerId = namedVisionViewer ? packet.playerId ?? onlinePlayerId : null;
  if (previousPlayer !== onlinePlayerId || packet.revision >= onlineColorRevision) {
    onlinePlayerColor = packet.playerColor ?? null;
    onlineColorRevision = packet.revision;
  }
  if (previousPlayer !== onlinePlayerId) {
    roomMessages = [];
    chatRevision = 0;
    chatHistoryReady = false;
  }
  $('table-mode').textContent = packet.playerName || 'Spectator';
  $('table-mode').title = packet.playerName ? 'Playing as ' + packet.playerName : 'Spectator mode';
  $('token-list-hint').textContent = packet.playerName ? 'You can move the tokens assigned to you.' : 'Spectator view. Select a token to locate it.';
  $('link-room-account').hidden = !packet.canLinkAccount;
  updateLiveFeatures();
}

let lastPingId;
let pingMarker;

function showMapPing(ping) {
  if (!ping || ping.mapVersion !== state.map.version || (ping.sceneId ?? null) !== state.sceneId || ping.id === lastPingId || Date.now() - ping.at > 6000) return;
  lastPingId = ping.id;
  pingMarker?.remove();
  const marker = document.createElement('span');
  marker.className = 'map-ping';
  marker.setAttribute('aria-hidden', 'true');
  marker.style.left = ping.x + 'px';
  marker.style.top = ping.y + 'px';
  $('world').append(marker);
  pingMarker = marker;
  setTimeout(() => marker.remove(), 4000);
}

async function pingMap(x, y) {
  const ping = { id: crypto.randomUUID(), x, y, mapVersion: state.map.version, sceneId: state.sceneId, at: Date.now() };
  showMapPing(ping);
  if (!onlineRoom) return;
  try {
    await liveApi.ping(onlineRoom, ping);
  } catch (error) {
    toast(error.message);
  }
}

function followMapView() {
  const focus = latestSharedView;
  if (!followSharedView || !focus || focus.id === lastSharedViewId || focus.sceneId !== state.sceneId
    || focus.mapKind !== state.map.kind || focus.mapVersion !== state.map.version) return;
  if (board.applyView(focus.view)) lastSharedViewId = focus.id;
}

async function shareMapView() {
  if (!isGM || !activeCampaign || workspace.inert) return;
  const view = board.captureView();
  if (!view) return;
  const focus = {
    id: crypto.randomUUID(), view, sceneId: state.sceneId, mapKind: state.map.kind, mapVersion: state.map.version,
  };
  channel?.postMessage({ id: activeCampaign.id, cameraFocus: focus });
  try {
    if (onlineRoom) await liveApi.shareView(onlineRoom, focus);
    toast('Map view shared.');
  } catch (error) {
    toast(error.status === 404 ? 'Live view sharing requires the updated room service.' : error.message);
  }
}

function clearOnlinePullTimer() {
  clearTimeout(onlineTimer);
  onlineTimer = null;
}

function offlineRoomStatus() {
  onlineFailures = Math.max(1, onlineFailures);
  const pending = isGM && onlineChanges.length ? ' GM changes are waiting to sync.' : '';
  showOnline(`Offline. The room will reconnect when you’re back online.${pending}`, true, true);
}

function scheduleOnlinePull() {
  clearOnlinePullTimer();
  if (!onlineRoom || navigator.onLine === false) return;
  const delay = onlineFailures ? Math.min(2000 * 2 ** (onlineFailures - 1), 15000) : 1500;
  onlineTimer = setTimeout(() => {
    onlineTimer = null;
    void pullOnline();
  }, delay);
}

function requestOnlinePull(immediate = false) {
  if (!onlineRoom) return;
  if (navigator.onLine === false) {
    offlineRoomStatus();
    return;
  }
  if (onlineFailures && !immediate) {
    if (!onlineTimer && !onlinePulling) scheduleOnlinePull();
    return;
  }
  if (onlinePulling) onlinePullRequested = Boolean(onlinePullRequested || immediate);
  else void pullOnline();
}

function watchMoves(room, config) {
  if (!config || realtimeUpdates?.room === room) return;
  const close = subscribeToMoves(config, (chatChanged) => {
    if (onlineRoom !== room) return;
    if (chatChanged) void refreshChat(room, { queueIfBusy: true });
    requestOnlinePull();
  });
  if (close) realtimeUpdates = { room, close };
}

async function receiveOnline(packet, stillCurrent) {
  const remote = packet.state;
  const changedMap = onlineGuest && (state.map.kind !== remote.mapKind || state.map.version !== remote.mapVersion
    || state.sceneId !== (remote.sceneId ?? null));
  const mapFile = changedMap && remote.mapKind === 'upload' ? await liveApi.map(onlineRoom, { lowData }) : state.mapFile;
  if (!stillCurrent()) return false;
  if (onlineGuest) {
    onlineCampaignRef = remote.campaignRef ?? null;
    updateRoomPlayer(packet);
  }
  const localTokens = isGM ? new Map(state.tokens.map((token) => [token.id, token])) : null;
  // Older live-room deployments can omit fields the GM already saved locally.
  const tokens = localTokens ? remote.tokens.map((token) => {
    const local = localTokens.get(token.id);
    if (!local) return token;
    const { hp, maxHp, initiative, turnRound, conditions, partyMemberId, characterId } = local;
    return { hp, maxHp, initiative, turnRound, conditions, partyMemberId, characterId, ...parseTokenCombat(local), ...token };
  }) : remote.tokens;
  const colors = new Map((packet.playerColors ?? []).map(({ id, color }) => [id, color]));
  const roster = state.players;
  const players = isGM && roster.some(({ id, color }) => colors.has(id) && (color ?? null) !== colors.get(id))
    ? roster.map((player) => colors.has(player.id) ? { ...player, color: colors.get(player.id) } : player)
    : roster;
  const table = isGM
    ? {
      ...snapshot(), tokens, players, characters: remote.characters ?? state.characters,
      movementPaused: remote.movementPaused ?? state.movementPaused,
      initialView: remote.initialView === undefined ? state.initialView : remote.initialView,
      sceneScale: remote.sceneScale ?? state.sceneScale,
      grid: { ...remote.grid, hiddenCells: remote.grid.hiddenCells ?? state.grid.hiddenCells ?? [] },
      vision: remote.vision ?? state.vision,
      jukebox: remote.jukebox ?? state.jukebox,
      annotations: remote.annotations ?? state.annotations,
      regions: remote.regions ?? state.regions,
    }
    : { ...remote, mapFile: remote.mapKind === 'upload' ? mapFile : null, [rollHistoryKey]: state[rollHistoryKey] };
  const previousTokens = isGM && (table.sceneId ?? null) === state.sceneId ? state.tokens : [];
  if (!isGM) latestSharedView = remote.cameraFocus ?? null;
  const downloadedMap = changedMap && remote.mapKind === 'upload' ? {
    ...await makeUploadMap(mapFile, remote.mapName, remote.mapVersion), width: remote.width, height: remote.height,
  } : null;
  if (!await restoreTable(table, stillCurrent, downloadedMap)) return false;
  if (previousTokens.length) {
    const old = new Map(previousTokens.map((token) => [token.id, token]));
    for (const token of state.tokens) {
      const previous = old.get(token.id);
      if (previous && (previous.x !== token.x || previous.y !== token.y)) announceRegions(previous, token);
    }
  }
  showMapPing(remote.ping);
  if (isGM) {
    writeQueue = writeQueue.then(() => stillCurrent() && patchCampaign(activeCampaign.id, {
      tokens, grid: table.grid, initialView: table.initialView, characters: table.characters, vision: table.vision, jukebox: table.jukebox,
      movementPaused: table.movementPaused,
      sceneScale: table.sceneScale,
      annotations: table.annotations, regions: table.regions,
      ...(players !== roster && { players }),
    }))
      .catch(() => saveStatus('Save unavailable', 'error'));
    await writeQueue;
  }
  return true;
}

async function flushOnline(room) {
  while (onlineChanges.length && onlineRoom === room) {
    const delta = onlineChanges[0];
    if (delta.move) {
      const { id, x, y, mapVersion, sceneId } = delta.move;
      try {
        const { previous } = await liveApi.move(room, id, x, y, mapVersion, sceneId);
        if (onlineRoom !== room) return;
        recordGMTokenMove(delta.move, previous, room);
        onlineChanges.shift();
        continue;
      } catch (error) {
        if (onlineRoom !== room) return;
        if (error.code === 'stale_move') {
          onlineChanges.shift();
          toast(error.message);
          continue;
        }
        if (error.status !== 404 || error.message !== 'Unknown live room action.') throw error;
      }
      // Earlier servers use a full room write for GM movement.
      delta.apply = (current) => {
        if ((current.sceneId ?? null) !== sceneId || current.mapVersion !== mapVersion) return current;
        return { ...current, tokens: current.tokens.map((token) => token.id === id ? { ...token, x, y } : token) };
      };
      delete delta.move;
    }
    if (delta.image) {
      if (!uploadedSceneMaps.has(`${room.id}/${delta.version}`)) await liveApi.uploadMap(room, delta.version, delta.image);
      delta.image = null;
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const latest = await liveApi.state(room);
      if (onlineRoom !== room) return;
      const next = delta.apply(latest.state);
      try {
        if (next !== latest.state) await liveApi.write(room, latest.revision, next);
        if (onlineRoom !== room) return;
        onlineChanges.shift();
        break;
      } catch (error) {
        if (error.status !== 409 || attempt === 4) throw error;
      }
    }
  }
}

function syncPendingRoomWrites(room) {
  if (onlineFlush?.room === room) return onlineFlush.task;
  const task = flushOnline(room).finally(() => {
    if (onlineFlush?.task === task) onlineFlush = null;
  });
  onlineFlush = { room, task };
  return task;
}

async function pullOnline() {
  const room = onlineRoom;
  if (!room || onlinePulling) return;
  clearOnlinePullTimer();
  if (navigator.onLine === false) {
    offlineRoomStatus();
    return;
  }
  if (activeTab === 'chat' || activeTab === 'dice' || lastChatRefresh.room !== room || lastChatRefresh.viewer !== chatAuthorId()
    || Date.now() - lastChatRefresh.at >= 15000) void refreshChat(room);
  onlinePulling = true;
  try {
    await writeQueue;
    if (room !== onlineRoom) return;
    await syncPendingRoomWrites(room);
    const localChange = changeCount;
    const packet = await liveApi.state(room, onlineRevision, onlineGuest ? onlinePlayerId ?? '' : undefined);
    const stillCurrent = () => room === onlineRoom && !workspace.inert && !onlineChanges.length
      && !pendingCharacterWrites && !pendingPlayerMoves && localChange === changeCount;
    if (room === onlineRoom) watchMoves(room, packet.realtime);
    if (!packet.unchanged && stillCurrent() && await receiveOnline(packet, stillCurrent)) onlineRevision = packet.revision;
    if (room === onlineRoom) {
      if (onlineFailures) void refreshChat(room, { queueIfBusy: true });
      else if (dice.animationsEnabled() && (diceFeed.room !== room || diceFeed.viewer !== chatAuthorId()
        || (packet.lastVisibleRoll && !diceFeed.seen.has(packet.lastVisibleRoll)))) void refreshChat(room);
      onlineFailures = 0;
      if (navigator.onLine === false) offlineRoomStatus();
      else showOnline('Live');
    }
  } catch (failure) {
    if (room !== onlineRoom) return;
    let error = failure;
    const lostAccess = ({ status }) => [401, 403, 404].includes(status);
    if (lostAccess(error) && error.action !== 'state' && navigator.onLine !== false) {
      try { await liveApi.state(room, onlineRevision); }
      catch (stateError) { error = stateError; }
      if (room !== onlineRoom) return;
    }
    if (error.action === 'state' && lostAccess(error)) {
      onlineRoom = null;
      onlineFailures = 0;
      onlineChanges.length = 0;
      updateOnlineControls();
      showOnline(error.status === 401 ? error.message : 'Room ended', true);
      if (isGM) markChanged({ onlineRoom: null });
      else {
        $('link-room-account').hidden = true;
        if (error.status === 401) {
          state.characters = [];
          state.tokens = [];
          roomMessages = [];
          namedVisionViewer = false;
          onlinePlayerId = null;
          $('table-mode').textContent = 'Signed out of room';
        }
        state.jukebox = defaultJukebox;
        state.regions = defaultRegions;
        render();
      }
      renderTableChat();
    } else if (navigator.onLine === false) {
      offlineRoomStatus();
    } else {
      onlineFailures = Math.min(onlineFailures + 1, 4);
      const pending = isGM && onlineChanges.length ? ' GM changes are waiting to sync.' : '';
      showOnline(`${error.message} Retrying room sync…${pending}`, true, true);
    }
  } finally {
    onlinePulling = false;
    if (onlinePullRequested !== null) {
      const immediate = onlinePullRequested;
      onlinePullRequested = null;
      requestOnlinePull(immediate);
    } else scheduleOnlinePull();
  }
}

async function startOnline() {
  if (onlineRoom || !activeCampaign || !isGM || onlineStarting) return;
  onlineStarting = true;
  $('live-start').disabled = true;
  showOnline('Starting live room…');
  workspace.inert = true;
  const room = makeRoom();
  try {
    await writeQueue;
    if (state.mapFile && !state.map.version) {
      state.map = { ...state.map, version: crypto.randomUUID() };
      await patchCampaign(activeCampaign.id, { mapVersion: state.map.version });
    }
    const target = toLiveState(snapshot(), state.map);
    const initial = state.mapFile ? { ...target, mapKind: 'blank', mapVersion: null } : target;
    const { revision } = await liveApi.create(room, activeCampaign.name, initial, activeCampaign.id);
    if (state.mapFile) {
      await liveApi.uploadMap(room, target.mapVersion, state.mapFile);
      await liveApi.write(room, revision, target);
    }
    await patchCampaign(activeCampaign.id, { onlineRoom: room });
    onlineRoom = room;
    onlineRevision = 0;
    onlineFailures = 0;
    updateOnlineControls();
    showOnline('Live');
    renderTableChat();
    if (dice.animationsEnabled()) void refreshChat(room);
    scheduleOnlinePull();
  } catch (error) {
    void liveApi.end(room).catch(() => {});
    showOnline(error.message, true);
  } finally {
    workspace.inert = false;
    $('live-start').disabled = false;
    onlineStarting = false;
  }
}

async function endOnline() {
  const room = onlineRoom;
  if (!room || !isGM || !window.confirm('End this live room? The player invite will stop working.')) return;
  $('live-end').disabled = true;
  try {
    await liveApi.end(room);
    onlineRoom = null;
    onlineFailures = 0;
    onlineChanges.length = 0;
    clearOnlinePullTimer();
    markChanged({ onlineRoom: null });
    updateOnlineControls();
    showOnline('Room ended');
    renderTableChat();
  } catch (error) {
    showOnline(error.message, true);
  } finally {
    $('live-end').disabled = false;
  }
}

async function joinOnline(room) {
  const packet = await liveApi.state(room);
  if (packet.playerName && !packet.playerId) {
    const fingerprint = async () => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(room.key));
      return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    };
    onlinePlayerId = await fingerprint();
  }
  onlineRoom = room;
  activeCampaign = { id: room.id, name: packet.name };
  updateLiveFeatures();
  document.body.dataset.view = 'player';
  document.title = packet.name + ' · Player · Tablewild';
  $('table-mode').textContent = 'Player mode';
  $('table-actions').hidden = false;
  $('save-status').hidden = true;
  workspace.hidden = false;
  try {
    await receiveOnline(packet, () => onlineRoom === room);
    $('handoff-open').hidden = !onlinePlayerId;
    onlineRevision = packet.revision;
    onlineFailures = 0;
    showOnline('Live');
    workspace.inert = false;
    watchMoves(room, packet.realtime);
    if (dice.animationsEnabled()) void refreshChat(room);
    scheduleOnlinePull();
  } catch (error) {
    onlineRoom = null;
    updateLiveFeatures();
    throw error;
  }
}

function drawHandoffQr(link) {
  const canvas = $('handoff-qr');
  if (typeof window.qrcode !== 'function') return;
  const qr = window.qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  const size = qr.getModuleCount();
  const scale = 4;
  canvas.width = canvas.height = (size + 8) * scale;
  const graphics = canvas.getContext('2d');
  graphics.fillStyle = '#fff';
  graphics.fillRect(0, 0, canvas.width, canvas.height);
  graphics.fillStyle = '#111';
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (qr.isDark(row, col)) graphics.fillRect((col + 4) * scale, (row + 4) * scale, scale, scale);
    }
  }
  canvas.hidden = false;
}

function setLowData(value) {
  lowData = value;
  $('low-data-mode').checked = value;
  try { localStorage.setItem(lowDataKey, JSON.stringify(value)); } catch {}
}

$('low-data-mode').checked = lowData;
$('low-data-mode').addEventListener('change', async ({ currentTarget }) => {
  setLowData(currentTarget.checked);
  const currentMap = state.map;
  const view = board.captureView();
  const room = onlineRoom;
  currentTarget.disabled = true;
  try {
    if (currentMap.kind === 'demo') {
      swapMap({ ...currentMap, url: lowData ? './assets/ashenwatch-low.webp' : STARTER_MAP.url }, null);
    } else if (onlineGuest && room && currentMap.kind === 'upload') {
      const blob = await liveApi.map(room, { lowData });
      const map = await makeUploadMap(blob, currentMap.name, currentMap.version);
      if (onlineRoom !== room || state.map !== currentMap) { URL.revokeObjectURL(map.url); return; }
      swapMap({ ...map, width: currentMap.width, height: currentMap.height }, blob);
    }
    if (view) board.applyView(view);
  } catch (error) { toast(error.message); }
  finally { currentTarget.disabled = false; }
});

$('handoff-open').addEventListener('click', () => {
  if (!onlineRoom || !onlinePlayerId || isGM) return;
  $('handoff-site-field').hidden = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  $('handoff-link-field').hidden = $('handoff-qr').hidden = true;
  $('handoff-link').value = '';
  $('handoff-status').textContent = '';
  $('handoff-dialog').showModal();
});
$('handoff-generate').addEventListener('click', async ({ currentTarget }) => {
  const room = onlineRoom;
  if (!room || !onlinePlayerId || isGM) return;
  const site = $('handoff-site-field').hidden ? location.href : $('handoff-site').value.trim();
  if (!site) { $('handoff-status').textContent = 'Enter the published Tablewild address to open on your other device.'; return; }
  currentTarget.disabled = true;
  $('handoff-status').textContent = 'Creating a one-time link…';
  try {
    handoffLink(room.id, '0'.repeat(64), site);
    const { token } = await liveApi.createHandoff(room, { ...characters.captureHandoff(), view: board.captureView(),
      sceneId: state.sceneId, mapVersion: state.map.version, selectedTokenId: state.selectedTokenId, lowData });
    if (onlineRoom !== room) return;
    const link = handoffLink(room.id, token, site);
    $('handoff-link').value = link;
    $('handoff-link-field').hidden = false;
    drawHandoffQr(link);
    $('handoff-status').textContent = 'Ready to scan or copy.';
  } catch (error) { $('handoff-status').textContent = error.message; }
  finally { currentTarget.disabled = false; }
});
$('handoff-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('handoff-link').value); $('handoff-status').textContent = 'Link copied.'; }
  catch { $('handoff-link').select(); }
});

function sendPlayerMove(id, x, y, previous) {
  const room = onlineRoom;
  const mapVersion = state.map.version;
  const sceneId = state.sceneId;
  pendingPlayerMoves += 1;
  onlinePlayerWrites = onlinePlayerWrites.then(async () => {
    if (onlineRoom !== room) return;
    try {
      await liveApi.move(room, id, x, y, mapVersion, sceneId);
      if (onlineRoom === room && state.sceneId === sceneId && state.map.version === mapVersion) {
        announceRegions(previous, { x, y });
      }
    } catch (error) {
      if (onlineRoom !== room) return;
      state.tokens = state.tokens.map((token) => token.id === id && token.x === x && token.y === y ? previous : token);
      render();
      toast(error.message);
      onlineRevision = 0;
    }
  }).finally(() => {
    pendingPlayerMoves -= 1;
    if (onlineRoom === room && !pendingPlayerMoves) requestOnlinePull();
  });
}

function toast(message) {
  clearTimeout(toastTimeout);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimeout = setTimeout(() => { $('toast').hidden = true; }, 4200);
}

function setError(id, message = '') {
  $(id).textContent = message;
  $(id).hidden = !message;
}

function renderCampaignTitle() {
  document.title = `${activeCampaign.name} · ${isGM ? 'GM' : 'Player'} · Tablewild`;
}

function renderMapDetail() {
  const mapDetail = state.mapFile
    ? `${state.map.width.toLocaleString()} × ${state.map.height.toLocaleString()} px`
    : state.map.kind === 'demo' ? 'Starter battlemap' : 'Blank scene';
  $('map-detail').textContent = activeCampaign ? `${activeCampaign.name} · ${mapDetail}` : mapDetail;
}

function render() {
  renderGMNotesWindow();
  $('map-title').textContent = state.map.name;
  renderMapDetail();
  $('blank-map-message').hidden = state.map.kind !== 'blank' || visibleTokens().length > 0;
  $('follow-view').hidden = role !== 'player';
  renderMovementPause();
  renderGridSettings();
  renderVisionSettings();
  jukebox.render(state.jukebox);
  renderTableChat();
  characters.render(state.characters, state.players);
  renderTokens();
  renderInitiative();
  handouts.render(state.handouts);
  library?.render(state.library, state.characters);
  artwork?.render(state.assets);
  annotations.render(isGM ? state.annotations : annotationsForPlayer(state.annotations, state.handouts.map(({ id }) => id)), state.handouts);
  regions.render(state.regions);
  renderBoard();
}

function currentGrid() {
  if (gridShapeDraft) {
    return { ...state.grid, visible: true, opacity: Math.max(0.22, state.grid.opacity), hiddenCells: gridShapeDraft.cells };
  }
  return gridDraft ?? state.grid;
}

function renderBoard() {
  const viewer = onlineGuest ? (onlinePlayerId ?? 'spectator') : 'local';
  const visionFrame = {
    vision: state.vision, gridSize: state.grid.size, origins: visionOrigins(),
    key: JSON.stringify([activeCampaign?.id, viewer, state.sceneId, state.map.version, state.map.kind]),
    cover: !isGM || previewVision, remember: !isGM && Boolean(activeCampaign), editor: isGM && activeTab === 'vision' && !previewVision, tool: visionTool,
  };
  const tokens = isGM && !previewVision ? state.tokens : tokensInView();
  board.render({ ...state, grid: currentGrid(), visionFrame,
    tokens: tokens.map((token) => ({ ...playerOptions.tokenAppearance(token), color: tokenDisplayColor(token), movable: !previewVision && canMoveToken(token),
      aura: previewVision && token.aura?.visibility === 'gm' ? null : token.aura })) });
}

function floorCell(pixel, offset) {
  return Math.floor((pixel - offset) / currentGrid().size) + 1;
}

function showCoordinates(x, y) {
  const { offsetX, offsetY } = currentGrid();
  $('board-coordinates').textContent = x === null
    ? '—'
    : `Col ${floorCell(x, offsetX)}, row ${floorCell(y, offsetY)}`;
}

function setTab(name, focus = false) {
  if (!tabNames.includes(name)) return;
  const mapTabs = ['vision', 'annotate', 'regions'];
  const updateVisionView = mapTabs.includes(activeTab) || mapTabs.includes(name);
  if (activeTab !== name && mode === 'vision') setMode('select');
  if (activeTab === 'grid' && name !== 'grid') stopGridTool();
  if (activeTab === 'vision' && name !== 'vision') {
    previewVision = false;
    $('vision-preview').checked = false;
    if (mode === 'vision') setMode('select');
  }
  activeTab = name;
  for (const tabName of tabNames) {
    const selected = tabName === activeTab;
    const tab = $(`${tabName}-tab`);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $(`${tabName}-panel`).hidden = !selected;
    if (selected && focus) tab.focus();
  }
  $('grid-tool').setAttribute('aria-pressed', String(name === 'grid'));
  if (name === 'chat') chat.syncViewport();
  if ((name === 'chat' || name === 'dice') && onlineRoom) void refreshChat(onlineRoom);
  if (updateVisionView) renderBoard();
}

function setMode(nextMode) {
  mode = nextMode;
  if (mode !== 'vision') visionTool = null;
  board.setMode(mode);
  $('select-tool').setAttribute('aria-pressed', String(mode === 'select'));
  $('pan-tool').setAttribute('aria-pressed', String(mode === 'pan'));
  $('ping-tool').setAttribute('aria-pressed', String(mode === 'ping'));
  const measuring = mode === 'ruler';
  $('ruler-tool').setAttribute('aria-pressed', String(measuring));
  $('ruler-settings').hidden = !measuring;
  $('vision-banner').hidden = mode !== 'vision';
  for (const button of document.querySelectorAll('[data-vision-tool]')) {
    button.setAttribute('aria-pressed', String(button.dataset.visionTool === visionTool));
  }
  updateBoardLabel();
}

function selectTool(nextMode) {
  stopGridTool();
  setMode(nextMode);
}

function toggleRuler() {
  selectTool(mode === 'ruler' ? 'select' : 'ruler');
  if (mode === 'ruler') $('ruler-mode').focus({ preventScroll: true });
}

function updateRulerOptions() {
  const shape = $('ruler-mode').value;
  const isRoute = shape === 'route';
  $('ruler-width-field').hidden = shape !== 'beam' && shape !== 'ring';
  updateRulerUnit();
  $('ruler-undo').hidden = !isRoute;
  $('ruler-cue').textContent = isRoute ? 'Click or tap each point along the route.' : 'Drag on the map to measure.';
  updateBoardLabel();
  board.setRulerOptions({ shape, width: rulerWidth, snap: $('ruler-snap').checked });
}

function updateRulerUnit() {
  $('ruler-width-label').textContent = `${$('ruler-mode').value === 'ring' ? 'Thickness' : 'Width'} (${state.sceneScale.unit})`;
}

function updateBoardLabel() {
  const cues = {
    ruler: $('ruler-cue').textContent,
    vision: $('vision-cue').textContent,
    'grid-shape': 'Click or drag across squares. Use the arrow keys to move the brush and Space to paint.',
  };
  const cue = cues[mode] ?? 'Drag to pan.';
  $('viewport').setAttribute('aria-label', `Battlemap. ${cue} Use the mouse wheel to zoom.`);
}

const visionCues = {
  wall: 'Drag to draw a wall that blocks sight and movement.',
  barrier: 'Drag to draw a barrier that blocks movement.',
  door: 'Drag to draw a closed door.',
  'toggle-door': 'Click a door to open or close it.',
  light: 'Drag from the light source to set its radius.',
  remove: 'Click a wall, light, or fog area to remove it.',
  reveal: 'Drag a rectangle to reveal an area.',
  hide: 'Drag a rectangle to conceal an area.',
};

function renderVisionSettings() {
  const { fog, ambient, sight, walls, lights, areas } = state.vision;
  $('vision-fog').checked = fog;
  $('vision-ambient').checked = ambient;
  $('vision-sight').value = sight;
  $('vision-preview').checked = previewVision;
  $('vision-count').textContent = [`${walls.length} walls and barriers`, `${lights.length} lights`, `${areas.length} fog areas`].join(' · ');
}

function changeJukebox(value) {
  if (!isGM || !activeCampaign || workspace.inert) return;
  state.jukebox = parseJukebox(value);
  jukebox.render(state.jukebox);
  markChanged({ jukebox: state.jukebox });
}

function canPostChat() {
  return isGM || (onlineGuest ? onlineRoom && namedVisionViewer : Boolean(activeCampaign));
}

function chatRecipients() {
  if (!isGM) return [{ id: 'gm', name: 'GM' }];
  return onlineRoom ? state.players : [{ id: 'local-player', name: 'Player view' }];
}

function chatAuthorId() {
  if (isGM) return 'gm';
  return onlineGuest ? onlinePlayerId : 'local-player';
}

function currentChatMessages() {
  const roomId = onlineRoom?.id ?? null;
  if (roomId !== chatRoomId) {
    chatRoomId = roomId;
    chatRevision = 0;
    chatHistoryReady = false;
    roomMessages = [];
  }
  return onlineRoom || onlineGuest ? roomMessages : chatForViewer(state.localChat, isGM ? 'gm' : 'local-player');
}

function renderTableChat(roomStatus) {
  const messages = currentChatMessages();
  const viewer = chatAuthorId();
  const owned = isGM ? [] : state.tokens.filter((token) => token.playerMovable);
  const token = owned.find((item) => item.characterId) ?? owned[0];
  const fallbackColor = token ? colorForInput(token.color) : isGM ? '#bfa5ff' : '#77d7be';
  dice.setColorContext(onlinePlayerColor, fallbackColor, Boolean(onlineGuest && onlineRoom && viewer));
  const speakerChoices = canPostChat() ? state.characters.filter(({ ownerId }) => viewer === 'gm' || ownerId === viewer)
    .map(({ id, fields }) => ({ id, name: fields.name })) : [];
  const target = selectedToken();
  const saveCharacter = speakerChoices.find(({ id }) => id === target?.characterId)
    ?? (!isGM && speakerChoices.length === 1 ? speakerChoices[0] : null);
  const sharedTitles = new Map(sharedHandouts(state.handouts).map(({ id, title }) => [id, title]));
  chat.render(messages.map((entry) => entry.kind === 'text' && entry.authorId === 'gm' && entry.handoutId
    ? { ...entry, kind: 'handout', handoutTitle: sharedTitles.get(entry.handoutId) } : entry), {
    canPost: Boolean(canPostChat()),
    recipients: chatRecipients(),
    speakers: speakerChoices,
    target: isGM ? target : null,
    saveCharacter,
    chatScope: JSON.stringify([activeCampaign?.id, onlineRoom?.id, viewer]),
    viewer,
    historyReady: !onlineRoom || chatHistoryReady,
    roomStatus: roomStatus ?? (onlineGuest && !onlineRoom ? 'Room ended.'
      : !canPostChat() && onlineGuest ? 'Spectator chat is view-only.' : ''),
  });
  dice.setSharedRolls(messages, Boolean(onlineRoom));
}

async function setMyPlayerColor(value) {
  const room = onlineRoom;
  const playerId = onlinePlayerId;
  if (!onlineGuest || !room || !playerId) throw new Error('Join a live room as a named player to set your color.');
  const { color, revision } = await liveApi.setPlayerColor(room, value);
  if (onlineRoom !== room || onlinePlayerId !== playerId) return;
  if (revision >= onlineColorRevision) {
    onlinePlayerColor = color;
    onlineColorRevision = revision;
  }
  render();
  requestOnlinePull();
}

function showNewLiveRoll(room, viewer, entries) {
  const rolls = entries.filter((entry) => entry.kind === 'roll' && !entry.hidden && entry.result);
  const sameViewer = diceFeed.room === room && diceFeed.viewer === viewer;
  const incoming = sameViewer && rolls.filter((entry) => entry.authorId !== viewer && !diceFeed.seen.has(entry.id));
  diceFeed = { room, viewer, seen: new Set(rolls.map(({ id }) => id)) };
  if (incoming) for (const roll of incoming) dice.animate(roll.result, roll.authorName);
}

async function refreshChat(room, { queueIfBusy = false } = {}) {
  const viewer = chatAuthorId();
  if (chatLoading?.room === room && chatLoading.viewer === viewer) {
    chatLoading.refreshAgain ||= queueIfBusy;
    return;
  }
  const request = { room, viewer, refreshAgain: false };
  chatLoading = request;
  lastChatRefresh = { room, viewer, at: Date.now() };
  const isCurrent = () => onlineRoom === room && chatAuthorId() === viewer && chatLoading === request;
  try {
    const result = await liveApi.chat(room);
    if (!isCurrent()) return;
    currentChatMessages();
    if (Array.isArray(result.messages) && result.revision >= chatRevision) {
      roomMessages = result.messages;
      chatRevision = result.revision;
      chatHistoryReady = true;
      showNewLiveRoll(room, viewer, result.messages);
      renderTableChat();
    }
  } catch (error) {
    if (isCurrent()) renderTableChat(error.status === 404 ? 'Live chat requires the updated room function.' : error.message);
  } finally {
    if (chatLoading === request) {
      const refreshAgain = request.refreshAgain && isCurrent();
      chatLoading = null;
      if (refreshAgain) void refreshChat(room);
    }
  }
}

async function postChat(input) {
  if (!canPostChat()) throw new Error('Chat posting requires a named invite.');
  const draft = { ...input, id: crypto.randomUUID() };
  const handoutLink = draft.kind === 'handout';
  if (handoutLink && (!isGM || workspace.inert)) throw new Error('Open the campaign in GM mode to post handouts.');
  const viewer = chatAuthorId();
  if (onlineRoom) {
    const room = onlineRoom;
    const sheetAction = draft.kind === 'sheet-action' || draft.kind === 'apply-sheet-action';
    if (sheetAction || handoutLink) {
      if (isGM) {
        await writeQueue;
        await syncPendingRoomWrites(room);
      } else await onlinePlayerWrites;
      if (room !== onlineRoom) throw new Error('The live room changed.');
    }
    let response;
    try { response = await liveApi.postChat(room, draft); }
    catch (error) {
      if (handoutLink && error.status === 400 && error.message === 'Choose a valid chat or roll mode.') {
        throw new Error('Posting handouts to live chat requires an updated room service.');
      }
      throw error;
    }
    const { entry, revision } = response;
    if (onlineRoom === room && chatAuthorId() === viewer) {
      currentChatMessages();
      if (entry && revision >= chatRevision) {
        const index = roomMessages.findIndex(({ id }) => id === entry.id);
        if (index !== -1) roomMessages = roomMessages.map((item, position) => position === index ? entry : item);
        else if (draft.kind !== 'reaction') roomMessages = [...roomMessages, entry].slice(-chatLimit);
        chatRevision = revision;
      }
      renderTableChat();
      void refreshChat(room, { queueIfBusy: true });
      if (sheetAction) requestOnlinePull();
    }
    return entry;
  }
  if (draft.kind === 'sheet-action' || draft.kind === 'apply-sheet-action') {
    if (!isGM || workspace.inert) throw new Error('Open the campaign or join as the assigned player.');
    const author = { id: viewer, name: 'GM' };
    let entry, patch;
    const saved = await markChanged((table) => {
      const log = table.localChat ?? [];
      if (draft.kind === 'sheet-action') {
        const result = runSheetAction(table, draft, author);
        if (!result) throw new Error('The character sheet is unavailable.');
        ({ entry, ...patch } = result);
        return { ...patch, localChat: [...log, entry].slice(-chatLimit) };
      }
      const original = log.find(({ id }) => id === draft.entryId);
      const result = applySheetAction(table, original, draft);
      if (!result) return null;
      ({ entry, ...patch } = result);
      return { ...patch, localChat: log.map((message) => message === original ? entry : message) };
    });
    state.localChat = saved.table.localChat ?? [];
    if (patch?.characters) state.characters = saved.table.characters;
    if (patch?.tokens && (saved.table.sceneId ?? null) === state.sceneId) state.tokens = saved.table.tokens;
    render();
    return entry && chatForViewer([entry], viewer)[0];
  }
  if (draft.kind === 'reaction') {
    const saved = await markChanged((table) => {
      const result = applyChatReaction(table.localChat ?? [], draft, viewer);
      if (!result) throw new Error('That message is unavailable.');
      return result.changed ? { localChat: result.entries } : null;
    });
    state.localChat = saved.table.localChat ?? [];
    renderTableChat();
    return;
  }
  const author = { id: viewer, name: isGM ? 'GM' : 'Player' };
  let entry;
  const saved = await markChanged((table) => {
    entry = makeChatEntry(draft, author, {
      canWhisper: (target) => chatRecipients().some(({ id }) => id === target),
      allowSpeaker: (speakerId) => chatSpeaker(table.characters, speakerId, viewer),
      handouts: table.handouts,
    });
    return { localChat: [...(table.localChat ?? []), entry].slice(-chatLimit) };
  });
  state.localChat = saved.table.localChat;
  renderTableChat();
  return chatForViewer([entry], author.id)[0];
}

async function postDiceRoll(expression, mode, label) {
  if (!canPostChat()) return evaluateRoll(expression, { mode });
  const audience = $('dice-audience').value;
  const entry = await postChat({ kind: 'roll', audience, expression, mode, label, diceColor: dice.color() });
  return entry?.hidden ? null : entry?.result;
}

async function useCharacterAction(characterId, actionId, castAt) {
  if (actionId === 'rest:short' || actionId === 'rest:long') {
    if (workspace.inert) throw new Error('Wait for the current scene to load.');
    const entry = await postChat({ kind: 'sheet-action', audience: 'self', characterId, actionId, hitDice: castAt });
    return entry.text;
  }
  if (actionId !== 'initiative') return sendCharacterAction(characterId, actionId, castAt);
  const linked = visibleTokens().filter((token) => token.characterId === characterId);
  const token = linked.find(({ id }) => id === state.selectedTokenId) ?? (linked.length === 1 ? linked[0] : null);
  if (!token && linked.length > 1) throw new Error('Select the linked token that should roll initiative.');
  return sendCharacterAction(characterId, actionId, 0, token);
}

async function sendCharacterAction(characterId, actionId, castAt, token) {
  if (workspace.inert) throw new Error('Wait for the current scene to load.');
  const initiative = actionId === 'initiative';
  const entry = await postChat({ kind: 'sheet-action', characterId, actionId, castAt,
    audience: initiative ? 'public' : $('dice-audience').value, mode: dice.mode(), diceColor: dice.color(),
    tokenId: token?.id, sceneId: state.sceneId, mapVersion: state.map.version });
  if (entry?.result) dice.animate(entry.result);
  if (!entry || entry.hidden) return 'Blind roll sent to the GM.';
  return [entry.label, explainAction(entry.action), initiative && !token ? 'Roll only, no linked token in this scene' : ''].filter(Boolean).join(' · ');
}

function updateVision(patch) {
  if (!isGM || !activeCampaign || workspace.inert) return;
  try {
    const sceneId = state.sceneId;
    state.vision = parseVision({ ...state.vision, ...patch });
    render();
    markChanged((table) => (table.sceneId ?? null) === sceneId ? { vision: parseVision({ ...defaultVision, ...table.vision, ...patch }) } : null);
  } catch (error) {
    renderVisionSettings();
    toast(error.message);
  }
}

function startVisionTool(tool) {
  startMapTool(tool, 'vision');
}

function startMapTool(tool, tab) {
  if (!isGM || !activeCampaign || workspace.inert) return;
  stopGridTool();
  setTab(tab);
  previewVision = false;
  visionTool = tool;
  const cues = {
    'annotation-line': 'Drag across the map to draw a line.',
    'annotation-rect': 'Drag across the map to draw a rectangle.',
    'annotation-text': 'Click the map to place a label.',
    'annotation-pin': 'Click the map to place the selected handout.',
    'annotation-remove': 'Click a drawing, label, or pin to remove it.',
    'annotation-open': 'Click a handout pin to open it.',
    'region-area': 'Drag a rectangle to mark a scene region.',
    'region-audio': 'Drag from the emitter to set its audio radius.',
  };
  $('vision-cue').textContent = visionCues[tool] ?? cues[tool] ?? '';
  setMode('vision');
  renderVisionSettings();
  renderBoard();
  revealMap();
}

function editVisionOnMap(from, to, moved, tolerance) {
  if (mode !== 'vision' || !visionTool) return;
  const { vision } = state;
  const tool = visionTool;
  try {
    if (tool.startsWith('annotation-')) return annotations.place(tool, from, to, moved, tolerance);
    if (tool.startsWith('region-')) return regions.place(tool, from, to, moved, tolerance);
  } catch (error) {
    toast(error.message);
    return;
  }
  if (tool === 'remove' || tool === 'toggle-door') {
    const match = visionObjectAt(vision, to, tolerance, tool === 'toggle-door');
    if (!match) return;
    const { key, item } = match;
    const list = tool === 'remove' ? vision[key].filter(({ id }) => id !== item.id)
      : vision.walls.map((wall) => wall.id === item.id ? { ...wall, open: !wall.open } : wall);
    updateVision({ [key]: list });
    return;
  }
  if (!moved) return;
  const id = crypto.randomUUID();
  const a = { x: rounded(from.x), y: rounded(from.y) };
  const b = { x: rounded(to.x), y: rounded(to.y) };
  if (tool === 'light') {
    updateVision({ lights: [...vision.lights, { id, ...a, radius: Math.max(1, rounded(Math.hypot(b.x - a.x, b.y - a.y))) }] });
  } else if (tool === 'reveal' || tool === 'hide') {
    updateVision({ fog: true, areas: [...vision.areas, {
      id, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
      width: Math.max(1, Math.abs(b.x - a.x)), height: Math.max(1, Math.abs(b.y - a.y)), reveal: tool === 'reveal',
    }] });
  } else {
    updateVision({ walls: [...vision.walls, { id, a, b, kind: tool, open: false }] });
  }
}

function updateSceneTools(key, value) {
  if (!isGM || !activeCampaign || workspace.inert) return;
  const sceneId = state.sceneId;
  state[key] = value;
  render();
  markChanged((table) => (table.sceneId ?? null) === sceneId ? { [key]: value } : null);
}

function openMapPin(point, tolerance) {
  if ((isGM && !previewVision) || visiblePoint(state.vision, state.grid.size, visionOrigins(), point)) {
    return annotations.openPinAt?.(point, tolerance) ?? false;
  }
  return false;
}

function drawSceneOverlays(camera, preview) {
  if (!camera.width || !camera.height) return;
  annotations.drawMap(camera, preview?.tool?.startsWith('annotation-') ? preview : null);
  const canvas = $('region-editor');
  const mapRegions = isGM ? state.regions.regions : state.regions.regions.filter(({ kind }) => kind === 'area');
  canvas.hidden = isGM ? activeTab !== 'regions' : !mapRegions.length;
  if (canvas.hidden) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(camera.width * ratio), height = Math.round(camera.height * ratio);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, camera.width, camera.height);
  regions.drawMap({ camera, preview: preview?.tool?.startsWith('region-') ? preview : null, ctx, regions: mapRegions });
}

function announceRegions(from, to) {
  const entries = regionTransitionEvents(state.regions.regions, from, to);
  if (entries.length) toast(`${from.name} entered ${entries.map(({ label }) => label || 'a region').join(', ')}`);
}

function renderGridSettings() {
  const grid = currentGrid();
  $('grid-visible').checked = grid.visible;
  $('grid-snap').checked = grid.snap;
  $('grid-size').value = rounded(grid.size);
  $('grid-x').value = rounded(grid.offsetX);
  $('grid-y').value = rounded(grid.offsetY);
  const opacity = Math.round(grid.opacity * 100);
  $('grid-opacity').value = opacity;
  $('grid-opacity-value').textContent = `${opacity}%`;
  $('grid-readout').textContent = grid.visible ? `${rounded(grid.size)} px grid` : 'Grid hidden';
  const erased = grid.hiddenCells?.length ?? 0;
  const shapeCount = `${erased} ${erased === 1 ? 'square' : 'squares'} erased`;
  if ($('grid-shape-count').textContent !== shapeCount) $('grid-shape-count').textContent = shapeCount;
}

function updateGrid(patch) {
  if (!isGM || !activeCampaign) return;
  if (gridDraft) {
    previewGridAdjustment(patch);
    return;
  }
  if (gridShapeDraft) finishGridShape();
  state.grid = { ...state.grid, ...patch };
  renderGridSettings();
  renderBoard();
  markChanged({ grid: state.grid });
}

function stopGridTool() {
  if (mode === 'align') stopAlignment();
  if (mode === 'grid-edit') finishGridAdjustment();
  if (mode === 'grid-shape') finishGridShape();
}

function startGridShape() {
  if (!isGM || !activeCampaign || gridShapeDraft) return;
  stopGridTool();
  setTab('grid');
  const cells = state.grid.hiddenCells ?? [];
  gridShapeDraft = { initial: cells, cells };
  setMode('grid-shape');
  setGridShapeBrush('erase');
  $('grid-shape-banner').hidden = false;
  $('shape-grid').setAttribute('aria-pressed', 'true');
  renderGridSettings();
  renderBoard();
  revealMap();
}

function setGridShapeBrush(brush) {
  board.setGridBrush(brush);
  $('grid-brush-erase').setAttribute('aria-pressed', String(brush === 'erase'));
  $('grid-brush-restore').setAttribute('aria-pressed', String(brush === 'restore'));
}

function previewGridShape(cells, limit) {
  if (!gridShapeDraft) return;
  if (cells) {
    gridShapeDraft.cells = cells;
    renderGridSettings();
    renderBoard();
  }
  if (limit) toast('This scene has reached its erased-square limit.');
}

function finishGridShape(apply = false, focus = false) {
  if (!gridShapeDraft) return;
  const { cells, initial } = gridShapeDraft;
  gridShapeDraft = null;
  setMode('select');
  $('grid-shape-banner').hidden = true;
  $('shape-grid').setAttribute('aria-pressed', 'false');
  if (apply && cells !== initial) {
    updateGrid({ hiddenCells: cells });
    toast('Grid shape saved');
  } else {
    renderGridSettings();
    renderBoard();
  }
  if (focus) $('viewport').focus({ preventScroll: true });
}

function startGridAdjustment() {
  if (!isGM || !activeCampaign || gridDraft) return;
  stopGridTool();
  setTab('grid');
  gridDraft = { ...state.grid, visible: true };
  setMode('grid-edit');
  $('grid-adjust-banner').hidden = false;
  $('adjust-grid').setAttribute('aria-pressed', 'true');
  renderGridSettings();
  renderBoard();
  revealMap();
}

function previewGridAdjustment(patch) {
  if (!gridDraft) return;
  gridDraft = { ...gridDraft, ...patch };
  renderGridSettings();
  renderBoard();
}

function finishGridAdjustment(apply = false, focus = false) {
  if (!gridDraft) return;
  const adjusted = gridDraft;
  gridDraft = null;
  setMode('select');
  $('grid-adjust-banner').hidden = true;
  $('adjust-grid').setAttribute('aria-pressed', 'false');
  if (apply) {
    const size = rounded(adjusted.size);
    updateGrid({
      ...adjusted,
      size,
      offsetX: rounded(adjusted.offsetX % size),
      offsetY: rounded(adjusted.offsetY % size),
    });
    toast('Grid adjustment saved');
  } else {
    renderGridSettings();
    renderBoard();
  }
  if (focus) $('viewport').focus({ preventScroll: true });
}

function setPhoneView(view) {
  workspace.dataset.phoneView = view;
  $('phone-map').setAttribute('aria-pressed', String(view === 'map'));
  $('phone-controls').setAttribute('aria-pressed', String(view === 'controls'));
  if (activeTab === 'chat') chat.syncViewport();
}

function revealControls() {
  setPhoneView('controls');
  const tab = $(`${activeTab}-tab`);
  tab.focus({ preventScroll: true });
  tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function revealMap() {
  setPhoneView('map');
  const viewport = $('viewport');
  viewport.focus({ preventScroll: true });
  viewport.scrollIntoView({ block: 'nearest' });
}

function stopAlignment() {
  state.alignmentPoints = [];
  setMode('select');
  $('alignment-banner').hidden = true;
  $('calibrate-grid').disabled = false;
  renderBoard();
}

function startAlignment() {
  if (!isGM || !activeCampaign) return;
  stopGridTool();
  setTab('grid');
  setMode('align');
  state.alignmentPoints = [];
  $('alignment-banner').hidden = false;
  $('calibrate-grid').disabled = true;
  $('alignment-cue').textContent = 'Click the first grid intersection.';
  renderBoard();
  revealMap();
}

function alignmentDistance([start, end]) {
  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  return { distance: Math.max(dx, dy), drift: Math.min(dx, dy), axis: dx >= dy ? 'horizontal' : 'vertical' };
}

function takeAlignmentPoint(x, y) {
  if (mode !== 'align' || state.alignmentPoints.length >= 2) return;
  const points = [...state.alignmentPoints, { x, y }];
  if (points.length === 1) {
    state.alignmentPoints = points;
    $('alignment-cue').textContent = 'Click another intersection in the same row or column.';
    renderBoard();
    return;
  }

  const { axis, distance, drift } = alignmentDistance(points);
  if (distance < 8 || drift > Math.max(7, distance * 0.15)) {
    $('alignment-cue').textContent = 'Choose a farther intersection in the same row or column.';
    return;
  }

  state.alignmentPoints = points;
  renderBoard();
  $('alignment-distance-help').textContent = `The ${axis} distance is ${Math.round(distance)} map pixels. Enter how many grid squares it spans.`;
  $('alignment-squares').value = Math.max(1, Math.round(distance / state.grid.size));
  setError('alignment-error');
  $('alignment-dialog').showModal();
  $('alignment-squares').select();
}

function rounded(value) {
  return Math.round(value * 10) / 10;
}

function offsetInCell(value, size) {
  return (value % size + size) % size;
}

function completeAlignment(event) {
  event.preventDefault();
  const firstPoint = state.alignmentPoints[0];
  const { distance } = alignmentDistance(state.alignmentPoints);
  const size = rounded(distance / $('alignment-squares').valueAsNumber);
  if (!Number.isFinite(size) || size < 8 || size > 512) {
    setError('alignment-error', 'The resulting cell size must be between 8 and 512 map pixels.');
    return;
  }
  updateGrid({
    size,
    offsetX: rounded(offsetInCell(firstPoint.x, size)),
    offsetY: rounded(offsetInCell(firstPoint.y, size)),
    visible: true,
  });
  $('alignment-dialog').close();
  toast('Grid aligned');
}

function initials(name) {
  return name.trim().split(/\s+/u).slice(0, 2).map((word) => Array.from(word)[0]).join('').toUpperCase();
}

function makeTokenRow(id) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  const avatar = document.createElement('span');
  const text = document.createElement('span');
  const name = document.createElement('span');
  const detail = document.createElement('span');
  button.type = 'button';
  button.className = 'token-row';
  avatar.className = 'token-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  text.className = 'token-row-text';
  name.className = 'token-row-name';
  detail.className = 'token-row-detail';
  text.append(name, detail);
  button.append(avatar, text);
  item.append(button);
  button.addEventListener('click', () => selectToken(id));
  $('token-list').append(item);
  return { item, button, avatar, name, detail, image: null, portrait: null };
}

function visionOrigins() {
  const publicTokens = state.tokens.filter((token) => !token.gmOnly);
  if (onlineGuest) return publicTokens.filter((token) => namedVisionViewer ? token.playerMovable : token.partyVision);
  const assigned = publicTokens.filter((token) => tokenControllerId(token, state.characters));
  return assigned.length ? assigned : publicTokens;
}

function tokensInView() {
  const origins = visionOrigins();
  const own = new Set(origins.map(({ id }) => id));
  return state.tokens.filter((token) => !token.gmOnly && (own.has(token.id)
    || visiblePoint(state.vision, state.grid.size, origins, token)));
}

function visibleTokens() {
  return isGM ? state.tokens : tokensInView();
}

function canMoveToken(token) {
  return Boolean(token && !movementRestriction(token, isGM, state.movementPaused)
    && (isGM || (onlineGuest && onlineRoom && !token.gmOnly && token.playerMovable)));
}

function tokenDisplayColor(token) {
  if (onlineGuest) return token.playerMovable ? onlinePlayerColor ?? token.color : token.color;
  const controller = tokenControllerId(token, state.characters);
  return state.players.find(({ id }) => id === controller)?.color ?? token.color;
}

function renderTokens() {
  const list = $('token-list');
  const tokens = visibleTokens();
  const tokenIds = new Set(tokens.map(({ id }) => id));
  for (const [id, row] of tokenButtons) {
    if (!tokenIds.has(id)) {
      row.item.remove();
      tokenButtons.delete(id);
    }
  }
  list.querySelector('.empty-tokens')?.remove();
  if (!tokens.length) {
    const empty = document.createElement('li');
    empty.className = 'empty-tokens';
    empty.textContent = isGM ? 'Add a token to place it on the map.' : 'There are no visible tokens on this map yet.';
    list.append(empty);
  }
  for (const token of tokens) {
    const appearance = playerOptions.tokenAppearance(token);
    let row = tokenButtons.get(token.id);
    if (!row) {
      row = makeTokenRow(token.id);
      tokenButtons.set(token.id, row);
    }
    row.button.setAttribute('aria-pressed', String(token.id === state.selectedTokenId));
    row.avatar.style.setProperty('--token-color', tokenDisplayColor(token));
    row.name.textContent = token.name;
    const size = token.size === 1 ? '1 square' : `${token.size === 0.5 ? '½' : token.size} squares`;
    const controllerId = tokenControllerId(token, state.characters);
    const controller = state.players.find(({ id }) => id === controllerId);
    const access = isGM
      ? token.gmOnly ? 'GM only' : controller?.name ?? 'GM'
      : token.playerMovable ? 'Your token' : 'View only';
    const { hp, maxHp, tempHp } = currentTokenHealth(token);
    const health = (maxHp ? ` · ${hp}/${maxHp} HP` : '') + (tempHp ? ` · ${tempHp} temp HP` : '');
    row.detail.textContent = `${size} · ${access}${health}${token.movementLocked ? ' · Locked' : ''}`;
    if (appearance.image) {
      if (!row.portrait) {
        row.portrait = document.createElement('img');
        row.portrait.alt = '';
        row.avatar.replaceChildren(row.portrait);
      }
      if (row.image !== appearance.image) row.portrait.src = appearance.image;
      row.image = appearance.image;
    } else {
      row.portrait = null;
      row.image = null;
      row.avatar.textContent = appearance.personalPortraitMode === 'neutral' ? '●' : initials(token.name);
    }
  }
  $('token-actions').hidden = !state.selectedTokenId;
  $('open-token-sheet').hidden = !characters.has(selectedToken()?.characterId);
  renderTokenHealthForm();
  renderUndoMove();
  conditionEditor?.render(selectedToken());
  partyTools?.render();
}

function currentTokenHealth(token) {
  return tokenHealth(token, state.characters.find(({ id }) => id === token?.characterId));
}

function renderTokenHealthForm() {
  const form = $('token-health-form');
  const token = selectedToken();
  form.hidden = !isGM || !token;
  if (form.hidden) return;
  const { maxHp } = currentTokenHealth(token);
  for (const button of form.querySelectorAll('button[type="submit"]')) {
    button.disabled = tokenHealthSaving || (button.value !== 'temp' && !maxHp);
  }
}

function selectToken(id) {
  if (id && !visibleTokens().some((token) => token.id === id)) return;
  if (state.selectedTokenId === id) return;
  state.selectedTokenId = id;
  renderTokens();
  renderBoard();
  updateInitiativeRoll();
  if (activeTab === 'chat') renderTableChat();
}

function selectedToken() {
  return visibleTokens().find((token) => token.id === state.selectedTokenId);
}

function openTokenSheet(id = state.selectedTokenId) {
  const token = visibleTokens().find((item) => item.id === id);
  if (token?.characterId) characters.openSheet(token.characterId);
}

function initiativeOrder(tokens) {
  return tokens.filter((token) => Number.isInteger(token.initiative))
    .sort((a, b) => b.initiative - a.initiative);
}

function initiativeRollToken() {
  if (isGM) return visibleTokens().find(({ id }) => id === $('initiative-token').value) ?? selectedToken();
  const owned = visibleTokens().filter((token) => token.playerMovable);
  return owned.find(({ id }) => id === state.selectedTokenId) ?? (owned.length === 1 ? owned[0] : null);
}

function updateInitiativeRoll() {
  const control = $('initiative-roll');
  control.hidden = !isGM && !onlinePlayerId;
  control.disabled = !initiativeRollToken();
}

function renderMovementPause() {
  const paused = state.movementPaused;
  for (const id of ['pause-player-movement', 'pause-board-movement']) {
    const button = $(id);
    button.setAttribute('aria-pressed', String(paused));
    button.disabled = movementPauseSaving;
    button.title = paused ? 'Resume player movement' : 'Pause player movement';
  }
  const status = $('movement-pause-status');
  status.textContent ||= 'Player movement paused';
  status.hidden = !paused;
}

async function toggleMovementPause() {
  if (!isGM || !activeCampaign || workspace.inert || movementPauseSaving) return;
  const previous = state.movementPaused;
  const paused = !previous;
  movementPauseSaving = true;
  state.movementPaused = paused;
  renderMovementPause();
  try {
    await markChanged({ movementPaused: paused });
  } catch (error) {
    if (state.movementPaused === paused) state.movementPaused = previous;
    toast(error.message);
  } finally {
    movementPauseSaving = false;
    renderMovementPause();
  }
}

function renderInitiative() {
  const tokens = visibleTokens();
  const order = initiativeOrder(tokens);
  const current = order.find((token) => token.turnRound);
  const notice = $('turn-notice');
  const yourTurn = onlineGuest && current?.playerMovable;
  const turnText = current && (isGM || !onlineGuest || yourTurn)
    ? `${yourTurn ? 'Your turn' : current.name + '’s turn'} · Round ${current.turnRound}` : '';
  if (notice.textContent !== turnText) notice.textContent = turnText;
  notice.hidden = !turnText;
  const select = $('initiative-token');
  if (isGM) {
    const selected = select.value;
    select.replaceChildren(new Option('Choose a token', ''), ...tokens.map((token) => new Option(token.name, token.id)));
    if (tokens.some((token) => token.id === selected)) select.value = selected;
    else if (selectedToken()) select.value = selectedToken().id;
  }
  updateInitiativeRoll();
  $('initiative-round').textContent = current ? `Round ${current.turnRound}` : '';
  $('initiative-empty').hidden = order.length > 0;
  $('initiative-next').textContent = current ? 'Next turn' : 'Start';
  $('initiative-next').disabled = !order.length;
  $('initiative-end').disabled = !current;
  $('initiative-list').replaceChildren(...order.map((token) => {
    const row = document.createElement('li');
    const name = document.createElement('strong');
    const score = document.createElement('span');
    name.textContent = token.name;
    score.textContent = token.initiative;
    row.append(name, score);
    if (token.conditions?.length) {
      const badges = document.createElement('div');
      badges.className = 'initiative-conditions';
      renderConditionBadges(badges, token.conditions);
      row.append(badges);
    }
    if (current?.id === token.id) row.setAttribute('aria-current', 'step');
    if (isGM) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button compact quiet';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${token.name} from initiative`);
      remove.addEventListener('click', () => changeTokenFields(new Map([[token.id, { initiative: null, turnRound: null }]])));
      row.append(remove);
    }
    return row;
  }));
  encounterTools?.render();
}

function changeTokenFields(changes) {
  if (!isGM || !activeCampaign || workspace.inert) return;
  const sceneId = state.sceneId;
  const update = (tokens) => tokens.map((token) =>
    changes.has(token.id) ? { ...token, ...changes.get(token.id) } : token);
  state.tokens = update(state.tokens);
  render();
  markChanged((table) => (table.sceneId ?? null) === sceneId ? { tokens: update(table.tokens ?? []) } : {});
}

async function changePartyPresets(update) {
  if (!isGM || !activeCampaign || workspace.inert) return;
  const saved = await markChanged((table) => ({ partyPresets: parsePartyPresets(update(table.partyPresets ?? [])) }));
  state.partyPresets = saved.table.partyPresets;
  partyTools.render();
  encounterTools.render();
}

async function placePartyInScene(preset) {
  if (!isGM || !activeCampaign || workspace.inert) return 0;
  const sceneId = state.sceneId;
  const map = state.map;
  const sourceTokens = partySourceTokens;
  let added = 0;
  const saved = await markChanged((table) => {
    if ((table.sceneId ?? null) !== sceneId) throw new Error('The active scene changed. Choose the preset again.');
    const latest = (table.partyPresets ?? []).find(({ id }) => id === preset.id);
    if (!latest) throw new Error('This preset was removed.');
    const result = placeParty(latest, table.tokens, { grid: table.grid, map, sourceTokens, characters: table.characters });
    added = result.added;
    return added ? { tokens: result.tokens } : null;
  }, map);
  if (added && state.sceneId === sceneId) {
    state.tokens = saved.table.tokens;
    render();
  }
  return added;
}

async function placeEncounterInScene(id) {
  if (!isGM || !activeCampaign || workspace.inert) throw new Error('Open a scene to prepare the encounter.');
  const sceneId = state.sceneId;
  const map = state.map;
  let result;
  const saved = await markChanged((table) => {
    if ((table.sceneId ?? null) !== sceneId) throw new Error('Choose the encounter again for this scene.');
    const preset = (table.partyPresets ?? []).find((entry) => entry.kind === 'encounter' && entry.id === id);
    if (!preset) throw new Error('This encounter was removed.');
    result = placeEncounter(preset, table.tokens ?? [], { grid: table.grid, map });
    return result.added || result.updated ? { tokens: result.tokens } : null;
  }, map);
  if (state.sceneId === sceneId && (result.added || result.updated)) {
    state.tokens = saved.table.tokens;
    render();
  }
  return result;
}

function advanceInitiative(end = false) {
  const order = initiativeOrder(state.tokens);
  if (!order.length) return;
  const index = order.findIndex((token) => token.turnRound);
  const nextIndex = (index + 1) % order.length;
  const round = index < 0 ? 1 : order[index].turnRound + Number(nextIndex === 0);
  const changes = !end && index >= 0 && nextIndex === 0 ? advanceConditionRound(state.tokens) : new Map();
  if (index >= 0) {
    const { id } = order[index];
    changes.set(id, { ...changes.get(id), turnRound: null });
  }
  if (!end) {
    const { id } = order[nextIndex];
    changes.set(id, { ...changes.get(id), turnRound: round });
  }
  changeTokenFields(changes);
}

function recordGMTokenMove(move, previous, room) {
  if (!previous || (move.x === previous.x && move.y === previous.y)) return;
  gmTokenMoves.push({ ...move, previous, room });
  if (gmTokenMoves.length > 30) gmTokenMoves.shift();
  renderUndoMove();
}

function latestGMTokenMove() {
  return gmTokenMoves.findLast((move) => move.room === onlineRoom && move.campaignId === activeCampaign?.id
    && move.sceneId === state.sceneId && move.mapKind === state.map.kind && move.mapVersion === state.map.version);
}

function renderUndoMove() {
  const button = $('undo-token-move');
  if (button) button.disabled = !isGM || undoMoveSaving || !latestGMTokenMove();
}

async function undoGMTokenMove() {
  if (!isGM || !activeCampaign || workspace.inert || undoMoveSaving) return;
  const room = onlineRoom;
  const { sceneId, map } = state;
  undoMoveSaving = true;
  renderUndoMove();
  let move;
  const finish = () => {
    const index = gmTokenMoves.indexOf(move);
    if (index >= 0) gmTokenMoves.splice(index, 1);
  };
  try {
    if (room && navigator.onLine === false) throw new Error('Reconnect to undo a move in the live room.');
    await writeQueue;
    if (room) await syncPendingRoomWrites(room);
    if (room !== onlineRoom || sceneId !== state.sceneId || map.version !== state.map.version || map.kind !== state.map.kind) return;
    move = latestGMTokenMove();
    if (!move) return;
    const { id, x, y, mapKind, mapVersion, previous } = move;
    if (room) {
      await liveApi.undoMove(room, { tokenId: id, ...previous, mapKind, mapVersion, sceneId, expected: { x, y } });
      requestOnlinePull(true);
    } else {
      const saved = await markChanged((table) => {
        const token = table.tokens?.find((item) => item.id === id);
        if ((table.sceneId ?? null) !== sceneId || (table.mapVersion ?? null) !== mapVersion
          || sceneMapDetails(table).kind !== mapKind || !canMoveToken(token) || token.x !== x || token.y !== y) {
          const error = new Error('That token or map changed since the move was recorded.');
          error.code = 'stale_move';
          throw error;
        }
        return { tokens: table.tokens.map((item) => item === token ? { ...item, ...previous } : item) };
      });
      if (sceneId === state.sceneId && map === state.map) {
        state.tokens = saved.table.tokens;
        render();
      }
    }
    finish();
    toast('Token move undone.');
  } catch (error) {
    if (error.code === 'stale_move') {
      finish();
      if (room) requestOnlinePull(true);
    }
    if (error.network && error.action === 'undo-move') {
      toast('Connection lost. Check the token position after reconnecting.');
      requestOnlinePull(true);
    } else toast(error.message);
  } finally {
    undoMoveSaving = false;
    renderUndoMove();
  }
}

function moveToken(id, x, y) {
  const original = state.tokens.find((token) => token.id === id);
  if (!canMoveToken(original) || !activeCampaign || (original.x === x && original.y === y)) return;
  if (onlineGuest && navigator.onLine === false) {
    toast('Reconnect to the room before moving your token.');
    return;
  }
  if (!isGM && crossesWall(state.vision, original, { x, y })) {
    toast('A wall or barrier blocks that move.');
    return;
  }
  if (!isGM && crossesErasedGrid(state.grid, original, { x, y })) {
    toast('That move crosses an erased grid square.');
    return;
  }
  const mapVersion = state.map.version;
  const sceneId = state.sceneId;
  state.tokens = state.tokens.map((token) => token.id === id ? { ...token, x, y } : token);
  if (onlineGuest) {
    render();
    sendPlayerMove(id, x, y, original);
    return;
  }
  renderBoard();
  regions.refreshAudio();
  announceRegions(original, { x, y });
  const room = onlineRoom;
  const move = { campaignId: activeCampaign.id, id, x, y, mapKind: state.map.kind, mapVersion, sceneId };
  let previous;
  markChanged((table) => {
    const latest = table.tokens?.find((token) => token.id === id);
    if ((table.sceneId ?? null) !== sceneId || (table.mapVersion ?? null) !== mapVersion || !canMoveToken(latest)) return null;
    previous = { x: latest.x, y: latest.y };
    return { tokens: table.tokens.map((token) => token.id === id ? { ...token, x, y } : token) };
  }, state.map, room ? move : null).then(() => {
    if (!room) recordGMTokenMove(move, previous, room);
  }).catch((error) => toast(error.message));
}

function colorForInput(color) {
  if (color.length <= 5) return '#' + [...color.slice(1, 4)].map((channel) => channel.repeat(2)).join('');
  return color.slice(0, 7);
}

function updateTokenAccess() {
  const characterId = $('token-character').value;
  const gmOnly = $('token-gm-only').checked;
  const help = $('token-character-control');
  $('token-controller-field').hidden = Boolean(characterId);
  $('token-controller').disabled = gmOnly || Boolean(characterId);
  help.hidden = !characterId || gmOnly;
  if (help.hidden) return;
  const character = state.characters.find(({ id }) => id === characterId);
  const player = state.players.find(({ id }) => id === character?.ownerId);
  help.textContent = player ? `${player.name} controls this token through the character sheet.`
    : 'The GM controls this token until a room player is assigned to the character sheet.';
}

function openTokenDialog(token) {
  if (!isGM || !activeCampaign) return;
  stopGridTool();
  tokenDialogSession += 1;
  editingTokenId = token?.id ?? null;
  $('token-form').reset();
  fillArtworkOptions($('token-asset'), state.assets);
  $('save-token').disabled = false;
  const select = $('token-size');
  select.querySelector('[data-custom-size]')?.remove();
  if (token && !Array.from(select.options).some((option) => Number(option.value) === token.size)) {
    const custom = new Option(`${token.size} squares`, token.size);
    custom.dataset.customSize = '';
    select.add(custom);
  }
  $('token-dialog-title').textContent = token ? 'Edit token' : 'Add token';
  $('save-token').textContent = token ? 'Save changes' : 'Add token';
  $('delete-token').hidden = !token;
  $('remove-portrait').hidden = !token?.image;
  $('token-name').value = token?.name ?? '';
  $('token-hp').value = token?.hp ?? '';
  $('token-max-hp').value = token?.maxHp ?? '';
  select.value = String(token?.size ?? 1);
  $('token-color').value = token ? colorForInput(token.color) : DEFAULT_COLORS[state.tokens.length % DEFAULT_COLORS.length];
  $('token-gm-only').checked = Boolean(token?.gmOnly);
  $('token-rotation').value = token?.rotation ?? 0;
  $('token-flip-x').checked = token?.flipX === true;
  $('token-flip-y').checked = token?.flipY === true;
  $('token-movement-locked').checked = token?.movementLocked === true;
  $('token-aura-radius').value = token?.aura?.radius ?? '';
  $('token-aura-color').value = token?.aura?.color ?? '#77d7be';
  $('token-aura-visibility').value = token?.aura?.visibility ?? 'gm';
  const controller = $('token-controller');
  controller.replaceChildren(new Option('GM', ''), ...state.players.map(({ id, name }) => new Option(name, id)));
  controller.value = state.players.some(({ id }) => id === token?.controllerId) ? token.controllerId : '';
  const character = $('token-character');
  character.replaceChildren(new Option('None', ''), ...state.characters.map(({ id, fields }) => new Option(fields.name, id)));
  if (token?.characterId && !state.characters.some(({ id }) => id === token.characterId)) {
    character.add(new Option('Missing character sheet', token.characterId));
  }
  character.value = token?.characterId ?? '';
  updateTokenAccess();
  setError('token-error');
  $('token-dialog').showModal();
  $('token-name').focus();
}

function imageBlob(file, limit) {
  const namedType = IMAGE_TYPES[file.name.split('.').at(-1).toLowerCase()];
  const type = Object.values(IMAGE_TYPES).includes(file.type) ? file.type : namedType;
  if (!type) throw new Error('Choose a PNG, JPEG, WebP, GIF, or AVIF image.');
  if (file.size > limit) throw new Error(`The image is larger than ${limit / 1024 / 1024} MB.`);
  return file.type === type ? file : file.slice(0, file.size, type);
}

async function decodeImage(url) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return image;
  } catch {
    throw new Error('This image could not be opened.');
  }
}

async function prepareImage(file, maxDimension, quality) {
  const objectUrl = URL.createObjectURL(imageBlob(file, PORTRAIT_LIMIT));
  try {
    const image = await decodeImage(objectUrl);
    const ratio = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function prepareHandoutImage(file) {
  const image = await prepareImage(file, 1200, 0.82);
  if (image.length > HANDOUT_IMAGE_LENGTH) {
    const smaller = await prepareImage(file, 900, 0.65);
    if (smaller.length > HANDOUT_IMAGE_LENGTH) throw new Error('Choose a smaller image for this handout.');
    return smaller;
  }
  return image;
}

function changeHandout(id, update) {
  if (!isGM || !activeCampaign || workspace.inert) throw new Error('Open the campaign in GM mode to edit handouts.');
  const apply = (entries) => {
    const index = entries.findIndex((entry) => entry.id === id);
    const next = update(entries[index]);
    const result = [...entries];
    if (index === -1) {
      if (next) result.push(next);
    } else {
      result.splice(index, 1, ...(next ? [next] : []));
    }
    return parseHandouts(result);
  };
  state.handouts = apply(state.handouts);
  handouts.render(state.handouts);
  renderTableChat();
  markChanged((table) => ({ handouts: apply(table.handouts ?? []) }));
}

function createCharacter(fields) {
  const id = crypto.randomUUID();
  changeCharacter(id, () => ({ id, ownerId: null, fields }));
  return id;
}

function changeCharacter(id, update) {
  if (!isGM || !activeCampaign || workspace.inert) throw new Error('Open the campaign in GM mode to manage characters.');
  const apply = (entries) => {
    const index = entries.findIndex((entry) => entry.id === id);
    const next = update(entries[index]);
    const result = [...entries];
    if (index === -1) {
      if (next) result.push(next);
    } else {
      result.splice(index, 1, ...(next ? [next] : []));
    }
    return parseCharacters(result);
  };
  state.characters = apply(state.characters);
  render();
  markChanged((table) => ({ characters: apply(table.characters ?? []) }));
}

function editCharacter(id, field, value) {
  const entry = state.characters.find((character) => character.id === id);
  if (!entry) throw new Error('This sheet is no longer available.');
  const clean = normalizeField(field, value);
  if ((entry.fields[field] ?? '') === clean) return;
  const edit = (current) => {
    if (!current) throw new Error('This sheet is no longer available.');
    return parseCharacter({ ...current, fields: { ...current.fields, [field]: clean } });
  };
  if (isGM) {
    changeCharacter(id, edit);
    return;
  }
  if (!onlineGuest || !onlineRoom || workspace.inert) throw new Error('Join the live room with your assigned invite to edit this sheet.');
  const room = onlineRoom;
  const edited = edit(entry);
  state.characters = state.characters.map((character) => character.id === id ? edited : character);
  pendingCharacterWrites += 1;
  render();
  const write = onlinePlayerWrites.then(async () => {
    if (onlineRoom === room) await liveApi.editCharacter(room, id, field, clean);
  }).finally(() => {
    pendingCharacterWrites -= 1;
    if (onlineRoom === room) scheduleOnlinePull();
  });
  onlinePlayerWrites = write.catch((error) => {
    if (onlineRoom === room) {
      toast(error.message);
      onlineRevision = 0;
    }
  });
  return write;
}

async function submitToken(event) {
  event.preventDefault();
  if (!isGM || !activeCampaign) return;
  const name = $('token-name').value.trim();
  const maxHp = $('token-max-hp').valueAsNumber || null;
  const hp = $('token-hp').value === '' ? maxHp : $('token-hp').valueAsNumber;
  if (hp !== null && (maxHp === null || hp > maxHp)) {
    setError('token-error', 'Enter a maximum HP at least as high as current HP.');
    return;
  }
  if (!name) {
    setError('token-error', 'Enter a token name.');
    return;
  }
  const original = state.tokens.find((token) => token.id === editingTokenId);
  if (editingTokenId && !original) {
    setError('token-error', 'This token was removed from the map.');
    return;
  }
  const session = tokenDialogSession;
  const portrait = $('token-image').files[0];
  const savedPortrait = state.assets.find(({ id }) => id === $('token-asset').value);
  const submit = $('save-token');
  submit.disabled = true;
  try {
    const image = portrait
      ? await prepareImage(portrait, 192, 0.9)
      : savedPortrait ? await prepareImage(await artworkFile(savedPortrait), 192, 0.9)
        : ($('token-remove-image').checked ? undefined : original?.image);
    if (!$('token-dialog').open || tokenDialogSession !== session) return;

    const token = {
      ...original,
      id: original?.id ?? crypto.randomUUID(),
      x: original?.x ?? state.map.width / 2,
      y: original?.y ?? state.map.height / 2,
      name,
      hp,
      maxHp,
      color: $('token-color').value,
      size: Number($('token-size').value),
      gmOnly: $('token-gm-only').checked,
      controllerId: $('token-gm-only').checked ? null : $('token-controller').value || null,
      characterId: $('token-character').value || null,
      ...parseTokenCombat({ rotation: $('token-rotation').valueAsNumber,
        flipX: $('token-flip-x').checked, flipY: $('token-flip-y').checked, movementLocked: $('token-movement-locked').checked,
        aura: $('token-aura-radius').value === '' ? null : { radius: $('token-aura-radius').valueAsNumber,
          color: $('token-aura-color').value, visibility: $('token-aura-visibility').value } }),
      image,
    };
    if (!original || token.size !== original.size) Object.assign(token, board.positionWithinMap(token, token.x, token.y));
    state.tokens = original ? state.tokens.map((item) => item.id === original.id ? token : item) : [...state.tokens, token];
    state.selectedTokenId = token.id;
    $('token-dialog').close();
    setTab('tokens');
    render();
    if (!original) board.centerOn(token.x, token.y);
    tokenButtons.get(token.id)?.button.focus({ preventScroll: true });
    markChanged((table) => {
      const current = table.tokens ?? [];
      if (!original) return { tokens: [...current, token] };
      return { tokens: current.map((item) => {
        if (item.id !== token.id) return item;
        const initiative = { initiative: item.initiative, turnRound: item.turnRound };
        return token.size === original.size ? { ...token, ...initiative, x: item.x, y: item.y } : { ...token, ...initiative };
      }) };
    });
  } catch (error) {
    if (tokenDialogSession === session) setError('token-error', error.message);
  } finally {
    if (tokenDialogSession === session) submit.disabled = false;
  }
}

function deleteToken() {
  if (!isGM || !activeCampaign || !editingTokenId) return;
  const id = editingTokenId;
  state.tokens = state.tokens.filter((token) => token.id !== id);
  state.selectedTokenId = null;
  $('token-dialog').close();
  render();
  $('manage-add-token').focus({ preventScroll: true });
  markChanged((table) => ({ tokens: (table.tokens ?? []).filter((token) => token.id !== id) }));
}

async function makeUploadMap(blob, name, version) {
  const url = URL.createObjectURL(blob);
  try {
    const image = await decodeImage(url);
    return { kind: 'upload', version, url, name, width: image.naturalWidth, height: image.naturalHeight };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function sceneMapDetails(table) {
  const kind = table.mapFile ? 'upload' : table.mapKind === 'blank' ? 'blank' : 'demo';
  const base = kind === 'blank' ? BLANK_MAP : STARTER_MAP;
  return { ...base, ...(kind === 'demo' && !isGM && lowData && { url: './assets/ashenwatch-low.webp' }),
    kind, version: table.mapVersion ?? null, name: table.mapName || (table.mapFile ? 'Imported map' : base.name) };
}

async function prepareSceneMap(table, details = sceneMapDetails(table)) {
  return table.mapFile ? makeUploadMap(table.mapFile, details.name, details.version) : details;
}

function swapMap(map, blob) {
  pingMarker?.remove();
  stopGridTool();
  if (mode === 'vision') setMode('select');
  regions.resetDraft();
  previewVision = false;
  if (state.mapFile) URL.revokeObjectURL(state.map.url);
  state.map = map;
  state.mapFile = blob;
  state.alignmentPoints = [];
  render();
}

async function prepareMapImport(file, name) {
  const bundle = /\.(uvtt|dd2vtt|df2vtt)$/i.test(file.name) ? await parseUvtt(file) : null;
  const blob = bundle?.image ?? imageBlob(file, MAP_LIMIT);
  const map = await makeUploadMap(blob, name, crypto.randomUUID());
  if (bundle && (Math.abs(map.width - bundle.size.width) > 1 || Math.abs(map.height - bundle.size.height) > 1)) {
    URL.revokeObjectURL(map.url);
    throw new Error('The Universal VTT image and grid dimensions do not match.');
  }
  return { map, blob, bundle };
}

function confirmMapSetup(scene, bundle) {
  if (!bundle) return true;
  const { vision, grid } = scene;
  if (!vision?.walls?.length && !vision?.lights?.length && !vision?.areas?.length && !grid?.hiddenCells?.length) return true;
  return window.confirm('Replace this scene’s grid, walls, lights, and fog areas with the Universal VTT setup?');
}

function mapImportPatch(scene, { map, blob, bundle }) {
  const grid = bundle?.grid ?? scene.grid ?? defaultGrid();
  const tokens = (scene.tokens ?? []).map((token) => ({
    ...token, ...board.positionWithinMap(token, token.x, token.y, { grid, map }),
  }));
  const patch = { mapName: map.name, mapKind: 'upload', mapVersion: map.version, mapFile: blob, initialView: null, grid, tokens };
  if (bundle) {
    const { ambient, fog, sight } = scene.vision ?? defaultVision;
    patch.vision = { ...bundle.vision, ambient, fog, sight };
  }
  return patch;
}

function mapImportStatus({ bundle }, ordinaryMessage) {
  return bundle ? ['Universal VTT map imported.', ...bundle.warnings].join(' ') : ordinaryMessage;
}

async function uploadMap(file) {
  const sceneId = state.sceneId;
  const version = state.map.version;
  const name = mapFileName(file);
  const imported = await prepareMapImport(file, sceneId ? state.map.name : name);
  try {
    if (!confirmMapSetup(state, imported.bundle)) return;
    await saveScenePatch((table) => {
      if ((table.sceneId ?? null) !== sceneId || (table.mapVersion ?? null) !== version) throw new Error('The active map changed. Import the file again.');
      return mapImportPatch(table, imported);
    }, imported.map, { checkpoint: 'Before replacing a map' });
    toast(mapImportStatus(imported, `Imported ${name}`));
  } finally {
    if (imported.map.url !== state.map.url) URL.revokeObjectURL(imported.map.url);
  }
}

function mapFileName(file) {
  return file.name.replace(/\.[^.]+$/u, '').replace(/[_-]+/gu, ' ').trim().slice(0, 160) || 'Imported map';
}

async function restoreTable(table, isCurrent = () => true, preparedMap = null) {
  const mapFile = table.mapFile || null;
  const details = sceneMapDetails(table);
  const { kind, version, name } = details;
  const sceneId = table.sceneId ?? null;
  const sceneChanged = state.sceneId !== sceneId;
  const mapChanged = sceneChanged || state.map.kind !== kind || state.map.version !== version;
  const enterView = mapChanged || !hasRestoredTable;
  const map = mapChanged ? preparedMap ?? await prepareSceneMap(table, details) : null;
  if (!isCurrent()) {
    if (mapChanged && mapFile) URL.revokeObjectURL(map.url);
    return false;
  }
  const previousHistory = JSON.stringify(state[rollHistoryKey]);
  state.sceneId = sceneId;
  state.scenes = table.scenes ?? [];
  state.scenePosition = scenePosition(table);
  state.sceneFolder = table.sceneFolder ?? '';
  state.gmNotes = isGM ? parseSceneNotes(table.gmNotes) : '';
  state.sceneFolders = table.sceneFolders ?? [];
  state.sceneScale = parseSceneScale(table.sceneScale);
  updateRulerUnit();
  state.initialView = parseSceneView(table.initialView);
  if (sceneChanged) state.selectedTokenId = null;
  state.grid = table.grid ?? defaultGrid();
  state.movementPaused = table.movementPaused === true;
  state.discordVoiceUrl = parseDiscordVoiceUrl(table.discordVoiceUrl);
  renderDiscordVoice();
  state.vision = table.vision ?? defaultVision;
  state.jukebox = isGM ? table.jukebox ?? defaultJukebox : jukeboxForPlayer(table.jukebox);
  state.annotations = table.annotations ?? defaultAnnotations;
  state.regions = isGM ? table.regions ?? defaultRegions : regionsForPlayer(table.regions);
  if (isGM) {
    state.sceneSequence = readSceneSequence(table);
    state.sessionPlans = readSessionPlans(table);
    state.deletedScenes = readDeletedScenes(table);
    state.library = table.library ?? defaultLibrary;
    state.assets = table.assets ?? [];
    state.partyPresets = table.partyPresets ?? [];
  }
  if (!onlineRoom && !onlineGuest) state.localChat = table.localChat ?? [];
  state.tokens = table.tokens ?? [];
  state.players = table.players ?? [];
  state.handouts = isGM ? table.handouts ?? [] : sharedHandouts(table.handouts);
  state.characters = isGM || onlineGuest ? table.characters ?? [] : [];
  state.diceHistory = table.diceHistory ?? [];
  state.playerDiceHistory = table.playerDiceHistory ?? [];
  if (!isGM) playerOptions.render({ sceneId: state.sceneId, mapName: name, tokens: visibleTokens(),
    handouts: state.handouts, characters: state.characters, jukebox: state.jukebox, regions: state.regions });
  if (!selectedToken()) state.selectedTokenId = null;
  if (previousHistory !== JSON.stringify(state[rollHistoryKey])) dice.setHistory(state[rollHistoryKey]);
  if (mapChanged) {
    swapMap({ ...map, name }, mapFile);
  } else {
    if (name !== state.map.name) state.map = { ...state.map, name };
    render();
  }
  if (isGM) {
    renderSceneSequence();
    renderSceneTrash();
  }
  if (enterView) {
    if (!state.initialView || !board.applyView(state.initialView)) board.fit();
    lastSharedViewId = null;
  }
  if (hasRestoredTable && sceneChanged && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    document.querySelector('.board-shell').animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
  }
  hasRestoredTable = true;
  followMapView();
  return true;
}

function scenePosition(table) {
  return Number.isInteger(table.scenePosition)
    ? Math.max(0, Math.min(table.scenes?.length ?? 0, table.scenePosition))
    : 0;
}

function orderedScenes(table, current) {
  const scenes = [...(table.scenes ?? [])];
  scenes.splice(scenePosition(table), 0, current);
  return scenes;
}

function listedScenes() {
  return orderedScenes(state, { sceneId: state.sceneId, mapName: state.map.name, sceneFolder: state.sceneFolder, sceneScale: state.sceneScale });
}

function selectedSceneId() {
  const select = $('scene-choice');
  return select.selectedIndex < 0 ? undefined : select.value || null;
}

function sceneFolderOptions() {
  return [...sceneFolderPaths(state)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((path) => new Option(path.replaceAll('/', ' / '), path));
}

function closeSceneEditor() {
  $('scene-edit-form').reset();
  $('scene-edit-form').hidden = true;
  $('scene-edit').setAttribute('aria-expanded', 'false');
}

function updateSceneControls() {
  const scenes = listedScenes();
  const index = scenes.findIndex((scene) => scene.sceneId === selectedSceneId());
  $('scene-up').disabled = index <= 0;
  $('scene-down').disabled = index < 0 || index >= scenes.length - 1;
  $('scene-sort').disabled = scenes.length <= 1;
  $('scene-edit').disabled = index < 0;
  $('scene-duplicate').disabled = index < 0;
  $('scene-preload').disabled = index < 0 || selectedSceneId() === state.sceneId;
  $('scene-preview-open').disabled = index < 0;
  $('scene-switch-form').querySelector('button[type="submit"]').disabled = index < 0;
  $('scene-delete').disabled = index < 0;
  $('scene-sequence-add').disabled = index < 0;
  const active = index >= 0 && selectedSceneId() === state.sceneId;
  $('scene-view-save').disabled = !active;
  $('scene-view-clear').disabled = !active || !state.initialView;
  $('scene-party-field').hidden = index < 0 || selectedSceneId() === state.sceneId || $('scene-party').options.length < 2;
  closeSceneEditor();
}

function renderScenes(selectId = state.sceneId, folder = $('scene-folder-filter').value) {
  const filter = $('scene-folder-filter');
  filter.replaceChildren(new Option('All scenes', ''), new Option('Unfiled scenes', '/'), ...sceneFolderOptions());
  filter.value = Array.from(filter.options).some(({ value }) => value === folder) ? folder : '';
  const currentFolder = filter.value;
  const scenes = listedScenes();
  const visible = scenes.filter(({ sceneFolder = '' }) => !currentFolder || (currentFolder === '/' ? !sceneFolder
    : sceneFolder === currentFolder || sceneFolder.startsWith(currentFolder + '/')));
  const select = $('scene-choice');
  select.replaceChildren(...visible.map((scene) => {
    const path = scene.sceneFolder ? scene.sceneFolder.replaceAll('/', ' / ') + ' / ' : '';
    return new Option(path + sceneMapDetails(scene).name + (scene.sceneId === state.sceneId ? ' (current)' : ''), scene.sceneId ?? '');
  }));
  if (Array.from(select.options).some((option) => option.value === (selectId ?? ''))) select.value = selectId ?? '';
  $('scene-folder-remove').disabled = !currentFolder || currentFolder === '/';
  $('scene-party').replaceChildren(new Option('Leave tokens as placed', ''), ...state.partyPresets
    .filter(({ kind }) => kind === 'party').map(({ id, name }) => new Option(name, id)));
  updateSceneControls();
  renderSceneSequence();
}

const renderSessionPlanControls = isGM ? setupSessionPlans($('scene-sequence'), changeSessionPlan) : null;

const renderSceneTrash = isGM ? setupSceneTrash() : null;

function setupSceneTrash() {
  const section = document.createElement('details');
  section.className = 'scene-sequence';
  section.id = 'scene-trash';
  const summary = document.createElement('summary');
  const limit = document.createElement('p');
  limit.className = 'field-help';
  const list = document.createElement('ul');
  list.className = 'scene-sequence-list';
  section.append(summary, limit, list);
  $('scene-sequence').after(section);
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });
  let lastIds;
  return () => {
    const ids = state.deletedScenes.map(({ id }) => id).join(',');
    if (ids === lastIds) return;
    lastIds = ids;
    const count = state.deletedScenes.length;
    summary.textContent = count ? `Recently deleted scenes (${count})` : 'Recently deleted scenes';
    limit.textContent = count ? `Keeps the last ${DELETED_SCENE_LIMIT} deleted scenes in this campaign.` : 'No deleted scenes to restore.';
    list.replaceChildren(...state.deletedScenes.map(({ id, deletedAt, scene }) => {
      const item = document.createElement('li');
      const row = document.createElement('div');
      row.className = 'scene-sequence-row';
      const info = document.createElement('div');
      const name = document.createElement('span');
      name.textContent = sceneMapDetails(scene).name;
      const time = document.createElement('small');
      time.textContent = dateFormat.format(deletedAt);
      info.append(name, time);
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'button compact';
      restore.textContent = 'Restore';
      restore.setAttribute('aria-label', `Restore ${name.textContent}`);
      restore.addEventListener('click', () => void recoverDeletedScene(id));
      row.append(info, restore);
      item.append(row);
      return item;
    }));
  };
}

function renderSceneSequence() {
  const { entries, next } = state.sceneSequence;
  const names = new Map(listedScenes().map((scene) => [scene.sceneId, sceneMapDetails(scene).name]));
  const titles = entries.map((id) => names.get(id));
  const view = JSON.stringify([titles, next, state.sessionPlans]);
  if (lastSceneSequenceView === view) return;
  lastSceneSequenceView = view;
  renderSessionPlanControls?.(state.sessionPlans);

  const nextName = titles[next] ?? '';
  $('scene-next').hidden = !nextName;
  $('scene-next-preview').hidden = !nextName;
  $('scene-next-preview').title = nextName ? `Preview ${nextName}` : '';
  $('scene-next').title = nextName ? `Next scene: ${nextName}` : '';
  $('scene-next-name').textContent = nextName;
  $('scene-sequence-next').disabled = !nextName;
  $('scene-sequence-defer').disabled = entries.length - next < 2;
  $('scene-sequence-restart').disabled = next === 0;
  $('scene-sequence-clear').disabled = entries.length === 0;
  $('scene-sequence-status').textContent = nextName ? `Up next: ${nextName}`
    : entries.length ? 'Sequence complete.' : 'Choose a scene above to start planning your session.';

  const template = $('scene-sequence-entry').content.firstElementChild;
  $('scene-sequence-list').replaceChildren(...titles.map((title, index) => {
    const row = template.cloneNode(true);
    row.dataset.sequenceIndex = index;
    row.querySelector('[data-scene-name]').textContent = title;
    row.querySelector('[data-scene-status]').textContent = index < next ? 'Opened' : index === next ? 'Next' : '';
    if (index === next) row.setAttribute('aria-current', 'step');
    const [makeNext, up, down, remove] = row.querySelectorAll('[data-sequence-action]');
    makeNext.hidden = index <= next;
    makeNext.setAttribute('aria-label', `Make ${title} next`);
    up.disabled = index <= next;
    down.disabled = index < next || index === entries.length - 1;
    up.setAttribute('aria-label', `Move ${title} up`);
    down.setAttribute('aria-label', `Move ${title} down`);
    remove.setAttribute('aria-label', `Remove ${title} from sequence`);
    return row;
  }));
}

function checkSceneSequence(table, expected, planId) {
  const sequence = readSceneSequence(table);
  if (readSessionPlans(table).id !== planId || sequence.next !== expected.next || sequence.entries.length !== expected.entries.length
    || sequence.entries.some((id, index) => id !== expected.entries[index])) {
    throw new Error('The session changed. Try again.');
  }
  return sequence;
}

async function changeSceneSequence(update) {
  const expected = state.sceneSequence;
  const { id } = state.sessionPlans;
  return runSceneOperation(() => saveScenePatch((table) => ({
    sceneSequence: update(checkSceneSequence(table, expected, id), table),
  })));
}

async function changeSessionPlan(change) {
  const expected = state.sceneSequence;
  const plans = state.sessionPlans;
  return runSceneOperation(() => saveScenePatch((table) => {
    checkSceneSequence(table, expected, plans.id);
    if (JSON.stringify(readSessionPlans(table)) !== JSON.stringify(plans)) {
      throw new Error('The session plans changed. Try again.');
    }
    return editSessionPlans(table, change);
  }));
}

function pruneSessionPlans(table, patch) {
  const next = { ...table, ...patch };
  return { ...patch, sceneSequence: readSceneSequence(next), sessionPlans: readSessionPlans(next) };
}

function canManageScenes() {
  return isGM && activeCampaign && !workspace.inert && !tableFileBusy;
}

async function runSceneOperation(operation) {
  if (!canManageScenes()) return false;
  const dialog = $('scenes-dialog');
  $('scene-message').textContent = '';
  workspace.inert = true;
  dialog.inert = true;
  try {
    await operation(dialog);
    return true;
  } catch (error) {
    if (dialog.open) $('scene-message').textContent = error.message;
    else toast(error.message);
    return false;
  } finally {
    workspace.inert = false;
    dialog.inert = false;
    void synchronizeCampaign();
  }
}

async function saveScenePatch(update, preparedMap, options) {
  const saved = await markChanged(update, preparedMap ?? state.map, null, options);
  await restoreTable(saved.table, undefined, preparedMap);
  lastAppliedAt = Math.max(lastAppliedAt, saved.updatedAt);
}

function sceneSnapshot(table) {
  const { kind, version, name } = sceneMapDetails(table);
  return {
    sceneId: table.sceneId ?? null,
    mapFile: table.mapFile ?? null,
    mapVersion: version,
    mapName: name,
    mapKind: kind,
    initialView: table.initialView ?? null,
    sceneFolder: table.sceneFolder ?? '',
    gmNotes: parseSceneNotes(table.gmNotes),
    sceneScale: table.sceneScale ?? defaultSceneScale,
    grid: table.grid ?? defaultGrid(),
    vision: table.vision ?? defaultVision,
    annotations: table.annotations ?? defaultAnnotations,
    regions: table.regions ?? defaultRegions,
    tokens: table.tokens ?? [],
  };
}

function newScene(name) {
  return { ...sceneSnapshot(emptyTable(BLANK_MAP)), mapName: name, sceneId: crypto.randomUUID() };
}

async function sceneFromMapFile(file, title) {
  const imported = await prepareMapImport(file, title);
  try {
    return { scene: { ...newScene(title), ...mapImportPatch({}, imported) }, importResult: imported };
  } finally {
    URL.revokeObjectURL(imported.map.url);
  }
}

async function importNewSceneMaps() {
  const input = $('scene-map-file');
  const files = [...input.files];
  input.value = '';
  if (!files.length || !canManageScenes()) return;
  const folder = $('scene-folder-filter').value;
  await runSceneOperation(async () => {
    const scenes = [];
    const messages = [];
    for (const file of files) {
      try {
        const { scene, importResult } = await sceneFromMapFile(file, mapFileName(file));
        scenes.push(scene);
        for (const warning of importResult.bundle?.warnings ?? []) messages.push(`${file.name}: ${warning}`);
      } catch (error) {
        messages.push(`Skipped ${file.name}. ${error.message}`);
      }
    }
    if (scenes.length) {
      await saveScenePatch((table) => {
        const sceneFolder = sceneFolderPaths(table).has(folder) ? folder : '';
        return { scenes: [...(table.scenes ?? []), ...scenes.map((scene) => ({ ...scene, sceneFolder }))] };
      });
      renderScenes(scenes[0].sceneId);
    }
    const summary = scenes.length === 1 ? `Added ${scenes[0].mapName} as a new scene.` : `Added ${scenes.length} new scenes.`;
    $('scene-message').textContent = [scenes.length ? summary : 'No scenes imported.', ...messages].join(' ');
  });
}

if (isGM) setupFoundrySceneImport({
  dialog: $('foundry-import-dialog'),
  trigger: $('foundry-import-open'),
  canOpen: canManageScenes,
  async loadImage(file) {
    const blob = imageBlob(file, MAP_LIMIT);
    const map = await makeUploadMap(blob, mapFileName(file), crypto.randomUUID());
    return { blob, map };
  },
  async onImport({ scene: imported, map, blob }) {
    const { name, grid, vision, tokens, sceneScale } = imported;
    const folder = $('scene-folder-filter').value;
    const scene = {
      ...newScene(name), mapName: name, mapKind: 'upload', mapVersion: map.version, mapFile: blob,
      grid, vision, tokens, sceneScale,
    };
    const saved = await runSceneOperation(async () => {
      await saveScenePatch((table) => ({
        scenes: [...(table.scenes ?? []), { ...scene, sceneFolder: sceneFolderPaths(table).has(folder) ? folder : '' }],
      }));
      renderScenes(scene.sceneId);
      $('scene-message').textContent = `Imported ${name} as a new scene.`;
    });
    if (!saved) throw new Error($('scene-message').textContent || 'The campaign is busy. Try importing again.');
  },
});

async function applyCampaignImport(entry, file) {
  if (!canManageScenes()) throw new Error('Open a campaign in GM mode to import this item.');
  const { id, title, kind } = entry;
  let update;
  if (kind === 'map') {
    const { scene } = await sceneFromMapFile(file, title);
    scene.sceneId = id;
    update = (table) => (table.sceneId === id || table.scenes?.some(({ sceneId }) => sceneId === id))
      ? null : { scenes: [...(table.scenes ?? []), scene] };
  } else if (kind === 'sheet') {
    const data = file?.type === 'application/pdf' ? await (await import('./character-pdf.js')).importCharacterPdf(file)
      : JSON.parse(await file.text());
    const fields = data?.fields ?? data;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('Choose a character sheet JSON file or a fillable PDF.');
    const sheet = parseCharacter({ id, ownerId: null, fields: { ...fields, name: fields.name || title } });
    update = (table) => table.characters?.some((item) => item.id === id) ? null
      : { characters: parseCharacters([...(table.characters ?? []), sheet]) };
  } else if (kind === 'note' || kind === 'handout') {
    const text = [entry.text, file?.type === 'text/plain' && await file.text()].filter(Boolean).join('\n\n');
    const image = file?.type.startsWith('image/') ? await prepareHandoutImage(file) : null;
    const pdf = file?.type === 'application/pdf' ? await new Promise((resolve, reject) => {
      if (file.size > 2 * 1024 * 1024) { reject(new Error('Choose a handout PDF of up to 2 MB.')); return; }
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('The PDF could not be read.'));
      reader.readAsDataURL(file);
    }) : null;
    const handout = { id, title, text, image, shared: false, ...(pdf && { pdf }) };
    update = (table) => table.handouts?.some((item) => item.id === id) ? null
      : { handouts: parseHandouts([...(table.handouts ?? []), handout]) };
  } else throw new Error('This kind of import is unsupported.');
  await saveScenePatch(update);
  if ($('scenes-dialog').open) renderScenes();
}

const campaignImports = setupCampaignImports({ dialog: $('campaign-imports-dialog'),
  getCampaignId: () => isGM ? activeCampaign?.id : null, onImport: applyCampaignImport,
  getInventory: () => ({ title: activeCampaign.name, items: [
    ...listedScenes().map((scene) => ({ kind: 'scene', title: sceneMapDetails(scene).name, ...(scene.sceneFolder && { folder: scene.sceneFolder }) })),
    ...state.handouts.map(({ title }) => ({ kind: 'handout', title })),
    ...state.characters.map(({ fields }) => ({ kind: 'sheet', title: fields.name })),
  ] }),
});
$('campaign-imports-open').addEventListener('click', () => campaignImports.open());

async function changeStartingView(save) {
  if (!canManageScenes() || selectedSceneId() !== state.sceneId) return;
  const initialView = save ? board.captureView() : null;
  if (save && !initialView) return;
  const sceneId = state.sceneId;
  await runSceneOperation(async () => {
    await saveScenePatch((table) => {
      if ((table.sceneId ?? null) !== sceneId) throw new Error('The active scene changed.');
      return { initialView };
    });
    $('scene-view-clear').disabled = !initialView;
    $('scene-message').textContent = save ? 'Starting view saved.' : 'Starting view reset.';
  });
}

function saveSceneOrder(scenes, selectedId, message) {
  state.scenePosition = scenes.findIndex((scene) => scene.sceneId === state.sceneId);
  state.scenes = scenes.filter((scene) => scene.sceneId !== state.sceneId);
  markChanged({ scenes: state.scenes, scenePosition: state.scenePosition });
  renderScenes(selectedId);
  $('scene-message').textContent = message;
}

function moveScene(direction) {
  if (!canManageScenes()) return;
  const id = selectedSceneId();
  const scenes = listedScenes();
  const index = scenes.findIndex((scene) => scene.sceneId === id);
  const destination = index + direction;
  if (index < 0 || destination < 0 || destination >= scenes.length) return;
  [scenes[index], scenes[destination]] = [scenes[destination], scenes[index]];
  saveSceneOrder(scenes, id, 'Scene moved.');
}

async function editScene(event) {
  event.preventDefault();
  const name = $('scene-edit-name').value.trim();
  if (!name || name.length > 80) {
    $('scene-message').textContent = 'Enter a scene name of up to 80 characters.';
    return;
  }
  const id = selectedSceneId();
  const activeId = state.sceneId;
  const file = $('scene-edit-map').files[0];
  const saved = await runSceneOperation(async () => {
    const sceneScale = parseSceneScale({ distance: $('scene-edit-scale').valueAsNumber, unit: $('scene-edit-unit').value });
    const sceneFolder = parseSceneFolder($('scene-edit-folder').value);
    const imported = file ? await prepareMapImport(file, name) : null;
    const changes = (scene) => ({ ...(imported ? mapImportPatch(scene, imported) : { mapName: name }), sceneScale, sceneFolder });
    try {
      const current = id === activeId ? state : state.scenes.find(({ sceneId }) => sceneId === id);
      if (!current) throw new Error('That scene is no longer available.');
      if (!confirmMapSetup(current, imported?.bundle)) return;
      await saveScenePatch((table) => {
        if ((table.sceneId ?? null) !== activeId) throw new Error('The active scene changed. Reopen Scenes and try again.');
        if (id === activeId) return changes(table);
        const scenes = table.scenes ?? [];
        if (!scenes.some((scene) => scene.sceneId === id)) throw new Error('That scene is no longer available.');
        return { scenes: scenes.map((scene) => scene.sceneId === id ? { ...scene, ...changes(scene) } : scene) };
      }, id === activeId ? imported?.map : null, imported ? { checkpoint: 'Before replacing a map' } : undefined);
      const currentFolder = $('scene-folder-filter').value;
      const visible = currentFolder === '/' ? !sceneFolder : sceneFolder === currentFolder || sceneFolder.startsWith(currentFolder + '/');
      renderScenes(id, visible ? currentFolder : '');
      $('scene-message').textContent = imported ? mapImportStatus(imported, 'Scene updated.') : 'Scene updated.';
    } finally {
      if (imported && imported.map.url !== state.map.url) URL.revokeObjectURL(imported.map.url);
    }
  });
  if (saved) $('scene-edit').focus({ preventScroll: true });
}

async function deleteScene() {
  if (!canManageScenes()) return;
  const scenes = listedScenes();
  const index = scenes.findIndex((scene) => scene.sceneId === selectedSceneId());
  const scene = scenes[index];
  if (!scene) return;
  const message = `Delete “${sceneMapDetails(scene).name}”? You can restore it from Recently deleted scenes.`;
  const fallback = scenes.length === 1 ? ' A new blank scene will open.' : '';
  if (!window.confirm(message + fallback)) return;
  const next = scenes[index + 1] ?? scenes[index - 1];
  if (scene.sceneId === state.sceneId) {
    await openScene(next?.sceneId, { deleteCurrent: true });
    return;
  }
  const deleted = await runSceneOperation(async () => {
    await saveScenePatch((table) => {
      const stored = table.scenes ?? [];
      const index = stored.findIndex((item) => item.sceneId === scene.sceneId);
      if (index === -1) throw new Error('The selected scene changed. Reopen Scenes and try again.');
      const position = scenePosition(table);
      const patch = {
        scenes: stored.filter((item) => item.sceneId !== scene.sceneId),
        scenePosition: position - Number(index < position),
        ...trashScene(table, stored[index]),
      };
      return pruneSessionPlans(table, patch);
    });
    renderScenes(next.sceneId);
    $('scene-message').textContent = 'Scene deleted.';
  });
  if (deleted) $('scene-choice').focus({ preventScroll: true });
}

async function recoverDeletedScene(id) {
  const record = state.deletedScenes.find((entry) => entry.id === id);
  if (!record) return;
  const { scene } = record;
  const restored = await runSceneOperation(async () => {
    await saveScenePatch((table) => recoverScene(table, id));
    renderScenes(scene.sceneId ?? null, '');
    $('scene-message').textContent = `Restored ${sceneMapDetails(scene).name}.`;
  });
  if (restored) $('scene-choice').focus({ preventScroll: true });
}

async function addScene(event) {
  event.preventDefault();
  const name = $('scene-name').value.trim();
  if (!name || !canManageScenes()) return;
  const currentFolder = $('scene-folder-filter').value;
  const scene = { ...newScene(name), sceneFolder: currentFolder === '/' ? '' : currentFolder };
  state.scenes = [...state.scenes, scene];
  markChanged({ scenes: state.scenes });
  event.target.reset();
  renderScenes(scene.sceneId);
  $('scene-message').textContent = 'Scene added. Open it to set up its map.';
}

async function addSceneFolder(event) {
  event.preventDefault();
  if (!canManageScenes()) return;
  const folderName = $('scene-folder-name').value.trim();
  if (!folderName) return;
  const parent = $('scene-folder-filter').value;
  await runSceneOperation(async () => {
    const path = parseSceneFolder(parent && parent !== '/' ? `${parent}/${folderName}` : folderName);
    await saveScenePatch((table) => {
      const folders = table.sceneFolders ?? [];
      if (folders.includes(path)) throw new Error('That folder already exists.');
      if (folders.length >= 200) throw new Error('This campaign has reached its scene folder limit.');
      return { sceneFolders: [...folders, path] };
    });
    event.target.reset();
    renderScenes(state.sceneId, path);
    $('scene-message').textContent = 'Scene folder added.';
  });
}

async function removeSceneFolder() {
  const path = $('scene-folder-filter').value;
  if ($('scene-folder-remove').disabled || !canManageScenes()) return;
  const name = path.split('/').at(-1);
  if (!window.confirm(`Delete “${name}”? Its scenes and subfolders will move up one level.`)) return;
  const selected = selectedSceneId();
  const removed = await runSceneOperation(async () => {
    await saveScenePatch((table) => deleteSceneFolder(table, path));
    const parent = path.slice(0, Math.max(0, path.lastIndexOf('/')));
    renderScenes(selected, parent);
    $('scene-message').textContent = 'Folder deleted.';
  });
  if (removed) $('scene-folder-filter').focus({ preventScroll: true });
}

async function duplicateScene() {
  const sourceId = selectedSceneId();
  const duplicateId = crypto.randomUUID();
  if (sourceId === undefined || !canManageScenes()) return;
  await runSceneOperation(async () => {
    await saveScenePatch((table) => {
      const activeId = table.sceneId ?? null;
      const order = orderedScenes(table, sceneSnapshot(table));
      const index = order.findIndex(({ sceneId }) => sceneId === sourceId);
      const source = order[index];
      if (!source) throw new Error('The selected scene is no longer available.');
      order.splice(index + 1, 0, {
        ...structuredClone(source), sceneId: duplicateId, mapName: `${source.mapName.slice(0, 74)} copy`,
        mapVersion: source.mapFile ? crypto.randomUUID() : null,
      });
      return { scenes: order.filter(({ sceneId }) => sceneId !== activeId), scenePosition: order.findIndex(({ sceneId }) => sceneId === activeId) };
    });
    renderScenes(duplicateId);
    $('scene-message').textContent = 'Scene duplicated.';
  });
}

const scenePreview = $('scene-preview-dialog');
const scenePreviewImage = $('scene-preview-map').querySelector('img');
const gmNotesOpen = $('gm-notes-open');
gmNotesOpen.addEventListener('click', openGMNotesWindow);

function renderGMNotesWindow() {
  if (!gmNotesWindow) return;
  const title = gmNotesWindow.querySelector('[data-gm-notes-title]');
  const body = gmNotesWindow.querySelector('[data-gm-notes-body]');
  const heading = `GM notes · ${state.map.name}`;
  const content = state.gmNotes || 'No notes for this scene.';
  if (title.textContent !== heading) title.textContent = heading;
  if (body.textContent !== content) {
    body.textContent = content;
    body.scrollTop = 0;
  }
}

function openGMNotesWindow() {
  if (!isGM || !activeCampaign || workspace.inert) return;
  if (gmNotesWindow) {
    floatingWindows.focus(gmNotesWindow);
    return;
  }
  const panel = $('gm-notes-window-template').content.firstElementChild.cloneNode(true);
  gmNotesWindow = panel;
  gmNotesOpen.setAttribute('aria-expanded', 'true');
  panel.querySelector('[data-gm-notes-edit]').addEventListener('click', async () => {
    await previewScene(state.sceneId);
    if (scenePreview.open) previewNotes.focus({ preventScroll: true });
  });
  renderGMNotesWindow();
  floatingWindows.mount(panel, {
    point: { x: $('floating-windows').clientWidth, y: 88 },
    onClose() {
      panel.remove();
      gmNotesWindow = null;
      gmNotesOpen.setAttribute('aria-expanded', 'false');
      gmNotesOpen.focus({ preventScroll: true });
    },
  });
}

let previewRequest = 0;
let previewMapUrl;
let previewCameraScene;
const previewCamera = $('scene-preview-camera');
const previewFocus = $('scene-preview-focus');
const previewNotesForm = $('scene-preview-notes-form');
const previewNotes = $('scene-preview-notes');
const previewNotesSave = $('scene-preview-notes-save');
const previewNotesStatus = $('scene-preview-notes-status');
let previewNotesDraft;

previewNotesForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const draft = previewNotesDraft;
  if (!draft || !scenePreview.open || !canManageScenes() || previewNotesSave.disabled) return;
  previewNotesSave.disabled = previewNotes.readOnly = true;
  previewNotesStatus.textContent = 'Saving notes…';
  try {
    const gmNotes = parseSceneNotes(previewNotes.value);
    const { id, savedNotes } = draft;
    await markChanged((table) => {
      const onActiveScene = (table.sceneId ?? null) === id;
      const target = onActiveScene ? table : table.scenes?.find(({ sceneId }) => sceneId === id);
      if (!target || parseSceneNotes(target.gmNotes) !== savedNotes) {
        throw new Error('The scene or its notes changed. Reopen the preview before saving.');
      }
      return onActiveScene ? { gmNotes }
        : { scenes: table.scenes.map((scene) => scene === target ? { ...scene, gmNotes } : scene) };
    });
    if (state.sceneId === id) state.gmNotes = gmNotes;
    else state.scenes = state.scenes.map((scene) => scene.sceneId === id ? { ...scene, gmNotes } : scene);
    renderGMNotesWindow();
    if (scenePreview.open && previewNotesDraft === draft) {
      draft.savedNotes = gmNotes;
      previewNotesStatus.textContent = 'Notes saved.';
    }
  } catch (error) {
    if (scenePreview.open && previewNotesDraft === draft) previewNotesStatus.textContent = error.message;
  } finally {
    if (previewNotesDraft === draft) previewNotesSave.disabled = previewNotes.readOnly = false;
  }
});

previewNotes.addEventListener('input', () => { previewNotesStatus.textContent = ''; });

function drawPreviewFocus() {
  previewFocus.style.left = `${previewCamera.elements.x.valueAsNumber}%`;
  previewFocus.style.top = `${previewCamera.elements.y.valueAsNumber}%`;
}

previewCamera.addEventListener('input', drawPreviewFocus);
$('scene-preview-map').addEventListener('click', (event) => {
  if (previewCamera.hidden) return;
  const bounds = event.currentTarget.getBoundingClientRect();
  previewCamera.elements.x.value = Math.max(0, Math.min(100, Math.round(100 * (event.clientX - bounds.left) / bounds.width)));
  previewCamera.elements.y.value = Math.max(0, Math.min(100, Math.round(100 * (event.clientY - bounds.top) / bounds.height)));
  drawPreviewFocus();
});

previewCamera.addEventListener('submit', async (event) => {
  event.preventDefault();
  const scene = previewCameraScene;
  if (!scene || !canManageScenes() || !scenePreview.open) return;
  const button = previewCamera.querySelector('button');
  const status = $('scene-preview-status');
  if (button.disabled) return;
  button.disabled = true;
  try {
    const initialView = parseSceneView({
      x: previewCamera.elements.x.valueAsNumber / 100,
      y: previewCamera.elements.y.valueAsNumber / 100,
      zoom: previewCamera.elements.zoom.valueAsNumber / 100,
    });
    await markChanged((table) => {
      const target = table.scenes?.find(({ sceneId }) => sceneId === scene.sceneId);
      if (!target || (target.mapVersion ?? null) !== (scene.mapVersion ?? null)) {
        throw new Error('The scene or its map changed. Reopen the preview and try again.');
      }
      return { scenes: table.scenes.map((entry) => entry === target ? { ...entry, initialView } : entry) };
    });
    state.scenes = state.scenes.map((entry) => entry.sceneId === scene.sceneId
      && (entry.mapVersion ?? null) === (scene.mapVersion ?? null) ? { ...entry, initialView } : entry);
    if (scenePreview.open && previewCameraScene === scene) status.textContent = 'Starting view saved.';
  } catch (error) {
    if (scenePreview.open && previewCameraScene === scene) status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

function releaseScenePreview() {
  scenePreviewImage.removeAttribute('src');
  if (previewMapUrl) URL.revokeObjectURL(previewMapUrl);
  previewMapUrl = undefined;
}

scenePreview.addEventListener('close', () => {
  if (scenePreview.open) return;
  previewRequest++;
  releaseScenePreview();
  $('scene-preview-tokens').replaceChildren();
  previewNotesDraft = undefined;
  previewNotes.value = '';
});

async function previewScene(id) {
  if (!canManageScenes() || id === undefined || scenePreview.open) return;
  const current = id === state.sceneId;
  const scene = current ? { tokens: state.tokens, gmNotes: state.gmNotes } : state.scenes.find(({ sceneId }) => sceneId === id);
  if (!scene) return;
  const request = ++previewRequest;
  const frame = $('scene-preview-map');
  const status = $('scene-preview-status');
  const roster = $('scene-preview-roster');
  releaseScenePreview();
  frame.hidden = true;
  previewCameraScene = undefined;
  previewCamera.hidden = previewFocus.hidden = true;
  status.textContent = 'Loading preview…';
  roster.textContent = '';
  previewNotesDraft = { id, savedNotes: parseSceneNotes(scene.gmNotes) };
  previewNotes.value = previewNotesDraft.savedNotes;
  previewNotesSave.disabled = previewNotes.readOnly = false;
  previewNotesStatus.textContent = '';
  previewNotesForm.hidden = false;
  $('scene-preview-title').textContent = current ? state.map.name : sceneMapDetails(scene).name;
  scenePreview.showModal();
  try {
    const map = current && state.mapFile
      ? { ...state.map, url: URL.createObjectURL(state.mapFile) }
      : current ? state.map : await prepareSceneMap(scene);
    const ownsUrl = map.kind === 'upload';
    if (!scenePreview.open || request !== previewRequest) {
      if (ownsUrl) URL.revokeObjectURL(map.url);
      return;
    }
    previewMapUrl = ownsUrl ? map.url : undefined;
    if (map.url) scenePreviewImage.src = map.url;
    scenePreviewImage.hidden = !map.url;
    frame.style.aspectRatio = `${map.width} / ${map.height}`;
    const tokens = scene.tokens ?? [];
    $('scene-preview-tokens').replaceChildren(...tokens.map((token) => {
      const marker = document.createElement('span');
      marker.textContent = initials(token.name);
      marker.title = token.name;
      marker.style.left = `${Math.max(0, Math.min(100, token.x / map.width * 100))}%`;
      marker.style.top = `${Math.max(0, Math.min(100, token.y / map.height * 100))}%`;
      marker.style.borderColor = token.color;
      return marker;
    }));
    roster.textContent = tokens.length ? tokens.map(({ name, gmOnly }) => gmOnly ? `${name} (GM only)` : name).join(' · ') : 'No tokens placed.';
    status.textContent = map.url ? '' : 'No map assigned.';
    frame.hidden = !map.url && !tokens.length;
    if (!current && map.url) {
      previewCameraScene = scene;
      const view = scene.initialView ?? { x: 0.5, y: 0.5, zoom: 1 };
      previewCamera.elements.x.value = view.x * 100;
      previewCamera.elements.y.value = view.y * 100;
      previewCamera.elements.zoom.value = view.zoom * 100;
      drawPreviewFocus();
      previewCamera.hidden = previewFocus.hidden = false;
    }
  } catch (error) {
    if (scenePreview.open && request === previewRequest) status.textContent = error.message;
  }
}

function takePreloadedScene(target) {
  if (preloadedScene?.id !== target.sceneId || preloadedScene.sourceVersion !== (target.mapVersion ?? null)) return null;
  const { map } = preloadedScene;
  preloadedScene = null;
  return map;
}

async function preloadScene() {
  const id = selectedSceneId();
  if (!canManageScenes() || id === undefined || id === state.sceneId) return;
  await runSceneOperation(async () => {
    $('scene-message').textContent = 'Preparing scene…';
    await writeQueue;
    const { table } = await loadCampaign(activeCampaign.id);
    const target = (table.scenes ?? []).find(({ sceneId }) => sceneId === id);
    if (!target) throw new Error('The selected scene is no longer available.');
    const sourceVersion = target.mapVersion ?? null;
    const version = sourceVersion ?? (target.mapFile ? crypto.randomUUID() : null);
    const map = await prepareSceneMap({ ...target, mapVersion: version });
    if (preloadedScene?.map.kind === 'upload') URL.revokeObjectURL(preloadedScene.map.url);
    preloadedScene = { id, sourceVersion, map };
    const room = onlineRoom;
    if (target.mapFile && room && !uploadedSceneMaps.has(`${room.id}/${version}`)) {
      await liveApi.uploadMap(room, version, target.mapFile);
      uploadedSceneMaps.add(`${room.id}/${version}`);
    }
    $('scene-message').textContent = 'Scene preloaded. Open it when the table is ready.';
  });
}

async function openScene(selection, { deleteCurrent = false, partyPresetId = '', advance = null } = {}) {
  if (!canManageScenes()) return;
  if (selection === state.sceneId && !advance) {
    $('scenes-dialog').close();
    return;
  }
  const currentId = state.sceneId;
  await runSceneOperation(async (dialog) => {
    await writeQueue;
    const { table } = await loadCampaign(activeCampaign.id);
    function checkCurrent(latest) {
      if ((latest.sceneId ?? null) !== currentId) throw new Error('The active scene changed. Reopen Scenes and try again.');
    }
    function advanceSequence(latest) {
      const sequence = checkSceneSequence(latest, advance, advance.planId);
      return { sceneSequence: { ...sequence, next: sequence.next + 1 } };
    }
    checkCurrent(table);
    if (advance && selection === currentId) {
      await saveScenePatch((latest) => {
        checkCurrent(latest);
        return advanceSequence(latest);
      });
      dialog.close();
      toast(`Already in ${state.map.name}. Sequence advanced.`);
      return;
    }
    const previousTokens = table.tokens ?? [];
    const replacement = deleteCurrent && selection === undefined;
    const target = replacement && !table.scenes?.length
      ? newScene(BLANK_MAP.name)
      : (table.scenes ?? []).find((scene) => scene.sceneId === selection);
    if (!target) throw new Error('That scene could not be opened.');
    const preloaded = takePreloadedScene(target);
    const version = preloaded?.version ?? target.mapVersion ?? (target.mapFile ? crypto.randomUUID() : null);
    const map = preloaded ?? await prepareSceneMap({ ...target, mapVersion: version });
    try {
      await saveScenePatch((latest) => {
        checkCurrent(latest);
        if (replacement) {
          if (latest.scenes?.length) throw new Error('A scene was added. Reopen Scenes and try again.');
          return pruneSessionPlans(latest, { ...sceneSnapshot(target), scenes: [], scenePosition: 0,
            ...trashScene(latest, sceneSnapshot(latest)) });
        }
        const order = deleteCurrent ? latest.scenes ?? [] : orderedScenes(latest, sceneSnapshot(latest));
        const position = order.findIndex((scene) => scene.sceneId === selection);
        const selected = order[position];
        if (!selected || selected.mapVersion !== target.mapVersion || selected.mapKind !== target.mapKind) {
          throw new Error('The selected scene map changed. Reopen Scenes and try again.');
        }
        const scene = sceneSnapshot(selected);
        if (partyPresetId) {
          const partyPreset = (latest.partyPresets ?? []).find(({ id, kind }) => id === partyPresetId && kind === 'party');
          if (!partyPreset) throw new Error('This party preset was removed.');
          scene.tokens = placeParty(partyPreset, scene.tokens, {
            grid: scene.grid, map, sourceTokens: latest.tokens, characters: latest.characters,
          }).tokens;
        }
        const patch = {
          ...scene,
          mapVersion: version,
          scenes: order.filter((scene) => scene.sceneId !== selection),
          scenePosition: position,
        };
        if (deleteCurrent) return pruneSessionPlans(latest, { ...patch, ...trashScene(latest, sceneSnapshot(latest)) });
        return { ...patch, ...(advance && advanceSequence(latest)) };
      }, map);
      partySourceTokens = previousTokens;
    } finally {
      if (map.kind === 'upload' && map.url !== state.map.url) URL.revokeObjectURL(map.url);
    }
    dialog.close();
    toast(deleteCurrent ? 'Scene deleted. Opened ' + state.map.name : 'Opened ' + state.map.name);
  });
}

async function renderCampaignCheckpoints(campaign = activeCampaign) {
  if (!isGM || !campaign) return;
  const records = await listCampaignCheckpoints(campaign.id);
  if (campaign !== activeCampaign) return;
  const list = $('campaign-checkpoint-list');
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  list.replaceChildren(...records.map(({ id, reason, mapName, createdAt }) => {
    const row = document.createElement('li');
    const detail = document.createElement('small');
    detail.textContent = [reason, mapName, format.format(createdAt)].filter(Boolean).join(' · ');
    const restore = document.createElement('button');
    restore.className = 'button compact';
    restore.type = 'button';
    restore.textContent = 'Restore as copy';
    restore.setAttribute('aria-label', `Restore as copy from ${detail.textContent}`);
    restore.addEventListener('click', () => void changeCampaignCheckpoint(id));
    row.append(detail, document.createTextNode(' '), restore);
    return row;
  }));
  if (!records.length) $('campaign-checkpoint-status').textContent = 'No campaign checkpoints yet.';
}

async function changeCampaignCheckpoint(id = null) {
  const campaign = activeCampaign;
  if (!isGM || !campaign || workspace.inert || checkpointBusy) return;
  const control = $('campaign-checkpoint-save');
  const status = $('campaign-checkpoint-status');
  const link = $('campaign-checkpoint-open');
  checkpointBusy = true;
  control.disabled = true;
  link.hidden = true;
  status.textContent = id ? 'Restoring a copy…' : 'Saving checkpoint…';
  try {
    await writeQueue;
    if (campaign !== activeCampaign) return;
    if (id) {
      const copy = await recoverCampaignCheckpoint(campaign.id, id);
      channel?.postMessage({ id: copy.id });
      status.textContent = `Created ${copy.name}.`;
      link.href = `?campaign=${encodeURIComponent(copy.id)}&mode=gm`;
      link.hidden = false;
      link.focus();
    } else {
      await saveCampaignCheckpoint(campaign.id);
      await renderCampaignCheckpoints(campaign);
      status.textContent = 'Checkpoint saved.';
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    checkpointBusy = false;
    control.disabled = false;
  }
}

function refreshCampaignCheckpoints() {
  if (!$('campaign-checkpoints').open) return;
  void renderCampaignCheckpoints().catch((error) => { $('campaign-checkpoint-status').textContent = error.message; });
}

function openScenes(id = state.sceneId, folder) {
  renderScenes(id, folder);
  $('scene-message').textContent = '';
  $('scenes-dialog').showModal();
  refreshCampaignCheckpoints();
}

$('scenes-open').addEventListener('click', () => openScenes());
$('campaign-checkpoints').addEventListener('toggle', refreshCampaignCheckpoints);
$('campaign-checkpoint-save').addEventListener('click', () => void changeCampaignCheckpoint());

if (isGM) setupCampaignSearch({
  trigger: $('campaign-search-open'), dialog: $('campaign-search-dialog'), canOpen: canManageScenes,
  getItems() {
    const items = listedScenes().map((scene) => {
      const current = scene.sceneId === state.sceneId;
      const folder = scene.sceneFolder?.replaceAll('/', ' / ');
      return {
        title: sceneMapDetails(scene).name, kind: 'Scene',
        detail: [current ? 'Current scene' : 'Select in Scenes', folder].filter(Boolean).join(' · '),
        keywords: 'map', suggested: current,
        open() {
          if (!listedScenes().some(({ sceneId }) => sceneId === scene.sceneId)) return toast('That scene was removed.');
          openScenes(scene.sceneId, '');
          $('scene-choice').focus();
        },
      };
    });
    for (const { id, fields } of state.characters) {
      items.push({ title: fields.name, kind: 'Character sheet', detail: fields.className,
        open: () => characters.openSheet(id) });
    }
    for (const { id, title, quest, shared, pages = [] } of state.handouts) {
      const visibility = shared ? 'Shared' : 'GM only';
      const kind = quest ? 'Quest' : pages.length ? 'Journal' : 'Handout';
      const progress = quest === 'completed' ? 'Completed' : quest ? 'Active' : '';
      items.push({ title, kind, detail: [progress, visibility].filter(Boolean).join(' · '), keywords: 'handout',
        open: () => handouts.openWindow(id, { page: 0 }) });
      pages.forEach((page, index) => {
        items.push({ title: page.title, kind: 'Journal page', detail: `${title} · ${visibility}`, keywords: 'handout',
          open() {
            const latest = state.handouts.find((entry) => entry.id === id)?.pages;
            const pageIndex = latest?.[index]?.title === page.title ? index : latest?.findIndex((entry) => entry.title === page.title);
            if (pageIndex == null || pageIndex < 0) return toast('That journal page was removed or renamed.');
            handouts.openWindow(id, { page: pageIndex + 1 });
          },
        });
      });
    }
    for (const token of visibleTokens()) {
      const sceneId = state.sceneId;
      items.push({ title: token.name, kind: 'Token', detail: token.gmOnly ? 'Current scene · GM only' : 'Current scene',
        open() {
          const current = sceneId === state.sceneId && visibleTokens().find(({ id }) => id === token.id);
          if (!current) return toast('That token is no longer on the current map.');
          selectToken(current.id);
          revealMap();
          board.centerOn(current.x, current.y);
        },
      });
    }
    const suggestedTabs = ['initiative', 'characters', 'handouts', 'library'];
    for (const name of tabNames) {
      items.push({ title: $(`${name}-tab`).textContent.trim(), kind: 'Panel', suggested: suggestedTabs.includes(name),
        open() {
          setTab(name);
          revealControls();
        },
      });
    }
    return items;
  },
});

$('scenes-dialog').addEventListener('cancel', (event) => {
  if ($('scenes-dialog').inert) event.preventDefault();
});
$('scene-add-form').addEventListener('submit', addScene);
$('scene-import-map').addEventListener('click', () => $('scene-map-file').click());
$('scene-map-file').addEventListener('change', importNewSceneMaps);
$('scene-folder-form').addEventListener('submit', addSceneFolder);
$('scene-folder-remove').addEventListener('click', removeSceneFolder);
$('scene-folder-filter').addEventListener('change', ({ currentTarget }) => renderScenes(state.sceneId, currentTarget.value));
$('scene-switch-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const id = selectedSceneId();
  if (id !== undefined) void openScene(id, { partyPresetId: $('scene-party-field').hidden ? '' : $('scene-party').value });
});
$('scene-choice').addEventListener('change', updateSceneControls);
$('scene-sequence-add').addEventListener('click', async () => {
  const id = selectedSceneId();
  if (id === undefined) return;
  if (await changeSceneSequence((sequence, table) => {
    if (!orderedScenes(table, { sceneId: table.sceneId ?? null }).some(({ sceneId }) => sceneId === id)) {
      throw new Error('That scene is no longer available.');
    }
    return { ...sequence, entries: [...sequence.entries, id] };
  })) $('scene-message').textContent = 'Scene added to the sequence.';
});
$('scene-sequence-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-sequence-action]');
  if (!button || button.disabled || button.hidden) return;
  const index = Number(button.closest('li').dataset.sequenceIndex);
  const action = button.dataset.sequenceAction;
  const destination = action === 'next' ? state.sceneSequence.next : index + (action === 'up' ? -1 : 1);
  const saved = await changeSceneSequence(({ entries, next }) => {
    if (action === 'remove') {
      entries.splice(index, 1);
      return { entries, next: next - Number(index < next) };
    }
    if (action === 'next') {
      const [selected] = entries.splice(index, 1);
      entries.splice(next, 0, selected);
    } else {
      [entries[index], entries[destination]] = [entries[destination], entries[index]];
    }
    return { entries, next };
  });
  if (!saved) return;
  if (action === 'next') {
    $('scene-sequence-next').focus();
    return;
  }
  const focusIndex = action === 'remove' ? Math.min(index, state.sceneSequence.entries.length - 1) : destination;
  const row = $('scene-sequence-list').children[focusIndex];
  (row?.querySelector(`[data-sequence-action="${action}"]:enabled`) ?? row?.querySelector('button:enabled')
    ?? $('scene-sequence-add')).focus();
});
$('scene-sequence-restart').addEventListener('click', () => void changeSceneSequence((sequence) => ({ ...sequence, next: 0 })));
$('scene-sequence-clear').addEventListener('click', () => {
  if (canManageScenes() && window.confirm('Clear all scenes from the session?')) {
    void changeSceneSequence(() => ({ entries: [], next: 0 }));
  }
});
function advanceSceneSequence() {
  const advance = { ...state.sceneSequence, planId: state.sessionPlans.id };
  if (advance.next < advance.entries.length) void openScene(advance.entries[advance.next], { advance });
}
$('scene-next').addEventListener('click', advanceSceneSequence);
$('scene-next-preview').addEventListener('click', () => {
  const { entries, next } = state.sceneSequence;
  if (next < entries.length) void previewScene(entries[next]);
});
$('scene-sequence-next').addEventListener('click', advanceSceneSequence);
$('scene-sequence-defer').addEventListener('click', async () => {
  const { entries, next } = state.sceneSequence;
  if (entries.length - next < 2) return;
  const name = $('scene-next-name').textContent;
  const saved = await changeSceneSequence(({ entries: latest, next: index }) => ({
    entries: [...latest.slice(0, index), ...latest.slice(index + 1), latest[index]],
    next: index,
  }));
  if (saved && $('scenes-dialog').open) {
    $('scene-message').textContent = `Moved ${name} to the end of the session.`;
  }
});
$('scene-duplicate').addEventListener('click', () => void duplicateScene());
$('scene-preload').addEventListener('click', () => void preloadScene());
$('scene-preview-open').addEventListener('click', () => void previewScene(selectedSceneId()));
$('scene-view-save').addEventListener('click', () => void changeStartingView(true));
$('scene-view-clear').addEventListener('click', () => void changeStartingView(false));
$('scene-up').addEventListener('click', () => moveScene(-1));
$('scene-down').addEventListener('click', () => moveScene(1));
$('scene-sort').addEventListener('click', () => {
  if (!canManageScenes()) return;
  const scenes = listedScenes().sort((a, b) =>
    sceneMapDetails(a).name.localeCompare(sceneMapDetails(b).name, undefined, { numeric: true, sensitivity: 'base' }));
  saveSceneOrder(scenes, selectedSceneId(), 'Scenes sorted by name.');
});
$('scene-edit').addEventListener('click', () => {
  const scene = listedScenes().find((item) => item.sceneId === selectedSceneId());
  if (!scene || !canManageScenes()) return;
  $('scene-edit-name').value = sceneMapDetails(scene).name;
  $('scene-edit-folder').replaceChildren(new Option('Unfiled', ''), ...sceneFolderOptions());
  $('scene-edit-folder').value = scene.sceneFolder ?? '';
  const { distance, unit } = parseSceneScale(scene.sceneScale);
  $('scene-edit-scale').value = distance;
  $('scene-edit-unit').value = unit;
  $('scene-edit-form').hidden = false;
  $('scene-edit').setAttribute('aria-expanded', 'true');
  $('scene-edit-name').focus();
});
$('scene-edit-cancel').addEventListener('click', () => {
  closeSceneEditor();
  $('scene-edit').focus({ preventScroll: true });
});
$('scene-edit-form').addEventListener('submit', editScene);
$('scene-delete').addEventListener('click', deleteScene);

async function handleTableFiles(input, callback, options) {
  const file = input.files[0];
  input.value = '';
  await handleTableFile(file, callback, options);
}

async function handleTableFile(file, callback, { fromHome = false } = {}) {
  const allowed = fromHome ? !activeCampaign && !$('campaign-home').hidden
    : isGM && activeCampaign && !workspace.inert;
  if (!allowed || !file || tableFileBusy) return;
  tableFileBusy = true;
  if (fromHome) home.setError('');
  $('home-import-backup').disabled = true;
  $('upload-map').disabled = true;
  $('import-table').disabled = true;
  $('export-table').disabled = true;
  try {
    await callback(file);
  } catch (error) {
    if (fromHome) home.setError(error.message);
    else toast(error.message);
  } finally {
    tableFileBusy = false;
    $('home-import-backup').disabled = false;
    $('upload-map').disabled = false;
    $('import-table').disabled = false;
    $('export-table').disabled = backupExporting;
  }
}

async function openBackup(file) {
  const contents = await importTable(file);
  const table = {
    ...emptyTable(BLANK_MAP), ...contents,
    mapVersion: contents.mapFile ? crypto.randomUUID() : null,
    initialView: contents.initialView ?? null,
    sceneFolder: contents.sceneFolder ?? '',
    sceneScale: contents.sceneScale ?? defaultSceneScale,
    vision: contents.vision ?? defaultVision,
    annotations: contents.annotations ?? defaultAnnotations,
    regions: contents.regions ?? defaultRegions,
  };
  const preparedMap = await prepareSceneMap(table);
  try {
    await reviewBackup(file.name, { ...table, mapName: preparedMap.name }, preparedMap);
  } finally {
    if (table.mapFile && preparedMap.url !== state.map.url) URL.revokeObjectURL(preparedMap.url);
  }
}

async function reviewBackup(filename, table, preparedMap) {
  const dialog = $('backup-review-dialog');
  const close = $('backup-review-close');
  const copy = $('backup-review-copy');
  const replace = $('backup-review-replace');
  const canReplace = Boolean(isGM && activeCampaign);
  const name = $('backup-review-name');
  const openCopy = $('backup-review-open-copy');
  const status = $('backup-review-status');
  const listeners = new AbortController();
  const { signal } = listeners;
  let saving = false;
  let savedCopy = false;
  const suffix = ' (restored)';
  const count = (quantity, noun) => `${quantity} ${noun}${quantity === 1 ? '' : 's'}`;
  $('backup-review-file').textContent = filename;
  $('backup-review-summary').textContent = [
    `Active scene: ${table.mapName}`,
    count(1 + table.scenes.length, 'scene'),
    count(table.characters.length, 'character sheet'),
    count(table.handouts.length, 'handout'),
  ].join(' · ');
  name.value = (activeCampaign?.name ?? table.mapName).slice(0, name.maxLength - suffix.length) + suffix;
  replace.hidden = $('backup-review-replace-help').hidden = !canReplace;
  status.textContent = onlineRoom ? 'Replacing the campaign updates its live room. Existing invitations stay tied to that room.' : '';
  openCopy.hidden = true;
  openCopy.removeAttribute('href');
  name.disabled = copy.disabled = replace.disabled = close.disabled = false;

  async function applyBackup(asCopy) {
    if (saving || savedCopy || (asCopy ? !name.reportValidity() : !canReplace)) return;
    saving = true;
    name.disabled = copy.disabled = replace.disabled = close.disabled = true;
    status.textContent = 'Saving campaign…';
    try {
      if (asCopy) {
        const campaign = await createCampaign(name.value, { ...table, onlineRoom: null });
        channel?.postMessage({ id: campaign.id });
        if (!canReplace) await refreshLibrary();
        openCopy.href = `?campaign=${encodeURIComponent(campaign.id)}&mode=gm`;
        openCopy.hidden = false;
        savedCopy = true;
        status.textContent = `Created ${campaign.name}.`;
        openCopy.focus();
      } else {
        workspace.inert = true;
        try {
          await saveScenePatch(table, preparedMap, { checkpoint: 'Before restoring a backup' });
          if (!board.applyView(state.initialView)) board.fit();
        } finally {
          workspace.inert = false;
          void synchronizeCampaign();
        }
        dialog.close();
        toast('Campaign restored from backup.');
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      saving = false;
      close.disabled = false;
      name.disabled = copy.disabled = replace.disabled = savedCopy;
    }
  }

  close.addEventListener('click', () => { if (!saving) dialog.close(); }, { signal });
  dialog.addEventListener('cancel', (event) => { if (saving) event.preventDefault(); }, { signal });
  copy.addEventListener('click', () => void applyBackup(true), { signal });
  replace.addEventListener('click', () => void applyBackup(false), { signal });
  name.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    void applyBackup(true);
  }, { signal });
  const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true, signal }));
  try {
    dialog.showModal();
    await closed;
  } finally {
    listeners.abort();
  }
}

async function downloadBackup() {
  if (!isGM || !activeCampaign || tableFileBusy || backupExporting) return;
  const button = $('export-table');
  const label = $('export-table-label');
  const progress = $('backup-export-progress');
  backupExporting = true;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  label.textContent = progress.textContent = 'Preparing backup…';
  try {
    await writeQueue;
    const table = structuredClone(snapshot());
    const blob = await exportTable(table, {
      onProgress({ completed, total }) {
        label.textContent = `Backup ${completed}/${total}`;
        progress.textContent = `Preparing backup. ${completed} of ${total} scenes.`;
      },
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const basename = table.mapName.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '');
    link.download = `${basename || 'table'}.vtt`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast('Table backup downloaded');
  } catch (error) {
    toast(error.message);
  } finally {
    backupExporting = false;
    button.removeAttribute('aria-busy');
    label.textContent = 'Save backup';
    progress.textContent = '';
    button.disabled = tableFileBusy;
  }
}

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener('click', () => setTab(tabNames[index]));
  tab.addEventListener('keydown', (event) => {
    const directions = { ArrowLeft: -1, ArrowRight: 1 };
    const shift = directions[event.key];
    if (shift === undefined && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + shift + tabs.length) % tabs.length;
    setTab(tabNames[next], true);
  });
}

$('phone-map').addEventListener('click', revealMap);
$('phone-controls').addEventListener('click', revealControls);
$('select-tool').addEventListener('click', () => selectTool('select'));
$('ping-tool').addEventListener('click', () => selectTool(mode === 'ping' ? 'select' : 'ping'));
$('pan-tool').addEventListener('click', () => selectTool('pan'));
$('ruler-tool').addEventListener('click', toggleRuler);
$('ruler-mode').addEventListener('change', updateRulerOptions);
$('ruler-snap').addEventListener('change', updateRulerOptions);
$('ruler-undo').addEventListener('click', board.undoRoutePoint);
$('ruler-clear').addEventListener('click', board.clearMeasurement);
$('ruler-width').addEventListener('input', (event) => {
  if (!event.currentTarget.validity.valid || !Number.isFinite(event.currentTarget.valueAsNumber)) return;
  rulerWidth = event.currentTarget.valueAsNumber;
  updateRulerOptions();
});
$('ruler-width').addEventListener('change', (event) => {
  event.currentTarget.value = rulerWidth;
});
$('grid-tool').addEventListener('click', () => {
  setTab('grid');
  if ($('phone-controls').offsetWidth) revealControls();
  else $('grid-tab').scrollIntoView({ block: 'nearest' });
});
$('zoom-out').addEventListener('click', () => board.zoomBy(1 / 1.2));
$('zoom-in').addEventListener('click', () => board.zoomBy(1.2));
$('zoom-fit').addEventListener('click', board.fit);
$('show-shortcuts').addEventListener('click', () => $('shortcuts-dialog').showModal());
$('new-token').addEventListener('click', () => openTokenDialog());
$('pause-player-movement').addEventListener('click', toggleMovementPause);
$('pause-board-movement').addEventListener('click', toggleMovementPause);
$('undo-token-move')?.addEventListener('click', undoGMTokenMove);
$('live-open').addEventListener('click', () => {
  updateOnlineControls();
  $('live-dialog').showModal();
});
$('live-start').addEventListener('click', startOnline);
$('live-end').addEventListener('click', endOnline);
$('live-site').addEventListener('input', updateInvite);
$('live-player-form').addEventListener('submit', addCampaignPlayer);
$('live-invite-player').addEventListener('change', updateInvite);
$('live-copy').addEventListener('click', async () => {
  const room = onlineRoom;
  if (!room) return;
  const player = state.players.find(({ id }) => id === $('live-invite-player').value);
  const invite = $('live-invite');
  $('live-copy').disabled = true;
  try {
    if (player && (namedInvite?.room !== room || namedInvite.playerId !== player.id)) {
      const key = await makePlayerInviteKey(room, player.id);
      await liveApi.invite(room, player, key);
      if (onlineRoom !== room || $('live-invite-player').value !== player.id) return;
      namedInvite = { room, playerId: player.id, key };
      updateInvite();
    }
    if (!invite.value) return;
    try {
      await navigator.clipboard.writeText(invite.value);
      $('live-panel-status').textContent = player ? 'Invite copied for ' + player.name : 'Spectator invite copied';
    } catch {
      invite.focus();
      invite.select();
      $('live-panel-status').textContent = 'Copy the selected invite link.';
    }
  } catch (error) {
    $('live-panel-status').textContent = error.message;
  } finally {
    updateInvite();
  }
});
$('manage-add-token').addEventListener('click', () => openTokenDialog());
$('edit-token').addEventListener('click', () => openTokenDialog(selectedToken()));
$('focus-token').addEventListener('click', () => {
  const token = selectedToken();
  if (token) {
    board.centerOn(token.x, token.y);
    if ($('phone-map').offsetWidth) revealMap();
  }
});
$('token-form').addEventListener('submit', submitToken);
$('open-token-sheet').addEventListener('click', () => openTokenSheet());
$('token-health-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const token = selectedToken();
  const amount = $('token-health-amount').valueAsNumber;
  const operation = event.submitter?.value;
  if (!isGM || !activeCampaign || workspace.inert || !token || tokenHealthSaving
    || !['temp', 'damage', 'heal'].includes(operation) || !Number.isInteger(amount) || amount < 0) return;
  if (!amount && operation !== 'temp') return;
  const { sceneId, map } = state;
  const room = onlineRoom;
  tokenHealthSaving = true;
  renderTokenHealthForm();
  try {
    if (room) {
      if (navigator.onLine === false) throw new Error('Reconnect to update token health in the live room.');
      await writeQueue;
      await syncPendingRoomWrites(room);
      if (onlineRoom !== room || sceneId !== state.sceneId || map.version !== state.map.version) {
        throw new Error('The scene changed. Select a token on the current map.');
      }
      await liveApi.adjustTokenHealth(room, { tokenId: token.id, amount, operation, sceneId, mapVersion: map.version });
      requestOnlinePull(true);
      return;
    }
    const saved = await markChanged((table) => {
      if ((table.sceneId ?? null) !== sceneId || (table.mapVersion ?? null) !== map.version) {
        throw new Error('The scene changed. Select a token on the current map.');
      }
      return adjustTokenHealth(table, token.id, amount, operation);
    });
    if (state.sceneId === sceneId && state.map.version === map.version) state.tokens = saved.table.tokens;
    state.characters = saved.table.characters ?? [];
    render();
  } catch (error) {
    if (room && error.network && error.action === 'token-health') {
      toast('Connection lost. Check the updated HP after reconnecting.');
      requestOnlinePull(true);
    } else toast(error.message);
  } finally {
    tokenHealthSaving = false;
    renderTokenHealthForm();
  }
});
$('initiative-token').addEventListener('change', () => {
  $('initiative-score').value = state.tokens.find((token) => token.id === $('initiative-token').value)?.initiative ?? '';
  updateInitiativeRoll();
});
$('initiative-roll').addEventListener('click', async ({ currentTarget }) => {
  const token = initiativeRollToken();
  if (!token) return;
  currentTarget.disabled = true;
  try { toast(await sendCharacterAction(token.characterId, 'initiative', 0, token)); }
  catch (error) { toast(error.message); }
  finally { updateInitiativeRoll(); }
});
$('initiative-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const id = $('initiative-token').value;
  const initiative = $('initiative-score').valueAsNumber;
  if (state.tokens.some((token) => token.id === id) && Number.isInteger(initiative)) {
    changeTokenFields(new Map([[id, { initiative }]]));
  }
});
$('initiative-next').addEventListener('click', () => advanceInitiative());
$('initiative-end').addEventListener('click', () => advanceInitiative(true));
$('delete-token').addEventListener('click', deleteToken);
$('token-gm-only').addEventListener('change', updateTokenAccess);
$('token-character').addEventListener('change', updateTokenAccess);
$('link-room-account').addEventListener('click', async ({ currentTarget: button }) => {
  const room = onlineRoom;
  if (!room || !onlineGuest) return;
  button.disabled = true;
  try {
    const token = await accountApi.accessToken();
    if (!token) {
      friends.open();
      return;
    }
    await liveApi.claimPlayer(room, token);
    button.hidden = true;
    void pullOnline();
    toast('Your Tablewild account is linked to this room player.');
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});

$('adjust-grid').addEventListener('click', startGridAdjustment);
for (const button of document.querySelectorAll('[data-vision-tool]')) {
  button.addEventListener('click', () => startVisionTool(button.dataset.visionTool));
}
$('vision-done').addEventListener('click', () => selectTool('select'));
$('vision-fog').addEventListener('change', () => updateVision({ fog: $('vision-fog').checked }));
$('vision-ambient').addEventListener('change', () => updateVision({ ambient: $('vision-ambient').checked }));
$('vision-sight').addEventListener('change', () => updateVision({ sight: $('vision-sight').valueAsNumber }));
$('vision-preview').addEventListener('change', () => {
  selectTool('select');
  previewVision = $('vision-preview').checked;
  renderBoard();
  revealMap();
});
$('shape-grid').addEventListener('click', startGridShape);
$('grid-brush-erase').addEventListener('click', () => setGridShapeBrush('erase'));
$('grid-brush-restore').addEventListener('click', () => setGridShapeBrush('restore'));
$('grid-shape-apply').addEventListener('click', () => finishGridShape(true, true));
$('grid-shape-cancel').addEventListener('click', () => finishGridShape(false, true));
$('grid-adjust-apply').addEventListener('click', () => finishGridAdjustment(true, true));
$('grid-adjust-cancel').addEventListener('click', () => finishGridAdjustment(false, true));
$('calibrate-grid').addEventListener('click', startAlignment);
$('alignment-cancel').addEventListener('click', stopAlignment);
$('alignment-form').addEventListener('submit', completeAlignment);
$('alignment-dialog').addEventListener('close', () => {
  if (mode === 'align') stopAlignment();
});
$('reset-grid').addEventListener('click', () => updateGrid(defaultGrid()));
for (const [id, key] of [['grid-visible', 'visible'], ['grid-snap', 'snap']]) {
  $(id).addEventListener('change', () => updateGrid({ [key]: $(id).checked }));
}
for (const [id, key] of [['grid-size', 'size'], ['grid-x', 'offsetX'], ['grid-y', 'offsetY']]) {
  $(id).addEventListener('change', () => {
    const value = $(id).valueAsNumber;
    if (!Number.isFinite(value)) {
      renderGridSettings();
      return;
    }
    const next = key === 'size' ? Math.min(512, Math.max(8, value)) : value % currentGrid().size;
    updateGrid({ [key]: rounded(next) });
  });
}
$('grid-opacity').addEventListener('input', () => updateGrid({ opacity: $('grid-opacity').valueAsNumber / 100 }));

$('upload-map').addEventListener('click', () => $('map-file').click());
const mapDropTarget = $('viewport');
mapDropTarget.addEventListener('dragover', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  const canImport = Boolean(canManageScenes());
  event.dataTransfer.dropEffect = canImport ? 'copy' : 'none';
  mapDropTarget.classList.toggle('map-drop-ready', canImport);
});
mapDropTarget.addEventListener('dragleave', (event) => {
  if (!mapDropTarget.contains(event.relatedTarget)) mapDropTarget.classList.remove('map-drop-ready');
});
mapDropTarget.addEventListener('drop', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  mapDropTarget.classList.remove('map-drop-ready');
  if (!canManageScenes()) return;
  const files = event.dataTransfer.files;
  if (files.length !== 1) return toast('Drop one map file at a time.');
  if (state.map.kind !== 'blank' && !window.confirm(`Replace the map for “${state.map.name}”?`)) return;
  void handleTableFile(files[0], uploadMap);
});
$('share-view').addEventListener('click', shareMapView);
$('follow-view').addEventListener('click', () => {
  followSharedView = !followSharedView;
  $('follow-view').setAttribute('aria-pressed', String(followSharedView));
  lastSharedViewId = null;
  followMapView();
});
$('import-table').addEventListener('click', () => $('table-file').click());
$('home-import-backup').addEventListener('click', () => $('home-backup-file').click());
$('home-backup-file').addEventListener('change', () => handleTableFiles($('home-backup-file'), openBackup, { fromHome: true }));
$('export-table').addEventListener('click', downloadBackup);
$('map-file').addEventListener('change', () => handleTableFiles($('map-file'), uploadMap));
$('table-file').addEventListener('change', () => handleTableFiles($('table-file'), openBackup));
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => $(button.dataset.close).close());
}

document.addEventListener('keydown', (event) => {
  if (workspace.inert || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  if (document.querySelector('dialog[open]')) return;
  const key = event.key.toLowerCase();
  if (mode === 'vision' && key === 'escape') {
    event.preventDefault();
    selectTool('select');
    return;
  }
  if (mode === 'ruler' && key === 'escape') {
    event.preventDefault();
    selectTool('select');
    $('ruler-tool').focus({ preventScroll: true });
    return;
  }
  if ((mode === 'align' || mode === 'grid-edit' || mode === 'grid-shape') && key === 'escape') {
    event.preventDefault();
    if (gridDraft) finishGridAdjustment(false, true);
    else if (gridShapeDraft) finishGridShape(false, true);
    else stopAlignment();
    return;
  }
  if (event.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if (mode === 'select' && !event.isComposing && characters.runHotbarShortcut(key, event.repeat)) {
    event.preventDefault();
    return;
  }
  const actions = {
    v: () => selectTool('select'),
    h: () => selectTool('pan'),
    p: () => selectTool(mode === 'ping' ? 'select' : 'ping'),
    r: toggleRuler,
    ...(isGM ? { g: () => setTab('grid', true) } : {}),
    f: board.fit,
    '+': () => board.zoomBy(1.2),
    '=': () => board.zoomBy(1.2),
    '-': () => board.zoomBy(1 / 1.2),
  };
  if (actions[key] && Object.hasOwn(actions, key)) {
    event.preventDefault();
    actions[key]();
  }
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const direction = directions[event.key];
  const token = selectedToken();
  if (mode === 'select' && event.target === $('viewport') && direction && canMoveToken(token)) {
    event.preventDefault();
    const step = state.grid.size * (state.grid.snap ? 1 : 0.25) * (event.shiftKey ? 4 : 1);
    const next = board.positionWithinMap(token, token.x + direction[0] * step, token.y + direction[1] * step);
    moveToken(token.id, next.x, next.y);
  }
});

async function refreshLibrary() {
  try {
    home.render(await listCampaigns());
  } catch (error) {
    home.setError(error.message);
  }
}

async function openCampaign(campaign) {
  activeCampaign = campaign;
  updateLiveFeatures();
  document.body.dataset.view = role;
  renderCampaignTitle();
  $('table-mode').textContent = isGM ? 'GM mode' : 'Player mode';
  $('player-window').href = `?campaign=${encodeURIComponent(campaign.id)}&mode=player`;
  if (!isGM) $('token-list-hint').textContent = 'Select any visible token to locate it. Use your named live invite to move your tokens.';
  $('table-actions').hidden = false;
  workspace.hidden = false;
  await restoreTable(campaign.table);
  lastAppliedAt = campaign.updatedAt;
  saveStatus('Saved locally', 'saved');
  workspace.inert = false;
  if (isGM && campaign.table.onlineRoom) {
    onlineRoom = campaign.table.onlineRoom;
    if (campaign.table.discordVoiceUrl !== undefined) {
      const url = state.discordVoiceUrl;
      onlineChanges.push({ apply: (current) => (current.discordVoiceUrl ?? null) === url ? current : { ...current, discordVoiceUrl: url } });
    }
    updateOnlineControls();
    void pullOnline();
  }
  void synchronizeCampaign();
}

$('campaign-home-link').addEventListener('click', async (event) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  await writeQueue;
  window.location.assign($('campaign-home-link').href);
});

channel?.addEventListener('message', (event) => {
  if (!activeCampaign) void refreshLibrary();
  else if (activeCampaign.id === event.data?.id) {
    if (!event.data.cameraFocus) void synchronizeCampaign();
    else if (!isGM && !onlineGuest) {
      latestSharedView = event.data.cameraFocus;
      followMapView();
    }
  }
});
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  if (onlineRoom) requestOnlinePull(true);
  if (activeCampaign) void synchronizeCampaign();
  else void refreshLibrary();
});
window.addEventListener('hashchange', () => {
  if (role === 'player') location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) requestOnlinePull();
});

$('live-retry')?.addEventListener('click', () => requestOnlinePull(true));
$('room-join-retry')?.addEventListener('click', () => location.reload());
window.addEventListener('offline', () => {
  if (!onlineRoom) return;
  clearOnlinePullTimer();
  offlineRoomStatus();
});
window.addEventListener('online', () => {
  if (joinRetry) location.reload();
  else if (onlineRoom) {
    showOnline('Reconnecting to the room…', false, true);
    requestOnlinePull(true);
  }
});

const discordResult = await discordReturn;
try {
  let handoffContext;
  if (incomingHandoff) {
    const { key, context } = await liveApi.consumeHandoff(incomingHandoff);
    onlineGuest = { id: incomingHandoff.id, key, isGuest: true };
    history.replaceState(null, '', inviteLink({ id: onlineGuest.id, inviteKey: key }));
    handoffContext = context;
    setLowData(context.lowData);
  }
  if (onlineGuest) {
    await joinOnline(onlineGuest);
    if (handoffContext) {
      if ((handoffContext.sceneId ?? null) === state.sceneId && (handoffContext.mapVersion ?? null) === state.map.version) {
        if (handoffContext.view) board.applyView(handoffContext.view);
        if (handoffContext.selectedTokenId) selectToken(handoffContext.selectedTokenId);
      }
      characters.restoreHandoff(handoffContext);
    }
  } else {
    await initializeCampaigns({ name: STARTER_MAP.name, table: { ...emptyTable(STARTER_MAP), tokens: STARTER_TOKENS } });
  }
  if (!onlineGuest && requestedCampaignId && (isGM || role === 'player')) {
    const campaign = await loadCampaign(requestedCampaignId);
    if (campaign) await openCampaign(campaign);
    else home.setError('That campaign could not be found on this browser.');
  }
} catch (error) {
  activeCampaign = null;
  workspace.hidden = true;
  $('table-actions').hidden = true;
  joinRetry = Boolean((onlineGuest || incomingHandoff) && (navigator.onLine === false || error.network
    || error.status === 429 || error.status >= 500 || (error.action === 'map' && error.status === 404)));
  if (joinRetry && $('room-join-retry')) $('room-join-retry').hidden = false;
  home.setError(joinRetry && navigator.onLine === false ? 'You’re offline. Reconnect to join the live room.' : error.message);
}
if (!activeCampaign) {
  document.body.dataset.view = 'home';
  $('campaign-home').hidden = false;
  await refreshLibrary();
}
document.querySelector('.masthead').inert = false;
if (discordResult) void friends.open(discordResult);
