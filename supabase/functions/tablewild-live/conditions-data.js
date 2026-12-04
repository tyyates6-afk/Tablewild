const MAX_CONDITIONS = 16;
const MAX_NAME_LENGTH = 40;
const MAX_ROUNDS = 999;
const MAX_STACKS = 99;

export function parseConditions(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_CONDITIONS) throw new Error('A token can have up to 16 conditions.');
  const ids = new Set();
  const names = new Set();
  return value.map((condition) => {
    if (!condition || typeof condition.name !== 'string' || !condition.name.trim()
      || condition.name.length > MAX_NAME_LENGTH || (condition.id !== undefined
        && (typeof condition.id !== 'string' || !condition.id || condition.id.length > 120 || ids.has(condition.id)))
      || (condition.stacks !== undefined && (!Number.isSafeInteger(condition.stacks) || condition.stacks < 1 || condition.stacks > MAX_STACKS))
      || (condition.roundsRemaining !== undefined
        && (!Number.isSafeInteger(condition.roundsRemaining) || condition.roundsRemaining < 1 || condition.roundsRemaining > MAX_ROUNDS))) {
      throw new Error('One of the token conditions is invalid.');
    }
    const id = condition.id ?? crypto.randomUUID();
    const key = condition.name.trim().toLocaleLowerCase();
    if (names.has(key)) throw new Error('Token condition names must be unique.');
    ids.add(id);
    names.add(key);
    return {
      id, name: condition.name.trim(),
      ...(condition.stacks > 1 && { stacks: condition.stacks }),
      ...(condition.roundsRemaining ? { roundsRemaining: condition.roundsRemaining } : {}),
    };
  });
}
