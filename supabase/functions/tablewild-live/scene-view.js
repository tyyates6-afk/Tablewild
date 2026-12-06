export function parseSceneView(value) {
  if (value == null) return null;
  const { x, y, zoom } = value;
  if (!Number.isFinite(x) || x < 0 || x > 1 || !Number.isFinite(y) || y < 0 || y > 1
    || !Number.isFinite(zoom) || zoom <= 0 || zoom > 10000) {
    throw new Error('The scene view is invalid.');
  }
  return { x, y, zoom };
}

export const defaultSceneScale = Object.freeze({ distance: 5, unit: 'ft' });

export function parseSceneScale(value) {
  if (value == null) return defaultSceneScale;
  const { distance, unit } = value;
  if (!Number.isFinite(distance) || distance < 0.01 || distance > 10000
    || typeof unit !== 'string' || !/^[\p{L}][\p{L}\p{N} -]{0,11}$/u.test(unit.trim())) {
    throw new Error('Enter a distance from 0.01 to 10,000 and a unit name of up to 12 characters.');
  }
  return { distance, unit: unit.trim() };
}
