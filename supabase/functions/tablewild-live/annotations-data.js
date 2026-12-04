const MAX = 65536;
const ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const annotationLimits = Object.freeze({ count: 256, coordinate: MAX, text: 240 });
export const defaultAnnotations = Object.freeze([]);
const inRange = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;

export function parseAnnotations(input = defaultAnnotations) {
  if (!Array.isArray(input) || input.length > annotationLimits.count) throw new Error(`A scene can have up to ${annotationLimits.count} annotations.`);
  const ids = new Set();
  return input.map((item) => {
    if (!item || typeof item.id !== 'string' || !ID.test(item.id) || ids.has(item.id)) throw new Error('An annotation has an invalid ID.');
    ids.add(item.id);
    const { id, type, x, y } = item;
    if (!['line', 'rect', 'text', 'pin'].includes(type) || !inRange(x, 0, MAX) || !inRange(y, 0, MAX)) throw new Error('An annotation has invalid coordinates or type.');
    const color = typeof item.color === 'string' && /^#[\da-f]{6}$/i.test(item.color) ? item.color : '#ffcf5a';
    const base = { id, type, x, y, color, visibility: item.visibility === 'gm' ? 'gm' : 'all' };
    if (type === 'line' || type === 'rect') {
      if (!inRange(item.x2, 0, MAX) || !inRange(item.y2, 0, MAX)) throw new Error('A drawing has invalid endpoints.');
      return { ...base, x2: item.x2, y2: item.y2 };
    }
    if (type === 'text') {
      if (typeof item.text !== 'string' || !item.text.trim() || item.text.length > annotationLimits.text) throw new Error('A text label must contain 1 to 240 characters.');
      return { ...base, text: item.text.trim() };
    }
    if (typeof item.handoutId !== 'string' || !ID.test(item.handoutId)) throw new Error('A handout pin must link to a valid handout.');
    return { ...base, handoutId: item.handoutId };
  });
}

export function annotationsForPlayer(input, visibleHandoutIds = []) {
  const shared = new Set(visibleHandoutIds);
  return parseAnnotations(input).filter((a) => a.visibility !== 'gm' && (a.type !== 'pin' || shared.has(a.handoutId)));
}
