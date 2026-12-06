const auraColorPattern = /^#[\da-f]{6}$/i;

export function parseTokenCombat(token) {
  const { rotation, flipX, flipY, movementLocked, aura } = token;
  if ((rotation != null && (!Number.isInteger(rotation) || rotation < 0 || rotation >= 360))
    || [flipX, flipY, movementLocked].some((flag) => flag != null && typeof flag !== 'boolean')) {
    throw new Error('The token has invalid transform or movement settings.');
  }
  if (aura != null && (typeof aura !== 'object' || !Number.isFinite(aura.radius) || aura.radius < 0.25 || aura.radius > 100
    || typeof aura.color !== 'string' || !auraColorPattern.test(aura.color) || !['gm', 'players'].includes(aura.visibility))) {
    throw new Error('Choose an aura radius from ¼ to 100 grid cells, a color, and its visibility.');
  }
  return {
    rotation: rotation ?? 0,
    flipX: flipX === true,
    flipY: flipY === true,
    movementLocked: movementLocked === true,
    aura: aura == null ? null : { radius: aura.radius, color: aura.color.toLowerCase(), visibility: aura.visibility },
  };
}

export function movementRestriction(token, isGM, paused) {
  if (token?.movementLocked) return 'This token’s position is locked.';
  if (!isGM && paused) return 'The GM has paused player movement.';
  return null;
}
