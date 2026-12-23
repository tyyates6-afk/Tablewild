import { games } from './catalog.js';
import { blanks } from './blanks.js';
import { holdem } from './holdem.js';
import { blackjack } from './blackjack.js';
import { lier } from './lier.js';
import { market } from './market.js';
import { mafia } from './mafia.js';
import { fleet } from './fleet.js';
import { spoons, eights } from './classic-cards.js';
import { sketch } from './sketch.js';
import { conquest } from './conquest.js';
import { chess } from './chess.js';
import { war } from './war.js';
import { chickenFoot } from './chicken-foot.js';
import { purrgatory } from './purrgatory.js';
import { carpetball } from './carpetball.js';
import { hexSettlement } from './hex-settlement.js';
import { pool } from './pool.js';
import { airHockey } from './air-hockey.js';
import { handAndFoot } from './hand-and-foot.js';
import { requireMove } from './validation.js';
import { wildlingColor } from './wildling-data.js';

const engines = { blanks, holdem, blackjack, lier, market, mafia, fleet, spoons, eights, sketch, conquest, chess,
  war, 'chicken-foot': chickenFoot, purrgatory, carpetball, pool, 'air-hockey': airHockey, 'hex-settlement': hexSettlement,
  'hand-and-foot': {
    ...handAndFoot,
    start(room, _round, _interrupted, _now, settings) {
      const teams = [[], []];
      room.players.forEach(({ id }, index) => teams[index % 2].push(id));
      handAndFoot.start(room, teams, settings);
    },
  },
};

function roomContext(players) {
  return { host: players[0]?.id, players: players.map(player => player.id) };
}

export function handleRoomDeparture(room, id, now) {
  const engine = engines[room.game];
  if (!engine.roomLeave) return false;
  engine.roomLeave(room.match, id, now, roomContext(room.players));
  return true;
}

export function handleDeparture(room, id, now) {
  const engine = engines[room.game];
  if (engine.leave) engine.leave(room.match, id, now);
  else start(room, room.match.round + 1, room.match, now);
}

export function start(room, round = 1, interrupted = null, now = Date.now(), settings) {
  const spec = games.find(g => g.id === room.game);
  requireMove(room.players.length >= spec.min, 'Invite more players before starting.');
  engines[room.game].start(room, round, interrupted, now, settings);
}

export function nextRound({ match, players, game }, now) {
  engines[game].next(match, players, now);
}

export function move({ match, game, players }, id, action, now) {
  requireMove(match && action.turn === match.turn, 'That round has ended.');
  const engine = engines[game];
  if (!engine.simultaneous) {
    requireMove(match.phase === 'play' && match.actor === id, 'Wait for your turn.');
  }
  const previousRoll = match.rolls?.at(-1);
  engine.move(match, id, action, now, roomContext(players));
  const roll = match.rolls?.at(-1);
  if (roll && roll !== previousRoll) {
    for (const side of roll.attack ? [roll.attack, roll.defense] : [roll]) {
      const seat = players.find(player => player.id === side.player);
      side.color = seat ? wildlingColor(seat) : '#9da5b1';
      side.name = seat?.name ?? 'Neutral garrison';
    }
  }
  // Concurrent submissions share one round token. Sequential moves consume their token.
  if (!engine.simultaneous) match.turn = crypto.randomUUID();
}

// Only player-specific projections can leave the server.
export function viewMatch({ match, game }, id) {
  return match ? engines[game].view(match, id) : null;
}
