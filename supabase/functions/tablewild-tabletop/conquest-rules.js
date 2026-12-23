import { connected, territories } from './world-map.js';

export const NEUTRAL = 'neutral';
export const continentBonuses = [5, 2, 5, 3, 7, 2];
export const QUICK_TARGET = Math.ceil(territories.length * .75);
export const QUICK_ROUNDS = 10;


export function reinforcement(lands, id) {
  const owned = lands.filter(land => land.owner === id).length;
  const base = Math.max(3, Math.floor(owned / 3));
  const continents = continentBonuses.flatMap((bonus, index) =>
    territories.every((territory, i) => territory.continent !== index || lands[i]?.owner === id)
      ? [{ index, bonus }] : []);
  return { base, continents, total: base + continents.reduce((sum, { bonus }) => sum + bonus, 0) };
}

export function ownedRoute(lands, id, from, to) {
  if (from === to || lands[from]?.owner !== id || lands[to]?.owner !== id) return false;
  const seen = new Set([from]);
  for (const index of seen) {
    for (let i = 0; i < lands.length; i++) {
      if (lands[i].owner !== id || seen.has(i) || !connected(lands.length, index, i)) continue;
      if (i === to) return true;
      seen.add(i);
    }
  }
  return false;
}
