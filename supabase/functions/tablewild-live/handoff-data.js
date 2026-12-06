import { parseSceneView } from './scene-view.js';

export const handoffLifetime = 5 * 60 * 1000;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

// Only presentation state travels with a seat. Never accept credentials or a role.
export function parseHandoffContext(value) {
  const source = value ?? {};
  const result = { view: parseSceneView(source.view), lowData: source.lowData === true };
  for (const key of ['sceneId', 'mapVersion', 'characterId']) {
    if (source[key] != null && !uuid.test(source[key])) throw new Error('The handoff view is invalid.');
    result[key] = source[key] ?? null;
  }
  if (source.selectedTokenId != null && (typeof source.selectedTokenId !== 'string' || !source.selectedTokenId
    || source.selectedTokenId.length > 120 || /[\u0000-\u001f\u007f]/u.test(source.selectedTokenId))) throw new Error('The handoff token selection is invalid.');
  result.selectedTokenId = source.selectedTokenId ?? null;
  if (source.hotbarPins != null && (!Array.isArray(source.hotbarPins) || source.hotbarPins.length > 12)) throw new Error('The handoff hotbar is invalid.');
  result.hotbarPins = (source.hotbarPins ?? []).map((pin) => {
    if (!uuid.test(pin?.characterId ?? '') || typeof pin?.actionId !== 'string' || !/^[\w:-]{1,100}$/.test(pin.actionId)) throw new Error('The handoff hotbar is invalid.');
    return { characterId: pin.characterId, actionId: pin.actionId };
  });
  return result;
}

export function handoffPlayer(invites, hash, now = Date.now()) {
  return invites.find((player) => player.handoff?.hash === hash && player.handoff.expiresAt > now) ?? null;
}

export function consumedHandoff(invites, playerId, deviceHash) {
  return invites.map((player) => {
    if (player.id !== playerId) return player;
    const { handoff, ...rest } = player;
    return { ...rest, deviceHashes: [...(player.deviceHashes ?? []), deviceHash].slice(-8) };
  });
}
