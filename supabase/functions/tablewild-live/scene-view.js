export function parseSceneView(value) {
  if (value == null) return null;
  const { x, y, zoom } = value;
  if (!Number.isFinite(x) || x < 0 || x > 1 || !Number.isFinite(y) || y < 0 || y > 1
    || !Number.isFinite(zoom) || zoom <= 0 || zoom > 10000) {
    throw new Error('The scene view is invalid.');
  }
  return { x, y, zoom };
}
