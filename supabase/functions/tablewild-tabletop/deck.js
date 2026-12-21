// A deck stores only stable card IDs. Hands and in-play cards live outside the piles.
export function shuffled(cards) {
  const pile = [...cards];
  const random = crypto.getRandomValues(new Uint32Array(pile.length));
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(random[i] / 2 ** 32 * (i + 1));
    [pile[i], pile[j]] = [pile[j], pile[i]];
  }
  return pile;
}

export function deck(ids) {
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate card ID');
  return { stock: shuffled(ids), discard: [] };
}

export function draw(pile, count = 1) {
  if (!Number.isInteger(count) || count < 0 || count > pile.stock.length + pile.discard.length) {
    throw new RangeError('Invalid draw size');
  }
  const cards = [];
  while (cards.length < count) {
    if (!pile.stock.length) {
      pile.stock = shuffled(pile.discard);
      pile.discard = [];
    }
    cards.push(pile.stock.pop());
  }
  return cards;
}

export function discard(pile, cards) {
  pile.discard.push(...cards);
}
