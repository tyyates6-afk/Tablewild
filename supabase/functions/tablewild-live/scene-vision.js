const EPSILON = 0.000001;
const MAX_COORDINATE = 65536;
const idPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const visionLimits = { walls: 256, lights: 64, areas: 128 };
export const defaultVision = Object.freeze({ fog: false, ambient: true, sight: 60, walls: [], lights: [], areas: [] });

const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const coordinate = (value) => inRange(value, 0, MAX_COORDINATE);
const point = (value) => value && coordinate(value.x) && coordinate(value.y);

function parseList(input, key, parse) {
  if (!Array.isArray(input) || input.length > visionLimits[key]) throw new Error(`A scene can have up to ${visionLimits[key]} ${key}.`);
  const ids = new Set();
  return input.map((item) => {
    if (typeof item?.id !== 'string' || !idPattern.test(item.id) || ids.has(item.id)) throw new Error('A vision object has an invalid ID.');
    ids.add(item.id);
    return { id: item.id, ...parse(item) };
  });
}

export function parseVision(input = defaultVision) {
  if (!input || typeof input.fog !== 'boolean' || typeof input.ambient !== 'boolean' || !inRange(input.sight, 5, 1000)) {
    throw new Error('The scene has invalid vision settings.');
  }
  return {
    fog: input.fog, ambient: input.ambient, sight: input.sight,
    walls: parseList(input.walls, 'walls', ({ a, b, kind, open }) => {
      if (!point(a) || !point(b) || Math.hypot(a.x - b.x, a.y - b.y) < 1
        || !['wall', 'barrier', 'door'].includes(kind)) throw new Error('A wall or barrier has invalid endpoints.');
      return { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, kind, open: kind === 'door' && open === true };
    }),
    lights: parseList(input.lights, 'lights', ({ x, y, radius }) => {
      if (!coordinate(x) || !coordinate(y) || !inRange(radius, 1, MAX_COORDINATE)) throw new Error('A light has an invalid position or radius.');
      return { x, y, radius };
    }),
    areas: parseList(input.areas, 'areas', ({ x, y, width, height, reveal }) => {
      if (!coordinate(x) || !coordinate(y) || !inRange(width, 1, MAX_COORDINATE)
        || !inRange(height, 1, MAX_COORDINATE) || typeof reveal !== 'boolean') throw new Error('A fog area has invalid bounds.');
      return { x, y, width, height, reveal };
    }),
  };
}

export const isClosed = (wall) => wall.kind !== 'door' || !wall.open;
export const blocksSight = (wall) => wall.kind !== 'barrier' && isClosed(wall);

// Fraction along the finite segment [from, to] at which it meets a wall.
export function intersection(from, to, wall) {
  const rx = to.x - from.x;
  const ry = to.y - from.y;
  const sx = wall.b.x - wall.a.x;
  const sy = wall.b.y - wall.a.y;
  const qx = wall.a.x - from.x;
  const qy = wall.a.y - from.y;
  const cross = rx * sy - ry * sx;
  if (Math.abs(cross) < EPSILON) return null;
  const t = (qx * sy - qy * sx) / cross;
  const u = (qx * ry - qy * rx) / cross;
  return t > EPSILON && t <= 1 + EPSILON && u >= -EPSILON && u <= 1 + EPSILON ? Math.min(t, 1) : null;
}

export function crossesWall(vision, from, to) {
  return vision.walls.some((wall) => isClosed(wall) && intersection(from, to, wall) !== null);
}

export function fogOverride(areas, point) {
  return areas.findLast((area) => point.x >= area.x && point.x < area.x + area.width
    && point.y >= area.y && point.y < area.y + area.height)?.reveal;
}

function reaches(point, source, range, walls) {
  return Math.hypot(point.x - source.x, point.y - source.y) <= range
    && !walls.some((wall) => intersection(source, point, wall) !== null);
}

export function visiblePoint(vision, gridSize, origins, point) {
  if (vision.fog) {
    const override = fogOverride(vision.areas, point);
    if (override !== undefined) return override;
  }
  if (!vision.fog && vision.ambient) return true;
  const walls = vision.walls.filter(blocksSight);
  if (vision.fog && !origins.some((source) => reaches(point, source, vision.sight * gridSize / 5, walls))) return false;
  return vision.ambient || vision.lights.some((source) => reaches(point, source, source.radius, walls));
}
