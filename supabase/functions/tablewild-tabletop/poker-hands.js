// IDs run from 2 through ace within each suit. Compare scores lexicographically.
const rank = card => card % 13 + 2;
const suit = card => Math.floor(card / 13);
const names = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush',
  'Full house', 'Four of a kind', 'Straight flush'];

export function face(card) {
  return { rank: String(rank(card) <= 10 ? rank(card) : 'JQKA'[rank(card) - 11]), suit: '♣♦♥♠'[suit(card)] };
}

export function compare(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

function five(cards) {
  const counts = new Map();
  for (const n of cards.map(rank)) counts.set(n, (counts.get(n) || 0) + 1);
  const values = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || b - a);
  const [a, b] = values;
  const flush = cards.every(c => suit(c) === suit(cards[0]));
  const straight = values.length === 5 && (a - values[4] === 4 ? a : a === 14 && b === 5 ? 5 : 0);
  if (straight && flush) return [8, straight];
  if (counts.get(a) === 4) return [7, a, b];
  if (counts.get(a) === 3 && counts.get(b) === 2) return [6, a, b];
  if (flush) return [5, ...values];
  if (straight) return [4, straight];
  if (counts.get(a) === 3) return [3, ...values];
  if (counts.get(b) === 2) return [2, ...values];
  return [counts.get(a) === 2 ? 1 : 0, ...values];
}

export function bestHand(seven) {
  let score;
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 7; j++) {
      const candidate = five(seven.filter((_, k) => k !== i && k !== j));
      if (!score || compare(candidate, score) > 0) score = candidate;
    }
  }
  return { score, name: names[score[0]] };
}

// Split each contribution layer independently. Clockwise order breaks odd-chip ties.
export function settle(order, paid, ratings) {
  const levels = [...new Set(order.map(id => paid[id]))].sort((a,b) => a - b);
  const awards = [];
  let previous = 0;
  for (const level of levels) {
    if (!level) continue;
    const contributors = order.filter(id => paid[id] >= level);
    const amount = (level - previous) * contributors.length;
    previous = level;
    const eligible = contributors.filter(id => ratings[id]);
    if (contributors.length === 1 || !eligible.length) {
      for (const id of contributors) awards.push({ id, chips: amount / contributors.length, refund: true });
      continue;
    }
    const best = eligible.reduce((a,b) => compare(ratings[a].score, ratings[b].score) >= 0 ? a : b);
    const winners = eligible.filter(id => !compare(ratings[id].score, ratings[best].score));
    winners.forEach((id, index) => awards.push({
      id, chips: Math.floor(amount / winners.length) + Number(index < amount % winners.length),
    }));
  }
  return awards;
}
