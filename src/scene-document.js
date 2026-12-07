import { defaultSceneScale, parseSceneScale } from '../supabase/functions/tablewild-live/scene-view.js';
import { defaultVision, parseVision } from '../supabase/functions/tablewild-live/scene-vision.js';
import { clipSegment } from './uvtt.js';

const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_MAP_DIMENSION = 50000;
const MAX_TOKENS = 500;
const WALL_RESTRICTIONS = [0, 10, 20, 30, 40];
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (message) => { throw new Error(`Foundry scene import: ${message}`); };

function readCollection(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(isRecord)) fail(`${name} must be an array of objects.`);
  return value;
}

function verifyBackground(scene, warnings) {
  const levels = readCollection(scene.levels, 'levels');
  if (levels.length > 1) fail('choose a single-level scene. Multiple Foundry levels need separate maps.');
  const level = levels[0];
  const background = level?.background ?? scene.background;
  const transform = level?.textures ?? background;
  if (scene.shiftX || scene.shiftY || transform?.offsetX || transform?.offsetY || transform?.rotation
    || (transform?.scaleX != null && transform.scaleX !== 1) || (transform?.scaleY != null && transform.scaleY !== 1)) {
    fail('reset the background shift, scale, and rotation in Foundry before exporting this scene.');
  }
  if (level?.foreground?.src || scene.foreground) warnings.add('The Foundry foreground layer was omitted.');
  if (background?.tint && !['#ffffff', '#fff'].includes(String(background.tint).toLowerCase())) {
    warnings.add('The Foundry background tint was omitted.');
  }
  if (level?.fog?.src || scene.fog?.overlay) warnings.add('The Foundry fog overlay was omitted.');
}

function readProjection(scene, image, size, hasObjects, warnings) {
  const checkDimension = (value) => Number.isSafeInteger(value) && value >= 1 && value <= MAX_MAP_DIMENSION;
  if (!checkDimension(image?.width) || !checkDimension(image?.height)) fail('the map dimensions must be between 1 and 50,000 pixels.');
  const { width = image.width, height = image.height } = scene;
  if (!checkDimension(width) || !checkDimension(height)) fail('the scene dimensions must be between 1 and 50,000 pixels.');
  if (hasObjects && (scene.width === undefined || scene.height === undefined)) {
    fail('the export is missing scene dimensions. Save the map dimensions in Foundry and export again.');
  }
  const scaleX = image.width / width;
  const scaleY = image.height / height;
  if (Math.abs(scaleX - scaleY) * Math.max(width, height) > 1) {
    fail('the chosen map image aspect ratio does not match the exported scene.');
  }
  if (scaleX !== 1 || scaleY !== 1) warnings.add('The grid and placed objects were scaled to match the selected image.');
  const padding = scene.padding ?? 0;
  if (!Number.isFinite(padding) || padding < 0 || padding > 1 || (hasObjects && scene.padding == null)) {
    fail('the export needs an explicit canvas padding setting.');
  }
  // Foundry rounds symmetric padding to whole grid spaces on each side.
  const offsetX = Math.ceil(width * padding / size) * size;
  const offsetY = Math.ceil(height * padding / size) * size;
  if (padding > 0 && hasObjects) warnings.add('Foundry canvas padding was removed. Check placement against the background.');
  return {
    gridSize: size * Math.min(scaleX, scaleY),
    project: (x, y) => ({ x: (x - offsetX) * scaleX, y: (y - offsetY) * scaleY }),
    inImage: ({ x, y }) => x >= 0 && x <= image.width && y >= 0 && y <= image.height,
  };
}

function convertWalls(records, project, imageSize, warnings) {
  const walls = [];
  for (const wall of records) {
    const { c, move = 20, sight = 20, door = 0, ds = 0, dir = 0 } = wall;
    if (!Array.isArray(c) || c.length !== 4 || !c.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e8)) {
      fail('a wall has invalid coordinates.');
    }
    if (!WALL_RESTRICTIONS.includes(move) || !WALL_RESTRICTIONS.includes(sight)
      || ![0, 1, 2].includes(door) || ![0, 1, 2].includes(ds) || ![0, 1, 2].includes(dir)) {
      fail('a wall has unknown restriction, direction, or door values.');
    }
    if (!move) {
      if (sight) warnings.add('Walls that block sight but allow movement were omitted.');
      continue;
    }
    if (dir !== 0 || ![0, 20].includes(sight)) warnings.add('Directional or conditional walls use ordinary two-way restrictions.');
    if (door === 2) warnings.add('Closed secret doors were imported as walls. Open secret doors were omitted.');
    if (door && ds === 1 && (door === 2 || sight === 0)) continue;
    if (door === 1 && ds === 2) warnings.add('Locked doors were imported closed.');
    if (door === 1 && sight === 0) warnings.add('Doors that allow sight were imported as movement barriers.');
    const clipped = clipSegment(project(c[0], c[1]), project(c[2], c[3]), imageSize);
    if (!clipped || clipped.cropped) warnings.add('Geometry outside the background image was trimmed.');
    if (!clipped) continue;
    const { a, b } = clipped;
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1) continue;
    const kind = !sight ? 'barrier' : door === 1 ? 'door' : 'wall';
    walls.push({ id: crypto.randomUUID(), a, b, kind, open: kind === 'door' && ds === 1 });
  }
  return walls;
}

function convertLights(records, projection, distance, warnings) {
  const lights = [];
  for (const light of records) {
    const { config = light, x, y, hidden } = light;
    const { dim = 0, bright = 0, angle = 360, negative = false } = config ?? {};
    if (hidden || negative || dim < 0 || bright < 0) {
      warnings.add('Hidden and darkness lights were omitted.');
      continue;
    }
    if (![x, y, dim, bright].every(Number.isFinite)) fail('a light has invalid coordinates or range.');
    const range = Math.max(dim, bright);
    if (range === 0) continue;
    const point = projection.project(x, y);
    if (!projection.inImage(point)) {
      warnings.add('Geometry outside the background image was trimmed.');
      continue;
    }
    const radius = Math.max(1, Math.min(65536, range / distance * projection.gridSize));
    if (angle !== 360 || config?.color || config?.animation?.type
      || (config?.darkness?.min ?? 0) !== 0 || (config?.darkness?.max ?? 1) !== 1) {
      warnings.add('Special light effects were simplified to circular light ranges.');
    }
    lights.push({ id: crypto.randomUUID(), ...point, radius });
  }
  return lights;
}

function convertTokens(records, sourceSize, projection, warnings) {
  const tokens = [];
  for (const token of records) {
    const { x, y, width = 1, height = 1, rotation = 0 } = token;
    if (![x, y, width, height, rotation].every(Number.isFinite) || width <= 0 || height <= 0) {
      fail('a token has invalid coordinates, dimensions, or rotation.');
    }
    const center = projection.project(x + width * sourceSize / 2, y + height * sourceSize / 2);
    if (!projection.inImage(center)) {
      warnings.add('Tokens outside the background image were omitted.');
      continue;
    }
    const size = Math.max(0.25, Math.min(8, Math.max(width, height)));
    if (size !== width || size !== height) warnings.add('Some token footprints were resized to fit Tablewild’s square token sizes.');
    tokens.push({
      id: crypto.randomUUID(),
      name: (typeof token.name === 'string' ? token.name.trim().slice(0, 60) : '') || 'Imported token',
      ...center,
      size,
      color: '#b79cff',
      gmOnly: token.hidden === true,
      rotation: ((Math.round(rotation) % 360) + 360) % 360,
      movementLocked: token.locked === true,
    });
  }
  if (tokens.length > MAX_TOKENS) fail(`a scene can have up to ${MAX_TOKENS} tokens.`);
  if (tokens.length) warnings.add('Tokens use initials. Portraits, actor sheets, and player assignments must be added in Tablewild.');
  return tokens;
}

export async function parseFoundryScene(file, imageSize) {
  if (typeof file?.text !== 'function') fail('choose a Foundry Scene JSON file.');
  if (file.size > MAX_JSON_BYTES) fail('the JSON file exceeds the 16 MB limit.');
  let scene;
  try {
    scene = JSON.parse((await file.text()).replace(/^\uFEFF/u, ''));
  } catch {
    fail('the file is not valid JSON.');
  }
  if (!isRecord(scene) || typeof scene.name !== 'string' || !scene.name.trim() || !isRecord(scene.grid)) {
    fail('choose a single Scene JSON export with a name and grid settings.');
  }
  const warnings = new Set();
  verifyBackground(scene, warnings);
  const { type, size, alpha = 0.32, distance = defaultSceneScale.distance, units } = scene.grid;
  if (type !== 0 && type !== 1) fail('only square and gridless scenes are supported.');
  if (!Number.isFinite(size) || size <= 0 || !Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
    fail('the export has invalid grid settings.');
  }
  const unit = typeof units === 'string' && units.trim() ? units : 'units';
  let sceneScale;
  try {
    sceneScale = parseSceneScale({ distance, unit });
  } catch (error) {
    if (!Number.isFinite(distance) || distance < 0.01 || distance > 10000) fail(error.message);
    sceneScale = parseSceneScale({ distance, unit: 'units' });
    warnings.add('The grid distance was preserved with the label “units” because the source label was unsupported.');
  }

  const wallRecords = readCollection(scene.walls, 'walls');
  const lightRecords = readCollection(scene.lights, 'lights');
  const tokenRecords = readCollection(scene.tokens, 'tokens');
  const projection = readProjection(scene, imageSize, size, Boolean(wallRecords.length || lightRecords.length || tokenRecords.length), warnings);
  if (projection.gridSize < 8 || projection.gridSize > 512) fail('the map requires a grid size outside Tablewild’s 8 to 512 pixel range.');
  const grid = { size: projection.gridSize, offsetX: 0, offsetY: 0, visible: type === 1, snap: type === 1, opacity: alpha, hiddenCells: [] };
  const walls = convertWalls(wallRecords, projection.project, imageSize, warnings);
  const lights = convertLights(lightRecords, projection, sceneScale.distance, warnings);
  const tokens = convertTokens(tokenRecords, size, projection, warnings);
  const fog = scene.tokenVision === true;
  const ambient = (scene.environment?.globalLight?.enabled ?? scene.globalLight) !== false;
  if (fog || !ambient) warnings.add('Review fog and token control before opening the imported scene for players.');
  if (['drawings', 'notes', 'regions', 'sounds', 'templates', 'tiles'].some((key) => scene[key]?.length)
    || scene.journal || scene.playlist || scene.weather) {
    warnings.add('Drawings, map notes, tiles, regions, templates, audio, weather, and journal links were omitted.');
  }
  const vision = parseVision({ ...defaultVision, fog, ambient, walls, lights });
  return { name: scene.name.trim().slice(0, 160), grid, vision, sceneScale, tokens, warnings: [...warnings] };
}
