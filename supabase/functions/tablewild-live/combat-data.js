const auraColorPattern = /^#[\da-f]{6}$/i;
const maximumTemporaryHp = 99999;

export function parseTokenCombat(token) {
  const { rotation, flipX, flipY, movementLocked, aura, tempHp } = token;
  if ((rotation != null && (!Number.isInteger(rotation) || rotation < 0 || rotation >= 360))
    || [flipX, flipY, movementLocked].some((flag) => flag != null && typeof flag !== 'boolean')) {
    throw new Error('The token has invalid transform or movement settings.');
  }
  if (aura != null && (typeof aura !== 'object' || !Number.isFinite(aura.radius) || aura.radius < 0.25 || aura.radius > 100
    || typeof aura.color !== 'string' || !auraColorPattern.test(aura.color) || !['gm', 'players'].includes(aura.visibility))) {
    throw new Error('Choose an aura radius from ¼ to 100 grid cells, a color, and its visibility.');
  }
  if (tempHp != null && (!Number.isInteger(tempHp) || tempHp < 0 || tempHp > maximumTemporaryHp)) {
    throw new Error('Temporary HP must be a whole number from 0 to 99,999.');
  }
  return {
    rotation: rotation ?? 0,
    flipX: flipX === true,
    flipY: flipY === true,
    movementLocked: movementLocked === true,
    aura: aura == null ? null : { radius: aura.radius, color: aura.color.toLowerCase(), visibility: aura.visibility },
    ...(tempHp != null && { tempHp }),
  };
}

export function tokenHealth(token, character) {
  const fields = character?.fields;
  const maxHp = token?.maxHp ?? (Number(fields?.maxHp) || null);
  const current = token?.maxHp != null ? token.hp : fields?.hp;
  return {
    hp: maxHp ? Math.min(maxHp, Math.max(0, Number(current ?? maxHp))) : null,
    maxHp,
    tempHp: fields ? Number(fields.tempHp ?? 0) : token?.tempHp ?? 0,
  };
}

export function adjustTokenHealth(table, tokenId, amount, operation) {
  if (!Number.isSafeInteger(amount) || amount < 0 || !['damage', 'heal', 'temp'].includes(operation)) {
    throw new Error('Choose damage, healing, or temporary HP and enter a whole number.');
  }
  if (operation === 'temp' && amount > maximumTemporaryHp) {
    throw new Error('Temporary HP must be a whole number from 0 to 99,999.');
  }
  const token = table.tokens?.find(({ id }) => id === tokenId);
  if (!token) throw new Error('Select a token on this scene.');
  const character = table.characters?.find(({ id }) => id === token.characterId);
  const { hp, maxHp, tempHp } = tokenHealth(token, character);
  if (operation !== 'temp' && !maxHp) throw new Error('Set a maximum HP on the target token or its sheet first.');

  const absorbed = operation === 'damage' ? Math.min(tempHp, amount) : 0;
  const remainingTemp = operation === 'temp' ? amount : tempHp - absorbed;
  const healthPatch = operation === 'temp' ? {} : {
    hp: Math.max(0, Math.min(maxHp, hp + (operation === 'heal' ? amount : absorbed - amount))),
    maxHp,
  };
  const sheetPatch = character && {
    ...(healthPatch.hp !== undefined && { hp: String(healthPatch.hp) }),
    ...(remainingTemp !== tempHp && { tempHp: String(remainingTemp) }),
  };
  if (!character && remainingTemp !== tempHp) healthPatch.tempHp = remainingTemp;
  return {
    tokens: table.tokens.map((item) => item === token ? { ...item, ...healthPatch } : item),
    ...(sheetPatch && Object.keys(sheetPatch).length && {
      characters: table.characters.map((item) => item === character ? { ...item, fields: { ...item.fields, ...sheetPatch } } : item),
    }),
  };
}

export function movementRestriction(token, isGM, paused) {
  if (token?.movementLocked) return 'This token’s position is locked.';
  if (!isGM && paused) return 'The GM has paused player movement.';
  return null;
}
