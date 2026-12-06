import { blocksSight, intersection } from '../supabase/functions/tablewild-live/scene-vision.js';

const TAU = Math.PI * 2;
const colours = { wall: '#d0a5ff', barrier: '#83d7ee', door: '#f7b776', light: '#ffe2a2', reveal: '#91e0bb', hide: '#fc9ca7' };
const fogPrefix = 'tablewild-fog-v1:';
const fogIndexKey = fogPrefix + 'recent';

function storedFog(key) {
  try {
    const data = localStorage.getItem(fogPrefix + key);
    return data?.startsWith('data:image/png;base64,') && data.length < 250000 ? data : null;
  } catch { return null; }
}

function persistFog(key, source) {
  try {
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, 512 / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * ratio));
    canvas.height = Math.max(1, Math.round(source.height * ratio));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/png');
    if (image.length >= 250000) return;
    const existing = JSON.parse(localStorage.getItem(fogIndexKey) || '[]');
    const keys = [key, ...(Array.isArray(existing) ? existing.filter((item) => typeof item === 'string' && item !== key) : [])];
    for (const oldKey of keys.splice(16)) localStorage.removeItem(fogPrefix + oldKey);
    localStorage.setItem(fogPrefix + key, image);
    localStorage.setItem(fogIndexKey, JSON.stringify(keys));
  } catch { /* Exploration remains available in this tab if storage is unavailable. */ }
}

function forgetHiddenAreas(memory, vision) {
  memory.ctx.globalCompositeOperation = 'destination-out';
  for (const area of vision.areas) if (!area.reveal) memory.ctx.fillRect(area.x, area.y, area.width, area.height);
  memory.ctx.globalCompositeOperation = 'source-over';
}

export function visibilityPolygon(origin, radius, walls) {
  const nearby = walls.filter(({ a, b }) => origin.x >= Math.min(a.x, b.x) - radius && origin.x <= Math.max(a.x, b.x) + radius
    && origin.y >= Math.min(a.y, b.y) - radius && origin.y <= Math.max(a.y, b.y) + radius);
  const angles = Array.from({ length: 72 }, (_, index) => index * TAU / 72);
  for (const { a, b } of nearby) {
    for (const end of [a, b]) {
      const angle = Math.atan2(end.y - origin.y, end.x - origin.x);
      for (const offset of [-0.0001, 0, 0.0001]) angles.push((angle + offset + TAU) % TAU);
    }
  }
  angles.sort((a, b) => a - b);
  return angles.map((angle) => {
    const end = { x: origin.x + Math.cos(angle) * radius, y: origin.y + Math.sin(angle) * radius };
    let fraction = 1;
    for (const wall of nearby) fraction = Math.min(fraction, intersection(origin, end, wall) ?? 1);
    return { x: origin.x + (end.x - origin.x) * fraction, y: origin.y + (end.y - origin.y) * fraction };
  });
}

function buffer(map) {
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1, 1200 / Math.max(map.width, map.height));
  canvas.width = Math.ceil(map.width * ratio);
  canvas.height = Math.ceil(map.height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / map.width, canvas.height / map.height);
  return { canvas, ctx };
}

function fillPolygon(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const { x, y } of points.slice(1)) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
}

function buildMask(frame, map) {
  const { vision, origins, gridSize } = frame;
  const { canvas, ctx } = buffer(map);
  const walls = vision.walls.filter(blocksSight);
  if (!vision.fog) ctx.fillRect(0, 0, map.width, map.height);
  else for (const origin of origins) fillPolygon(ctx, visibilityPolygon(origin, vision.sight * gridSize / 5, walls));
  if (!vision.ambient) {
    const lighting = buffer(map);
    for (const light of vision.lights) fillPolygon(lighting.ctx, visibilityPolygon(light, light.radius, walls));
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(lighting.canvas, 0, 0, map.width, map.height);
  }
  if (vision.fog) {
    for (const area of vision.areas) {
      ctx.globalCompositeOperation = area.reveal ? 'source-over' : 'destination-out';
      ctx.fillRect(area.x, area.y, area.width, area.height);
    }
  }
  return canvas;
}

function contextFor(canvas, view) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(view.width * ratio);
  const height = Math.round(view.height * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.setTransform(view.scale * ratio, 0, 0, view.scale * ratio, view.x * ratio, view.y * ratio);
  return ctx;
}

function line(ctx, a, b) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function circle(ctx, source, radius) {
  ctx.beginPath();
  ctx.arc(source.x, source.y, radius, 0, TAU);
  ctx.stroke();
}

function drawEditor(canvas, frame, map, view, sketch) {
  canvas.hidden = !frame.editor;
  if (canvas.hidden) return;
  const ctx = contextFor(canvas, view);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, map.width, map.height);
  ctx.clip();
  ctx.lineWidth = 2 / view.scale;
  for (const wall of frame.vision.walls) {
    ctx.strokeStyle = colours[wall.kind];
    ctx.setLineDash(wall.open || wall.kind === 'barrier' ? [5 / view.scale, 4 / view.scale] : []);
    line(ctx, wall.a, wall.b);
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = colours.light;
  for (const light of frame.vision.lights) {
    circle(ctx, light, 5 / view.scale);
    ctx.globalAlpha = 0.36;
    circle(ctx, light, light.radius);
    ctx.globalAlpha = 1;
  }
  for (const area of frame.vision.areas) {
    ctx.strokeStyle = colours[area.reveal ? 'reveal' : 'hide'];
    ctx.globalAlpha = 0.55;
    ctx.strokeRect(area.x, area.y, area.width, area.height);
    ctx.globalAlpha = 1;
  }
  if (sketch) {
    const { a, b, tool } = sketch;
    ctx.strokeStyle = colours[tool] ?? '#ffffff';
    if (tool === 'light') circle(ctx, a, Math.hypot(b.x - a.x, b.y - a.y));
    else if (tool === 'reveal' || tool === 'hide') ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    else if (['wall', 'barrier', 'door'].includes(tool)) line(ctx, a, b);
  }
  ctx.restore();
}

export function createVisionRenderer(cover, editor) {
  const explored = new Map();
  const dirty = new Set();
  let saveTimer;
  let lastFrame;
  let lastDraw;
  let current;
  let memory;

  function saveExploration() {
    clearTimeout(saveTimer);
    saveTimer = null;
    for (const key of dirty) {
      const mask = explored.get(key);
      if (mask?.loading) continue;
      if (mask) persistFog(key, mask.canvas);
      dirty.delete(key);
    }
  }

  function queueSave(key) {
    dirty.add(key);
    saveTimer ??= setTimeout(saveExploration, 1200);
  }

  window.addEventListener('pagehide', saveExploration);

  const renderer = {
    draw(frame, map, view, sketch) {
      if (!frame || !view.width || !view.height) return;
      lastDraw = { frame, map, view, sketch };
      drawEditor(editor, frame, map, view, sketch);
      const { vision } = frame;
      cover.hidden = !frame.cover || (!vision.fog && vision.ambient);
      if (cover.hidden) return;
      if (lastFrame !== frame) {
        current = buildMask(frame, map);
        memory = null;
        if (vision.fog && frame.remember) {
          memory = explored.get(frame.key);
          if (!memory) {
            memory = buffer(map);
            const saved = storedFog(frame.key);
            if (saved) {
              const mask = memory;
              const image = new Image();
              mask.loading = true;
              image.onload = () => {
                mask.loading = false;
                if (explored.get(frame.key) !== mask) return;
                mask.ctx.drawImage(image, 0, 0, map.width, map.height);
                const active = lastDraw?.frame.key === frame.key;
                forgetHiddenAreas(mask, active ? lastDraw.frame.vision : frame.vision);
                if (active) {
                  renderer.draw(lastDraw.frame, lastDraw.map, lastDraw.view, lastDraw.sketch);
                }
                queueSave(frame.key);
              };
              image.onerror = () => { mask.loading = false; queueSave(frame.key); };
              image.src = saved;
            }
          }
          explored.delete(frame.key);
          explored.set(frame.key, memory);
          if (explored.size > 16) {
            const oldest = explored.keys().next().value;
            if (dirty.delete(oldest) && !explored.get(oldest).loading) persistFog(oldest, explored.get(oldest).canvas);
            explored.delete(oldest);
          }
          forgetHiddenAreas(memory, vision);
          memory.ctx.drawImage(current, 0, 0, map.width, map.height);
          queueSave(frame.key);
        }
        lastFrame = frame;
      }
      const ctx = contextFor(cover, view);
      ctx.save();
      ctx.fillStyle = vision.fog ? '#140f1b' : '#110c1cde';
      ctx.fillRect(0, 0, map.width, map.height);
      ctx.globalCompositeOperation = 'destination-out';
      if (memory) {
        ctx.globalAlpha = 0.37;
        ctx.drawImage(memory.canvas, 0, 0, map.width, map.height);
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(current, 0, 0, map.width, map.height);
      ctx.restore();
    },
  };
  return renderer;
}

function distanceToWall(point, { a, b }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const fraction = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - a.x - fraction * dx, point.y - a.y - fraction * dy);
}

export function visionObjectAt(vision, point, tolerance, doorsOnly = false) {
  const walls = doorsOnly ? vision.walls.filter(({ kind }) => kind === 'door') : vision.walls;
  let nearest = tolerance;
  let match;
  for (const wall of walls) {
    const distance = distanceToWall(point, wall);
    if (distance <= nearest) {
      match = { key: 'walls', item: wall };
      nearest = distance;
    }
  }
  if (doorsOnly) return match;
  for (const light of vision.lights) {
    const distance = Math.hypot(point.x - light.x, point.y - light.y);
    if (distance <= nearest) {
      match = { key: 'lights', item: light };
      nearest = distance;
    }
  }
  if (match) return match;
  const area = vision.areas.findLast(({ x, y, width, height }) => point.x >= x && point.x <= x + width
    && point.y >= y && point.y <= y + height);
  return area && { key: 'areas', item: area };
}
