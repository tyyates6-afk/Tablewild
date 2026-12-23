import { Chess } from './chess-lib.js';
import { agreeDraw, seated, publicTurn, finish } from './seats.js';
import { requireMove } from './validation.js';

const position = fen => fen.split(' ').slice(0,4).join(' ');

function start(room) {
  const m = seated(room);
  m.order = m.order.slice(0,2);
  for (const p of room.players.slice(2)) delete m.hands[p.id];
  m.actor = m.order[0];
  m.fen = new Chess().fen();
  m.seen = { [position(m.fen)]: 1 };
  m.history = [];
}

function move(m,id,a) {
  requireMove(m.phase === 'play' && m.order.includes(id), 'Only the two players can move.');
  if (['draw-offer', 'draw-accept', 'draw-decline'].includes(a.type)) {
    if (agreeDraw(m, id, a)) {
      m.reason = 'Draw by agreement';
      finish(m, []);
    }
    return;
  }
  if (a.type === 'resign') {
    m.reason = 'Resignation';
    return finish(m, m.order.filter(p => p !== id));
  }
  requireMove(id === m.actor && a.type === 'move','Wait for your turn.');
  const board = new Chess(m.fen);
  const chosen = board.moves({verbose:true}).find(v => v.from === a.from && v.to === a.to
    && (!v.promotion || a.promotion === v.promotion));
  requireMove(chosen, 'Choose a legal move.');
  const result = board.move(chosen);
  if (m.drawOffer && m.drawOffer.by !== id) delete m.drawOffer;
  m.history.push(result.san);
  m.previous = [result.from,result.to];
  m.fen = board.fen();
  m.round = board.moveNumber();
  const key = position(m.fen);
  m.seen[key] = (m.seen[key] || 0) + 1;
  if (board.isCheckmate()) {
    m.reason = 'Checkmate';
    return finish(m,[id]);
  }
  if (board.isDraw() || m.seen[key] >= 3) {
    m.reason = board.isStalemate() ? 'Stalemate' : m.seen[key] >= 3 ? 'Threefold repetition'
      : board.isInsufficientMaterial() ? 'Insufficient material' : 'Fifty-move rule';
    return finish(m,[]);
  }
  m.actor = m.order[board.turn() === 'w' ? 0 : 1];
  m.turn = crypto.randomUUID();
}

function view(m,id) {
  const board = new Chess(m.fen);
  return { ...publicTurn(m), reason: m.reason, winners: m.winners, drawOffer: m.drawOffer, history: m.history.slice(-10),
    previous: m.previous, check: board.inCheck(),
    pieces: board.board().flat().filter(Boolean).map(p => [p.square,p.color+p.type]),
    moves: m.actor === id ? board.moves({verbose:true}).map(v => [v.from,v.to,v.promotion]) : [],
  };
}
export const chess = { start, move, view, simultaneous: true };
