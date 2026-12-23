export const warBook = {
  title: 'War',
  setup: 'Two players each receive 26 cards from a shuffled 52-card deck. Everyone can see the pile sizes. The cards and their order stay hidden until revealed. Other players watch.',
  turn: 'Both players reveal their top card together. Ace is high and suits are equal. The higher card wins the pot and adds it to the bottom of their pile in random order. On a tie, each player stakes one card face down and reveals the next. Keep going on another tie. With only one card left, reveal it directly.',
  controls: 'Both players tap Ready to start. Tap Reveal card to lock in your play. Both cards turn over once both players have locked in.',
  example: 'Both players reveal an eight. They each add one hidden card and then reveal again. A queen beats a ten and takes all six cards.',
  win: 'Collect all 52 cards. If a tie leaves only one player with cards to reveal, that player wins the pot and the match. If both run out on the same tie, the match is a draw and the pot goes back to its contributors.',
  reference: 'https://lb.bicyclecards.com/how-to-play/war',
  referenceLabel: 'Bicycle’s War rules',
  diagram: [['8 · 8', 'Tie'], ['◆ · ◆', 'Stake a card'], ['Q > 10', 'Queen takes all']],
};

const animatedResult = new WeakMap();
const suits = { '♣': 'clubs', '♦': 'diamonds', '♥': 'hearts', '♠': 'spades' };
const ranks = { J: 'Jack', Q: 'Queen', K: 'King', A: 'Ace' };
const cardCount = count => `${count} ${count === 1 ? 'card' : 'cards'}`;

function cardSlot(ui, card, animate, winner) {
  const { node, pokerCards } = ui;
  const slot = node('div', '', 'war-card-slot');
  if (!card) {
    slot.setAttribute('aria-hidden', 'true');
    return slot;
  }
  const flip = node('div', '', 'war-flip');
  if (animate) flip.classList.add('war-flip-in');
  const front = pokerCards(node, [card], 1);
  front.classList.add('war-front');
  const back = node('div', '', 'war-back');
  back.setAttribute('aria-hidden', 'true');
  flip.append(front, back);
  slot.classList.add('war-card-revealed');
  if (winner) slot.classList.add('war-winning-card');
  slot.setAttribute('role', 'img');
  slot.setAttribute('aria-label', `${ranks[card.rank] ?? card.rank} of ${suits[card.suit]}`);
  slot.append(flip);
  return slot;
}

function side(room, ui, id, index, animate) {
  const { match: m, me } = room;
  const { node, player } = ui;
  const area = node('section', '', 'war-seat');
  const name = node('h3', id === me ? `${player(id).name} (you)` : player(id).name);
  const count = m.counts[id];
  const stack = node('span', '', count ? 'war-stack war-back' : 'war-stack war-stack-empty');
  if (count > 1) stack.classList.add('war-stack-layered');
  stack.setAttribute('aria-hidden', 'true');
  const pile = node('div', '', 'war-pile');
  pile.append(stack, node('span', cardCount(count), 'war-count'));
  area.append(name, pile, cardSlot(ui, m.result?.cards[index], animate, m.result?.winner === id && m.result.outcome === 'win'));
  if (m.phase === 'play') {
    const state = m.stage === 'ready' ? m.ready.includes(id) ? 'Ready' : 'Getting ready'
      : m.committed.includes(id) ? 'Card locked in' : 'Waiting to reveal';
    area.append(node('small', state, 'war-seat-state'));
  }
  return area;
}

function potArea(m, { node, player }) {
  const pot = node('section', '', 'war-pot');
  const result = m.result;
  pot.append(node('h2', m.stage === 'war' && m.phase === 'play' ? 'War' : 'Pot'));
  const stack = node('span', '', m.pot ? 'war-pot-stack war-back war-stack-layered' : 'war-pot-stack war-stack-empty');
  stack.setAttribute('aria-hidden', 'true');
  pot.append(stack, node('strong', cardCount(m.pot), 'war-count'));
  if (result?.outcome === 'tie') pot.append(node('small', 'The ranks match. The pot carries over.'));
  else if (result?.outcome === 'draw') pot.append(node('small', 'Both players ran out on the tie.'));
  else if (result?.winner) {
    const reason = result.outcome === 'exhaustion' ? ' on the tie' : '';
    pot.append(node('small', `${player(result.winner).name} took ${cardCount(result.count)}${reason}.`));
  }
  return pot;
}

export function war(room, ui) {
  const { match: m, me, selection } = room;
  const { $, node, player, button, request } = ui;
  const center = $('center');
  const animationKey = m.result && `${selection}/${m.result.id}`;
  const animate = !!animationKey && animatedResult.get(center) !== animationKey;
  animatedResult.set(center, animationKey);
  const table = node('div', '', 'war-table');
  const [first, second] = m.order;
  table.append(side(room, ui, first, 0, animate), potArea(m, ui), side(room, ui, second, 1, animate));
  center.append(table);

  const status = $('status');
  if (m.phase === 'finished') {
    status.textContent = m.winners.length ? `${player(m.winners[0]).name} wins all 52 cards!` : 'War ends in a draw.';
    return;
  }
  const [action] = m.legalActions;
  if (m.stage === 'ready') {
    status.textContent = action ? 'Ready to start?' : 'Waiting for both players to be ready.';
  } else if (!action) {
    status.textContent = m.committed.includes(me) ? 'Card locked in. Waiting for your opponent.' : 'Waiting for both players to reveal.';
  } else if (m.stage === 'war') {
    status.textContent = m.counts[me] > 1 ? 'War! Stake one card face down and reveal the next.' : 'War! Reveal your last card.';
  } else {
    status.textContent = 'Reveal the top card from your pile.';
  }
  if (action) {
    const label = action === 'ready' ? 'Ready' : 'Reveal card';
    const control = button(node, label, () => request({ type: action, turn: m.turn }), true);
    control.classList.add('war-action');
    $('answers').append(control);
  }
}
