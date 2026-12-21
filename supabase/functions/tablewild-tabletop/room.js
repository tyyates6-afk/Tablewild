import { games, capacity } from './catalog.js';
import { start, nextRound, move, viewMatch, handleDeparture } from './games.js';
import { requireMove } from './validation.js';

function selectGame(room, game) {
  requireMove(games.some(g => g.id === game), 'Select a game.');
  room.game = game;
  room.match = null;
  room.selection = crypto.randomUUID();
}

function join(room, identity, name) {
  name = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  requireMove(name && name.length <= 24, 'Enter a name up to 24 characters.');
  requireMove(!room.players.some(p => p.name.toLowerCase() === name.toLowerCase()), 'That name is taken.');
  requireMove(room.players.length < capacity, 'This table is full.');
  room.players.push({ id: crypto.randomUUID(), identity, name });
}

export function createRoom(identity, { game, name }, now) {
  const room = { players: [], hostSeen: now };
  selectGame(room, game);
  join(room, identity, name);
  return room;
}

function removePlayer(room, id, now) {
  const index = room.players.findIndex(p => p.id === id);
  requireMove(index >= 0, 'That player has left.');
  room.players.splice(index, 1);
  if (!index) room.hostSeen = now;
  const match = room.match;
  if (!match?.hands[id]) return;
  const { min } = games.find(g => g.id === room.game);
  if (room.players.length < min || match.phase === 'finished'
    || (room.game === 'market' && match.order.length <= min)) {
    selectGame(room, room.game);
    return;
  }
  handleDeparture(room, id, now);
}

export function updateRoom(room, identity, action, now) {
  const me = room.players.find(p => p.identity === identity);
  if (action.type === 'join' && !me) {
    join(room, identity, action.name);
    return true;
  }
  if (!me) throw Object.assign(new Error('Your seat is no longer active.'), { status: 403 });
  const host = room.players[0] === me;
  let changed = false;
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
    case 'sync': return changed;
    case 'leave': removePlayer(room, me.id, now); break;
    case 'claim':
      requireMove(!host && now - room.hostSeen > 120000, 'The host is still active.');
      room.players = [me, ...room.players.filter(p => p !== me)];
      room.hostSeen = now;
      break;
    case 'remove':
    case 'switch':
    case 'start':
      requireMove(host, 'Only the host can do that.');
      requireMove(action.selection === room.selection, 'The game has changed.');
      if (action.type === 'remove') {
        requireMove(action.id !== me.id, 'Use Leave to give up your seat.');
        removePlayer(room, action.id, now);
      } else if (action.type === 'switch') selectGame(room, action.game);
      else {
        requireMove(!room.match || room.match.phase === 'finished', 'A game is already running.');
        start(room);
        room.selection = crypto.randomUUID();
      }
      break;
    default: move(room, me.id, action, now);
  }
  return true;
}

export function viewRoom(room, identity, now) {
  const me = room.players.find(p => p.identity === identity);
  if (!me) return null;
  return {
    me: me.id, host: room.players[0].id, game: room.game, selection: room.selection,
    canClaim: now - room.hostSeen > 120000,
    players: room.players.map(({ id, name }) => ({
      id, name, score: room.match?.scores[id] ?? 0, waiting: !!room.match && !room.match.hands[id],
      out: (room.game === 'holdem' && room.match?.scores[id] === 0 && !room.match.hands[id])
        || (room.game === 'blackjack' && room.match?.scores[id] < 10 && !room.match.hands[id]),
    })),
    match: viewMatch(room, me.id),
  };
}
