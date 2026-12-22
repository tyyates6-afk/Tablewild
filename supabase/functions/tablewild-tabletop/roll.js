// Only public dice belong in this feed. A poll may cover several moves.
export function rollPair(match, player) {
  const dice = Array.from(crypto.getRandomValues(new Uint32Array(2)), n => 1 + Math.floor(n / 2**32 * 6));
  const rolls = match.rolls ??= [];
  rolls.push({ id: (rolls.at(-1)?.id ?? 0) + 1, dice, player });
  if (rolls.length > 10) rolls.shift();
  return dice;
}
