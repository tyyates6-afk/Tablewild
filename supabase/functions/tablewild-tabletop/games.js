import { deck, discard, draw, shuffled } from './deck.js';
import { answers, prompts } from './cards.js';
import { games, goal } from './catalog.js';

const rules = {
  blanks: {
    setup: () => ({ cards: deck([...answers.keys()]), prompts: deck([...prompts.keys()]) }),
    face: id => answers[id],
    begin(match, players) {
      const previous = players.findIndex(p => p.id === match.judge);
      match.judge = players[(previous + 1) % players.length].id;
      if (match.promptId != null) discard(match.prompts, [match.promptId]);
      [match.promptId] = draw(match.prompts);
      match.prompt = prompts[match.promptId];
      match.pick = match.prompt.split('____').length - 1;
    },
    reveal(match) {
      match.plays = shuffled(match.plays);
      match.phase = 'judge';
    },
  },
};

export function requireMove(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}

export function start(room, round = 1) {
  const spec = games.find(g => g.id === room.game);
  requireMove(room.players.length >= spec.min, 'Invite more players before starting.');
  room.match = { ...rules[room.game].setup(), round: round - 1, hands: {}, scores: {}, plays: [] };
  nextRound(room);
}

export function nextRound({ match, players, game }) {
  const size = games.find(g => g.id === game).hand;
  discard(match.cards, match.plays.flatMap(p => p.cards));
  Object.assign(match, { round: match.round + 1, turn: crypto.randomUUID(), phase: 'play',
    plays: [], winner: null, advanceAt: null });
  for (const { id } of players) {
    const hand = match.hands[id] ??= [];
    hand.push(...draw(match.cards, size - hand.length));
    match.scores[id] ??= 0;
  }
  rules[game].begin(match, players);
}

function award(match, play, now) {
  match.winner = play.player;
  match.phase = ++match.scores[play.player] >= goal ? 'finished' : 'result';
  if (match.phase === 'result') match.advanceAt = now + 6500;
}

export function move({ match, game }, id, action, now) {
  requireMove(match && action.turn === match.turn, 'That round has ended.');
  if (action.type === 'pick') {
    requireMove(match.phase === 'judge' && match.judge === id, 'Only the judge can pick an answer.');
    const chosen = match.plays.find(p => p.key === action.key);
    requireMove(chosen, 'Choose an answer from the table.');
    award(match, chosen, now);
    return;
  }
  const hand = match.hands[id];
  const { cards } = action;
  requireMove(action.type === 'play' && match.phase === 'play' && id !== match.judge
    && Array.isArray(cards) && cards.length === match.pick && new Set(cards).size === cards.length
    && cards.every(card => hand?.includes(card)) && !match.plays.some(p => p.player === id),
    'Choose the requested cards from your hand.');
  for (const card of cards) hand.splice(hand.indexOf(card), 1);
  match.plays.push({ player: id, cards, key: crypto.randomUUID() });
  if (match.plays.length === Object.keys(match.hands).length - Number(!!match.judge)) rules[game].reveal(match, now);
}

// Never serialize the internal match. Answer keys are unrelated to player and card IDs.
export function viewMatch({ match, game }, id) {
  if (!match) return null;
  const { turn, round, phase, judge, prompt, winner, plays, advanceAt } = match;
  const face = rules[game].face;
  const mine = plays.find(p => p.player === id);
  return {
    turn, round, phase, judge, prompt, winner, advanceAt,
    submitted: plays.length, needed: Object.keys(match.hands).length - Number(!!judge),
    hand: match.hands[id]?.map(card => ({ card, text: face(card) })) ?? [],
    pick: match.pick, played: mine?.cards.map(face) ?? null,
    table: phase === 'play' ? [] : plays.map(p => ({
      key: p.key, answers: p.cards.map(face), won: p.player === winner,
    })),
  };
}
