import { games } from './catalog.js';
import { blanks } from './blanks.js';
import { holdem } from './holdem.js';
import { relay } from './relay.js';
import { requireMove } from './validation.js';

const engines = { blanks, holdem, relay };

export function start(room, round = 1, interrupted = null) {
  const spec = games.find(g => g.id === room.game);
  requireMove(room.players.length >= spec.min, 'Invite more players before starting.');
  engines[room.game].start(room, round, interrupted);
}

export function nextRound({ match, players, game }, now) {
  engines[game].next(match, players, now);
}

export function move({ match, game }, id, action, now) {
  requireMove(match && action.turn === match.turn, 'That round has ended.');
  const engine = engines[game];
  if (!engine.simultaneous) {
    requireMove(match.phase === 'play' && match.actor === id, 'Wait for your turn.');
  }
  engine.move(match, id, action, now);
  // Concurrent submissions share one round token. Sequential moves consume their token.
  if (!engine.simultaneous) match.turn = crypto.randomUUID();
}

// Only player-specific projections can leave the server.
export function viewMatch({ match, game }, id) {
  return match ? engines[game].view(match, id) : null;
}
