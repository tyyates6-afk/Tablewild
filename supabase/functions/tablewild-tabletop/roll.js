export function rollD6(count) {
  return Array.from(crypto.getRandomValues(new Uint32Array(count)), n => 1 + Math.floor(n / 2**32 * 6));
}

// Only public dice belong in this feed. A poll may cover several moves.
export function appendRoll(match, event) {
  const rolls = match.rolls ??= [];
  const entry = { id: (rolls.at(-1)?.id ?? 0) + 1, ...event };
  rolls.push(entry);
  if (rolls.length > 10) rolls.shift();
  return entry;
}

export function rollPair(match, player) {
  const dice = rollD6(2);
  appendRoll(match, { dice, player });
  return dice;
}
