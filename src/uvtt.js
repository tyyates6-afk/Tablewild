import { defaultVision, parseVision, visionLimits } from '../supabase/functions/tablewild-live/scene-vision.js';

const MAX_FILE_BYTES = 48 * 1024 * 1024;
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const MAX_COORDINATE = 50000;
const MIME_BY_SIGNATURE = [
  { mime: 'image/png', test: (b) => b.length >= 8 && b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71 },
  { mime: 'image/jpeg', test: (b) => b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255 },
  { mime: 'image/webp', test: (b) => b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP' },
  { mime: 'image/gif', test: (b) => b.length >= 6 && /^GIF8[79]a$/.test(String.fromCharCode(...b.slice(0, 6))) },
  { mime: 'image/avif', test: (b) => b.length >= 12 && String.fromCharCode(...b.slice(4, 12)).includes('ftypavif') },
];
const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const fail = (message) => { throw new Error(`Universal VTT: ${message}`); };

function validPoint(p, name) {
  if (!isRecord(p) || !finite(p.x) || !finite(p.y)) fail(`${name} must contain finite x and y coordinates.`);
  return p;
}

function decodeImage(encoded) {
  if (typeof encoded !== 'string' || !encoded) fail('embedded image is missing.');
  const raw = encoded.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s/g, '');
  if (raw.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) fail('embedded image exceeds the 32 MB limit.');
  let binary;
  try { binary = atob(raw); } catch { fail('embedded image is not valid base64.'); }
  if (binary.length > MAX_IMAGE_BYTES) fail('embedded image exceeds the 32 MB limit.');
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  const detected = MIME_BY_SIGNATURE.find(({ test }) => test(bytes));
  if (!detected) fail('embedded image must be PNG, JPEG, WEBP, GIF, or AVIF.');
  return new Blob([bytes], { type: detected.mime });
}

export function clipSegment(a, b, size) {
  let first = 0;
  let last = 1;
  for (const [axis, limit] of [['x', size.width], ['y', size.height]]) {
    const change = b[axis] - a[axis];
    if (!change) {
      if (a[axis] < 0 || a[axis] > limit) return null;
      continue;
    }
    const left = -a[axis] / change;
    const right = (limit - a[axis]) / change;
    first = Math.max(first, Math.min(left, right));
    last = Math.min(last, Math.max(left, right));
    if (first >= last) return null;
  }
  const point = (fraction) => ({
    x: Math.min(size.width, Math.max(0, a.x + fraction * (b.x - a.x))),
    y: Math.min(size.height, Math.max(0, a.y + fraction * (b.y - a.y))),
  });
  return { a: point(first), b: point(last), cropped: first > 0 || last < 1 };
}

export async function parseUvtt(file) {
  if (!file || typeof file.text !== 'function') fail('expected a .uvtt, .dd2vtt, or .df2vtt file.');
  if (finite(file.size) && file.size > MAX_FILE_BYTES) fail('file exceeds the 48 MB limit.');
  let data;
  try { data = JSON.parse(await file.text()); } catch { fail('file is not valid JSON.'); }
  if (!isRecord(data) || !finite(data.format) || data.format < 0.2 || data.format >= 1) fail('unsupported or missing format version (expected 0.2 or later legacy UVTT).');
  const resolution = data.resolution;
  if (!isRecord(resolution)) fail('resolution is missing.');
  const origin = validPoint(resolution.map_origin, 'resolution.map_origin');
  const mapSize = validPoint(resolution.map_size, 'resolution.map_size');
  const ppg = resolution.pixels_per_grid;
  if (!finite(ppg) || ppg < 8 || ppg > 512 || mapSize.x <= 0 || mapSize.y <= 0) fail('resolution dimensions or pixels_per_grid are invalid (grid size must be 8 to 512 pixels).');
  const width = mapSize.x * ppg;
  const height = mapSize.y * ppg;
  if (width > MAX_COORDINATE || height > MAX_COORDINATE || width < 1 || height < 1) fail('map dimensions must be between 1 and 50,000 pixels.');
  const size = { width, height };
  const warnings = new Set();
  const walls = [];
  const convert = (p) => {
    validPoint(p, 'geometry point');
    const x = (p.x - origin.x) * ppg;
    const y = (p.y - origin.y) * ppg;
    if (!(Math.abs(x) <= 1e8 && Math.abs(y) <= 1e8)) fail('a geometry point exceeds the supported coordinate range.');
    return { x, y };
  };
  const addWall = (start, end, kind, open = false) => {
    const segment = clipSegment(start, end, size);
    if (!segment || segment.cropped) warnings.add('Geometry outside the map was trimmed.');
    if (!segment) return;
    const { a, b } = segment;
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1) return;
    if (walls.length >= visionLimits.walls) fail(`wall and barrier count exceeds ${visionLimits.walls}.`);
    walls.push({ id: crypto.randomUUID(), a, b, kind, open });
  };
  const readPaths = (paths, label) => {
    if (paths === undefined) return;
    if (!Array.isArray(paths)) fail(`${label} must be an array.`);
    for (const path of paths) {
      if (!Array.isArray(path) || path.length < 2) fail(`${label} entries must be paths with at least two points.`);
      let previous = convert(path[0]);
      for (const point of path.slice(1)) {
        const next = convert(point);
        addWall(previous, next, 'wall');
        previous = next;
      }
    }
  };
  readPaths(data.line_of_sight, 'line_of_sight');
  readPaths(data.objects_line_of_sight, 'objects_line_of_sight');
  if (data.portals !== undefined) {
    if (!Array.isArray(data.portals)) fail('portals must be an array.');
    for (const portal of data.portals) {
      if (!Array.isArray(portal?.bounds) || portal.bounds.length < 2 || typeof portal.closed !== 'boolean') {
        fail('each portal needs two bounds points and a closed flag.');
      }
      const window = portal.type === 'window' || portal.window === true || (!portal.closed && portal.type !== 'door');
      if (window) warnings.add('Window-like portals use movement barriers.');
      addWall(convert(portal.bounds[0]), convert(portal.bounds[1]), window ? 'barrier' : 'door', !portal.closed && !window);
    }
  }
  const lights = [];
  if (data.lights !== undefined) {
    if (!Array.isArray(data.lights)) fail('lights must be an array.');
    for (const light of data.lights) {
      if (!isRecord(light) || !finite(light.range) || light.range <= 0) fail('each light needs a positive finite range.');
      const position = convert(light.position);
      if (position.x < 0 || position.x > width || position.y < 0 || position.y > height) {
        warnings.add('Geometry outside the map was trimmed.');
        continue;
      }
      if (lights.length >= visionLimits.lights) fail(`light count exceeds ${visionLimits.lights}.`);
      const radius = light.range * ppg;
      lights.push({ id: crypto.randomUUID(), ...position, radius: Math.max(1, Math.min(MAX_COORDINATE, radius)) });
    }
  }
  if (data.environment?.baked_lighting === true) warnings.add('The image already contains baked lighting.');
  return {
    image: decodeImage(data.image),
    size,
    grid: { size: ppg, offsetX: -(origin.x % 1) * ppg, offsetY: -(origin.y % 1) * ppg, visible: true, snap: true, opacity: 0.32, hiddenCells: [] },
    vision: parseVision({ ...defaultVision, walls, lights }),
    warnings: [...warnings],
  };
}
