import { games, capacity } from './catalog.js';
import { start, nextRound, move, viewMatch, handleDeparture, handleRoomDeparture } from './games.js';
import { requireMove } from './validation.js';
import { emotes, normalizeWildling, publicGesture, seatWildling } from './wildling-data.js';
import { parseDiscordVoiceUrl, removeCallParticipant } from '../tablewild-live/call-data.js';

function selectGame(room, game, powerups = room.powerups, conquestMode = room.conquestMode) {
  const spec = games.find(g => g.id === game);
  requireMove(spec, 'Select a game.');
  requireMove(room.players.length <= (spec.roomCapacity ?? capacity), 'Remove extra seats before switching to this game.');
  room.game = game;
  room.powerups = game === 'eights' && powerups === true;
  room.conquestMode = game === 'conquest' && conquestMode === 'quick' ? 'quick' : 'classic';
  room.match = null;
  room.selection = crypto.randomUUID();
}

function join(room, identity, name, appearance, optional = false) {
  name = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  if (!name && optional) {
    const used = new Set(room.players.map(player => player.name.toLowerCase()));
    let number = 1;
    while (used.has('guest ' + number)) number++;
    name = 'Guest ' + number;
  }
  requireMove(name && name.length <= 24, 'Enter a name up to 24 characters.');
  requireMove(!room.players.some(p => p.name.toLowerCase() === name.toLowerCase()), 'That name is taken.');
  const spec = games.find(g => g.id === room.game);
  requireMove(room.players.length < (spec.roomCapacity ?? capacity), 'This table is full.');
  room.players.push({ id: crypto.randomUUID(), identity, name,
    ...(appearance && { appearance: normalizeWildling(appearance) }) });
}

export function createRoom(identity, { game, name, powerups, conquestMode, appearance }, now) {
  const room = { players: [], hostSeen: now };
  selectGame(room, game, powerups, conquestMode);
  join(room, identity, name, appearance);
  return room;
}

function removePlayer(room, id, now) {
  const index = room.players.findIndex(p => p.id === id);
  requireMove(index >= 0, 'That player has left.');
  room.players.splice(index, 1);
  if (!index || room.discordVoiceEditor === id) room.discordVoiceEditor = null;
  if (room.tableCall) room.tableCall = removeCallParticipant(room.tableCall, id, now);
  if (!index) room.hostSeen = now;
  const match = room.match;
  if (!match) return;
  const { min } = games.find(g => g.id === room.game);
  if (room.players.length >= min && handleRoomDeparture(room, id, now)) return;
  if (!match.hands[id]) return;
  if (room.players.length < min || room.game === 'hand-and-foot' || match.phase === 'finished'
    || (room.game === 'market' && match.order.length <= min)) {
    selectGame(room, room.game);
    return;
  }
  handleDeparture(room, id, now);
}

export function updateRoom(room, identity, action, now) {
  const me = room.players.find(p => p.identity === identity);
  if (action.type === 'join' && !me) {
    join(room, identity, action.name, action.appearance, true);
    return true;
  }
  if (!me) throw Object.assign(new Error('Your seat is no longer active.'), { status: 403 });
  const host = room.players[0] === me;
  let changed = false;
  if (['join', 'sync', 'appearance'].includes(action.type) && action.appearance) {
    const appearance = normalizeWildling(action.appearance);
    if (JSON.stringify(appearance) !== JSON.stringify(me.appearance)) {
      me.appearance = appearance;
      changed = true;
    }
  }
  if (host && now - room.hostSeen >= 30000) {
    room.hostSeen = now;
    changed = true;
  }
  if (room.match?.advanceAt && now >= room.match.advanceAt) {
    nextRound(room, now);
    changed = true;
  }
  switch (action.type) {
    case 'join':
    case 'sync':
    case 'appearance': return changed;
    case 'discord-voice-editor': {
      if (!host) throw Object.assign(new Error('Only the host can assign a Discord link editor.'), { status: 403 });
      const { playerId } = action;
      requireMove(playerId === null || room.players.some(p => p !== me && p.id === playerId), 'Choose a seated player.');
      room.discordVoiceEditor = playerId;
      break;
    }
    case 'discord-voice': {
      if (!host && room.discordVoiceEditor !== me.id) {
        throw Object.assign(new Error('You do not have permission to change the Discord link.'), { status: 403 });
      }
      const url = parseDiscordVoiceUrl(action.url);
      requireMove(action.url === null || url, 'Enter a Discord voice channel or invite link.');
      room.discordVoiceUrl = url;
      break;
    }
    case 'table-chat': {
      const text = typeof action.text === 'string' ? action.text.trim().replace(/\s+/g, ' ') : '';
      requireMove(text && text.length <= 240, 'Enter a message up to 240 characters.');
      requireMove(now - (me.lastMessageAt ?? -Infinity) >= 750, 'Wait a moment before sending again.');
      me.lastMessageAt = now;
      room.chat = [...(room.chat ?? []).slice(-39), {
        id: crypto.randomUUID(), name: me.name, seat: me.id, text, at: now,
      }];
      break;
    }
    case 'emote': {
      requireMove(typeof action.emote === 'string' && Object.hasOwn(emotes, action.emote), 'Choose an emote.');
      requireMove(now - (me.lastEmoteAt ?? -Infinity) >= 1200, 'Give your Wildling a moment.');
      me.lastEmoteAt = now;
      addGesture(room, me.id, action.emote, now);
      break;
    }
    case 'leave': removePlayer(room, me.id, now); break;
    case 'claim':
      requireMove(!host && now - room.hostSeen > 120000, 'The host is still active.');
      room.players = [me, ...room.players.filter(p => p !== me)];
      room.hostSeen = now;
      room.discordVoiceEditor = null;
      break;
    case 'remove':
    case 'switch':
    case 'start':
      requireMove(host, 'Only the host can do that.');
      requireMove(action.selection === room.selection, 'The game has changed.');
      if (action.type === 'remove') {
        requireMove(action.id !== me.id, 'Use Leave to give up your seat.');
        removePlayer(room, action.id, now);
      } else if (action.type === 'switch') selectGame(room, action.game, action.powerups, action.conquestMode);
      else {
        requireMove(!room.match || room.match.phase === 'finished', 'A game is already running.');
        requireMove(!room.match || !games.find(game => game.id === room.game).rematchInGame,
          'Use the next match control at the table.');
        start(room, 1, null, now, action.settings);
        room.selection = crypto.randomUUID();
      }
      break;
    default: {
      move(room, me.id, action, now);
      const gesture = publicGesture(room.game, action.type);
      if (gesture) addGesture(room, me.id, gesture, now);
      break;
    }
  }
  return true;
}

function addGesture(room, seat, name, at) {
  room.gestures = [...(room.gestures ?? []).slice(-15), { id: crypto.randomUUID(), seat, name, at }];
}

export function viewRoom(room, identity, now) {
  const me = room.players.find(p => p.identity === identity);
  if (!me) return null;
  return {
    me: me.id, host: room.players[0].id, game: room.game, selection: room.selection,
    canClaim: now - room.hostSeen > 120000, powerups: !!room.powerups,
    conquestMode: room.conquestMode ?? 'classic',
    discordVoiceUrl: room.discordVoiceUrl ?? null,
    discordVoiceEditor: room.discordVoiceEditor ?? null,
    chat: room.chat ?? [],
    gestures: (room.gestures ?? []).filter(event => now - event.at < 8000),
    players: room.players.map(({ id, name, appearance }) => ({
      id, name, appearance: appearance ?? seatWildling(id),
      score: room.match?.scores[id] ?? 0, waiting: !!room.match && !room.match.hands[id],
      out: (room.game === 'holdem' && room.match?.scores[id] === 0 && !room.match.hands[id])
        || (room.game === 'blackjack' && room.match?.scores[id] < 10 && !room.match.hands[id]),
    })),
    match: viewMatch(room, me.id),
  };
}
