import { diceModelNames, loadDiceModel } from './dice-model.js';
import { confineDie, resolveDiceContacts } from './dice-collisions.js';

const defaultColor = '#bfa5ff';
const phi = (1 + Math.sqrt(5)) / 2;
const supported = new Set([4, 6, 8, 10, 12, 20]);
const meshes = new Map();
const alignedMeshes = new Map();
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const subtract = (a, b) => a.map((value, i) => value - b[i]);
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];

function unit(vector) {
  const length = Math.hypot(...vector);
  return length < 1e-8 ? [0, 0, 0] : vector.map((value) => value / length);
}

function verticesFor(sides) {
  const shape = [];
  const signs = [-1, 1];
  if (sides === 4) return [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]];
  if (sides === 8) return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  if (sides === 10) {
    const pole = 1.16;
    const cosine = Math.cos(Math.PI / 5);
    const height = pole * (1 - cosine) / (1 + cosine);
    for (let i = 0; i < 10; i += 1) {
      const angle = i * Math.PI / 5;
      shape.push([Math.cos(angle), Math.sin(angle), i % 2 ? height : -height]);
    }
    return [...shape, [0, 0, pole], [0, 0, -pole]];
  }
  if (sides === 6 || sides === 12) {
    for (const x of signs) for (const y of signs) for (const z of signs) shape.push([x, y, z]);
  }
  if (sides === 12 || sides === 20) {
    const small = sides === 12 ? 1 / phi : 1;
    for (const x of signs) for (const y of signs) {
      const pair = sides === 12 ? [phi * x, small * y] : [small * x, phi * y];
      shape.push([0, ...pair], [pair[1], 0, pair[0]], [...pair, 0]);
    }
  }
  return shape;
}

function meshFor(sides) {
  if (meshes.has(sides)) return meshes.get(sides);
  const raw = verticesFor(sides);
  const radius = Math.max(...raw.map(vertex => Math.hypot(...vertex)));
  const points = raw.map(vertex => vertex.map(value => value / radius));
  const faces = new Map();
  // Locate each supporting plane of the convex solid and sort its vertices around the center.
  for (let i = 0; i < points.length - 2; i += 1) for (let j = i + 1; j < points.length - 1; j += 1) {
    for (let k = j + 1; k < points.length; k += 1) {
      let normal = unit(cross(subtract(points[j], points[i]), subtract(points[k], points[i])));
      if (!Math.hypot(...normal)) continue;
      const distances = points.map(point => dot(normal, subtract(point, points[i])));
      if (Math.max(...distances) > 1e-6 && Math.min(...distances) < -1e-6) continue;
      if (dot(normal, points[i]) < 0) normal = normal.map(value => -value);
      const ids = distances.flatMap((distance, index) => Math.abs(distance) < 1e-6 ? [index] : []);
      const key = ids.join(',');
      if (faces.has(key)) continue;
      const center = normal.map((_, axis) => ids.reduce((sum, id) => sum + points[id][axis], 0) / ids.length);
      const horizontal = unit(subtract(points[ids[0]], center));
      const vertical = cross(normal, horizontal);
      const angle = (id) => {
        const vector = subtract(points[id], center);
        return Math.atan2(dot(vector, vertical), dot(vector, horizontal));
      };
      ids.sort((a, b) => angle(a) - angle(b));
      faces.set(key, { ids, normal, horizontal, vertical });
    }
  }
  const mesh = { points, faces: [...faces.values()] };
  meshes.set(sides, mesh);
  return mesh;
}

function makeDie(sides, face, labels, kept, asset = 'd' + sides) {
  const key = sides + ':' + (face ?? 0);
  if (!alignedMeshes.has(key)) {
    const mesh = meshFor(sides);
    const surface = mesh.faces[face ?? 0];
    const align = vector => [dot(vector, surface.horizontal), dot(vector, surface.vertical), dot(vector, surface.normal)];
    alignedMeshes.set(key, {
      points: mesh.points.map(align),
      faces: mesh.faces.map(({ ids, normal }) => ({ ids, normal: align(normal) })),
    });
  }
  const mesh = alignedMeshes.get(key);
  return {
    asset,
    label: face === null ? null : labels[face],
    points: mesh.points,
    faces: mesh.faces.map((geometry, index) => ({ ...geometry, label: labels[index], result: index === face })),
    kept,
    spinSpeed: .85 + Math.random() * .3,
  };
}

export function visualDice(roll, limit, pending = false) {
  const result = [];
  let omitted = Math.max(0, (roll.diceCount || 0) - (roll.dice?.length || 0));
  for (const die of roll.dice ?? []) {
    const { sides, value, kept } = die ?? {};
    if (!Number.isInteger(sides) || (!pending && (!Number.isInteger(value) || value < 1 || value > sides))) continue;
    if (pending) {
      const count = sides === 100 ? 2 : 1;
      if (result.length + count <= limit) {
        if (sides === 100) {
          result.push(makeDie(10, null, [], undefined, 'd10-tens'), makeDie(10, null, [], undefined, 'd10-ones'));
        } else if (supported.has(sides)) result.push(makeDie(sides, null, []));
        else result.push(makeDie(6, null, [], undefined, null));
      } else omitted++;
      continue;
    }
    if (sides === 100 && result.length + 2 <= limit) {
      const percentile = value % 100;
      result.push(makeDie(10, Math.floor(percentile / 10), ['00','10','20','30','40','50','60','70','80','90'], kept, 'd10-tens'),
        makeDie(10, percentile % 10, ['0','1','2','3','4','5','6','7','8','9'], kept, 'd10-ones'));
    } else if (result.length < limit && sides !== 100) {
      if (supported.has(sides)) result.push(makeDie(sides, value - 1, Array.from({ length: sides }, (_, index) => String(index + 1)), kept));
      else result.push(makeDie(6, 0, [String(value), 'd' + sides], kept, null));
    } else omitted += 1;
  }
  return { result, omitted };
}

function colorAt(color, shade) {
  const rgb = [1, 3, 5].map(offset => Number.parseInt(color.slice(offset, offset + 2), 16));
  return 'rgb(' + rgb.map(component => Math.round(shade < 0 ? component * (1 + shade) : component + (255 - component) * shade)).join(',') + ')';
}

function rotation(angles) {
  const [cx, cy, cz] = angles.map(Math.cos);
  const [sx, sy, sz] = angles.map(Math.sin);
  return ([a, b, c]) => {
    const horizontal = a * cy + (b * sx + c * cx) * sy;
    const vertical = b * cx - c * sx;
    return [horizontal * cz - vertical * sz, horizontal * sz + vertical * cz, -a * sy + (b * sx + c * cx) * cy];
  };
}

function drawDie(ctx, die, { x, y, radius, height, rotation, color, settled, model }) {
  const transform = rotation;
  ctx.globalAlpha = die.kept === false && settled ? 0.48 : 1;
  if (model?.(ctx, die.label, transform, color, x, y, radius, height)) {
    ctx.globalAlpha = 1;
    return die.asset === 'd4' && die.label !== null;
  }
  ctx.beginPath();
  ctx.ellipse(x + 4, y + radius * 0.72, radius * (0.86 - height / 450), radius * 0.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(5, 3, 10, 0.55)';
  ctx.fill();
  const vertices = die.points.map(transform);
  const projected = vertices.map(([a, b, z]) => {
    const perspective = (4.4 / (4.4 - z)) * radius;
    return [x + a * perspective, y - height - b * perspective];
  });
  for (const face of die.faces) {
    const normal = transform(face.normal);
    const center = [0, 1, 2].map(axis => face.ids.reduce((sum, id) => sum + vertices[id][axis], 0) / face.ids.length);
    if (dot(normal, [-center[0], -center[1], 4.4 - center[2]]) <= 0) continue;
    const polygon = face.ids.map(id => projected[id]);
    ctx.beginPath();
    for (const [i, point] of polygon.entries()) {
      if (i === 0) ctx.moveTo(...point);
      else ctx.lineTo(...point);
    }
    ctx.closePath();
    const light = Math.max(0, dot(normal, [-0.42, 0.61, 0.67]));
    const tint = -0.67 + 0.63 * light + (settled && face.result ? 0.08 : 0);
    const gradient = ctx.createLinearGradient(x - radius, y - height - radius, x + radius, y - height + radius);
    gradient.addColorStop(0, colorAt(color, tint + 0.17));
    gradient.addColorStop(1, colorAt(color, tint - 0.07));
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.lineWidth = Math.max(1, radius * 0.025);
    ctx.strokeStyle = colorAt(color, -0.47);
    ctx.stroke();

    if (normal[2] < 0.35 || !face.label || (settled && !face.result)) continue;
    const faceX = polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length;
    const faceY = polygon.reduce((sum, point) => sum + point[1], 0) / polygon.length;
    const span = Math.min(Math.max(...polygon.map(p => p[0])) - Math.min(...polygon.map(p => p[0])),
      Math.max(...polygon.map(p => p[1])) - Math.min(...polygon.map(p => p[1])));
    ctx.font = '700 ' + Math.max(8, Math.min(span * 0.56, radius * 0.64)) + 'px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(16, 10, 23, 0.92)';
    ctx.lineWidth = 2;
    ctx.strokeText(face.label, faceX, faceY, span * 0.73);
    ctx.fillStyle = '#fff5ec';
    ctx.fillText(face.label, faceX, faceY, span * 0.73);
  }
  ctx.globalAlpha = 1;
}

// Launch coordinates are fractions of the viewport. Each tile crossed in
// unfolded space is one rebound. The mirrored endpoint is the landing slot.
export const throwPaths = [
  { launch: [0, .24], tiles: [1, 0], landing: [.83, .22], spin: [9, 14, -7] },
  { launch: [0, .70], tiles: [1, -1], landing: [.82, .82], spin: [-13, 8, 12] },
  { launch: [0, .44], tiles: [2, 1], landing: [.62, .18], spin: [15, -12, 6] },
  { launch: [1, .33], tiles: [-1, 0], landing: [.43, .18], spin: [-8, -15, 10] },
  { launch: [1, .80], tiles: [-1, -1], landing: [.22, .82], spin: [14, -8, -13] },
  { launch: [1, .55], tiles: [-2, 1], landing: [.82, .43], spin: [-16, 12, -8] },
  { launch: [.29, 0], tiles: [0, 1], landing: [.18, .65], spin: [15, 7, 9] },
  { launch: [.77, 0], tiles: [-1, 1], landing: [.62, .82], spin: [12, -10, 14] },
  { launch: [.42, 0], tiles: [1, 2], landing: [.18, .42], spin: [-16, -9, 7] },
  { launch: [.72, 1], tiles: [0, -1], landing: [.82, .65], spin: [-12, 8, -14] },
  { launch: [.22, 1], tiles: [1, -1], landing: [.2, .2], spin: [16, 6, -9] },
  { launch: [.56, 1], tiles: [-1, -2], landing: [.42, .82], spin: [-14, 11, 10] },
];

export function chooseThrowPath(previous, random = Math.random) {
  const index = Math.floor(random() * (throwPaths.length - (previous >= 0 ? 1 : 0)));
  return previous >= 0 && index >= previous ? index + 1 : index;
}

export function rebound(launch, target, low, high, tile, progress) {
  const span = high - low;
  if (span <= 0) return (low + high) / 2;
  const fraction = Math.max(0, Math.min(1, (target - low) / span));
  const endpoint = tile + (tile % 2 ? 1 - fraction : fraction);
  const position = launch + (endpoint - launch) * progress;
  const wrapped = ((position % 2) + 2) % 2;
  return low + (1 - Math.abs(1 - wrapped)) * span;
}

export function landingCenter(path, width, height, radius, columns, rows) {
  const marginX = radius * (1.14 + (columns - 1) * 1.22);
  const marginY = radius * (1.32 + (rows - 1) * 1.16);
  return [
    marginX + (width - 2 * marginX) * path.landing[0],
    marginY + (height - 2 * marginY) * path.landing[1],
  ];
}

export function setupDiceTray(element, board = document.querySelector('.board-shell')) {
  const canvas = element.querySelector('canvas');
  const output = element.querySelector('output');
  const active = new Set();
  let context, width, height, ratio, request, cleanup, lastFrame;
  const models = new Map();
  const loading = new Map();
  let warmScheduled = false;
  let layoutDirty = true;
  let captionDirty = true;
  let previousPath = -1;
  const pendingLimit = .72;

  function hide() {
    active.clear();
    cancelAnimationFrame(request);
    clearTimeout(cleanup);
    request = cleanup = lastFrame = undefined;
    output.replaceChildren();
    element.hidden = true;
  }

  function scheduleFrame() {
    clearTimeout(cleanup);
    cleanup = undefined;
    if (active.size && request === undefined) request = requestAnimationFrame(frame);
  }

  function fitCanvas() {
    const nextWidth = element.clientWidth;
    const nextHeight = element.clientHeight;
    const nextRatio = Math.min(2, window.devicePixelRatio || 1);
    if (width === nextWidth && height === nextHeight && ratio === nextRatio) return;
    width = nextWidth;
    height = nextHeight;
    ratio = nextRatio;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const animation of active) animation.sprite = null;
  }

  function positionCaption() {
    const rect = board?.getBoundingClientRect();
    const left = Math.max(0, rect?.left ?? 0);
    const top = Math.max(0, rect?.top ?? 0);
    const right = Math.min(width, rect?.right ?? width);
    const bottom = Math.min(height, rect?.bottom ?? height);
    const visible = right - left >= 80 && bottom - top >= 80;
    element.style.setProperty('--dice-caption-left', (visible ? (left + right) / 2 : width / 2) + 'px');
    element.style.setProperty('--dice-caption-bottom', (visible ? height - bottom + (bottom - top) * .09 : height * .09) + 'px');
  }

  function prepareModel(asset) {
    if (!asset) return Promise.resolve();
    if (!loading.has(asset)) {
      loading.set(asset, loadDiceModel(asset).then(loaded => {
        if (!loaded) return;
        models.set(asset, loaded);
        for (const animation of active) {
          if (animation.assets.has(asset)) animation.sprite = null;
        }
        scheduleFrame();
      }));
    }
    return loading.get(asset);
  }

  function warm() {
    if (warmScheduled) return;
    warmScheduled = true;
    const prepare = () => {
      context ??= canvas.getContext('2d');
      for (const sides of supported) makeDie(sides, null, []);
      void (async () => {
        await prepareModel('d4');
        if (window.navigator?.connection?.saveData) return;
        for (const asset of diceModelNames.slice(1)) await prepareModel(asset);
      })();
    };
    if (window.requestIdleCallback) window.requestIdleCallback(prepare, { timeout: 1000 });
    else setTimeout(prepare, 0);
  }

  function setDice(animation, roll) {
    const { result, omitted } = visualDice(roll, animation.compact ? 8 : 12, animation.pending);
    const oldDice = animation.result ?? [];
    animation.result = result;
    animation.omitted = omitted;
    animation.total = roll.total;
    animation.color = /^#[\da-f]{6}$/i.test(roll.color) ? roll.color : defaultColor;
    animation.assets = new Set(result.map(die => die.asset).filter(Boolean));
    animation.columns = Math.min(result.length, animation.compact ? 4 : 6);
    animation.rows = Math.ceil(result.length / animation.columns);
    animation.poses = result.map((die, i) => {
      if (oldDice[i]) die.spinSpeed = oldDice[i].spinSpeed;
      return animation.poses?.[i] ?? { offsetX: 0, offsetY: 0, kickX: 0, kickY: 0,
        tumbleX: 0, tumbleY: 0, rockX: 0, rockY: 0 };
    });
    for (const asset of animation.assets) prepareModel(asset);
    return result.length > 0;
  }

  function play(roll, name = '', pending = false) {
    if (!Array.isArray(roll?.dice) || !roll.dice.length) return;
    context ??= canvas.getContext('2d');
    if (!context) return;
    const compact = (width || window.innerWidth) < 430;
    const animation = { compact, name, pending };
    if (!setDice(animation, roll)) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    animation.duration = reduced || document.hidden ? 0 : 1310;
    const occupied = new Set(Array.from(active, animation => animation.path));
    const available = throwPaths.filter((path, index) => index !== previousPath && !occupied.has(path));
    previousPath = available.length
      ? throwPaths.indexOf(available[Math.floor(Math.random() * available.length)])
      : chooseThrowPath(previousPath);
    animation.path = throwPaths[previousPath];
    animation.started = performance.now();
    active.add(animation);
    if (element.hidden) captionDirty = true;
    element.hidden = false;
    scheduleFrame();
    return animation;
  }

  function begin(dice, color) {
    const animation = play({ dice, color }, '', true);
    if (!animation) return;
    function cancel() {
      if (!active.delete(animation)) return;
      animation.caption?.remove();
      if (active.size) scheduleFrame();
      else hide();
    }
    function confirm(roll) {
      if (!active.has(animation)) return false;
      const now = performance.now();
      const elapsed = Math.min(now - animation.started, animation.duration * pendingLimit);
      animation.pending = false;
      animation.started = now - elapsed;
      animation.caption?.remove();
      animation.caption = undefined;
      animation.sprite = null;
      if (!setDice(animation, roll)) cancel();
      else scheduleFrame();
      return true;
    }
    return { cancel, confirm };
  }

  function positionRoll(animation, now, step) {
    const { result, columns, rows, path, radius, landingX, landingY, duration, started } = animation;
    const fixed = animation.expiresAt !== undefined;
    const cap = animation.pending ? pendingLimit : 1;
    const time = duration ? Math.max(0, Math.min(cap, (now - started) / duration)) : 1;
    animation.time = time;
    const remaining = (1 - time) ** 2;
    const damping = Math.exp(-step / 100);
    result.forEach((_, i) => {
      const row = Math.floor(i / columns);
      const column = i % columns;
      const inRow = Math.min(columns, result.length - row * columns);
      const targetX = landingX + (column - (inRow - 1) / 2) * radius * 2.44;
      const targetY = landingY + (row - (rows - 1) / 2) * radius * 2.32 + Math.sin(i*4)*radius*.18;
      const progress = 1 - remaining * (1 + .14 * (i % 5) * time);
      const spread = ((i % 5) - 2) * .045;
      const [startX, startY] = path.launch;
      const launchX = startX === 0 || startX === 1 ? startX : startX + spread;
      const launchY = startY === 0 || startY === 1 ? startY : startY + spread;
      const pad = radius * 1.14;
      const x = rebound(launchX, targetX, pad, width-pad, path.tiles[0], progress);
      const y = rebound(launchY, targetY, pad, height-pad, path.tiles[1], progress);
      const pose = animation.poses[i];
      const oldX = pose.x ?? x, oldY = pose.y ?? y;
      if (!fixed && step) {
        pose.offsetX = (pose.offsetX + pose.kickX * step) * damping;
        pose.offsetY = (pose.offsetY + pose.kickY * step) * damping;
        pose.kickX *= damping;
        pose.kickY *= damping;
        pose.rockX = (pose.rockX + pose.tumbleX * step) * damping;
        pose.rockY = (pose.rockY + pose.tumbleY * step) * damping;
        pose.tumbleX *= damping;
        pose.tumbleY *= damping;
      }
      pose.x = x + pose.offsetX;
      pose.y = y + pose.offsetY;
      pose.vx = step ? (pose.x - oldX) / step : 0;
      pose.vy = step ? (pose.y - oldY) / step : 0;
      pose.fixed = fixed;
      pose.contact = radius * .82;
      pose.minX = pad;
      pose.maxX = width - pad;
      pose.minY = pad;
      pose.maxY = height - pad;
      confineDie(pose);
    });
  }

  function paintRoll(ctx, animation, settled) {
    const { result, poses, radius, color, time, path } = animation;
    const remaining = (1 - time) ** 2;
    const rockFade = Math.min(1, (1 - time) * 8);
    const ordinaryLift = Math.abs(Math.sin(time * Math.PI * 4)) * remaining;
    const hop = Math.min(3, Math.floor((1 - Math.sqrt(1 - time)) * 4));
    const span = 7 - 2 * hop;
    const t = (time * 16 - hop * (8 - hop)) / span;
    const d4Lift = 4 * t * (1 - t) * (span / 7) ** 2;
    const d4Rock = Math.sin(time * Math.PI * 9) * (1 - time) * .3;
    let tipVisible = false;
    result.forEach((die, index) => {
      const pose = poses[index];
      const model = models.get(die.asset);
      const custom = Boolean(model);
      const rest = custom ? [d4Rock, 0, 0] : [.19, -.24, (index % 3 - 1) * .12];
      const angles = rest.map((angle, axis) => angle + path.spin[axis] * die.spinSpeed * remaining);
      angles[0] += Math.max(-2, Math.min(2, pose.rockX)) * rockFade;
      angles[1] += Math.max(-2, Math.min(2, pose.rockY)) * rockFade;
      const height = Math.max(0, Math.min(pose.y - pose.minY, radius * (custom ? d4Lift : ordinaryLift)));
      if (drawDie(ctx, die, { x: pose.x, y: pose.y, radius, height,
        rotation: rotation(angles), color, settled, model })) tipVisible = true;
    });
    return tipVisible;
  }

  function paintSettled(animation) {
    if (!animation.sprite) {
      // Cache the resting dice so they need no WebGL work during other throws.
      const { poses, radius } = animation;
      const left = Math.max(0, Math.floor(Math.min(...poses.map(pose => pose.x)) - radius * 1.25));
      const top = Math.max(0, Math.floor(Math.min(...poses.map(pose => pose.y)) - radius * 1.25));
      const right = Math.min(width, Math.ceil(Math.max(...poses.map(pose => pose.x)) + radius * 1.25));
      const bottom = Math.min(height, Math.ceil(Math.max(...poses.map(pose => pose.y)) + radius * 1.25));
      const layer = element.ownerDocument.createElement('canvas');
      layer.width = Math.max(1, Math.ceil((right - left) * ratio));
      layer.height = Math.max(1, Math.ceil((bottom - top) * ratio));
      const ctx = layer.getContext('2d');
      if (!ctx) return paintRoll(context, animation, true);
      ctx.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio);
      const tipVisible = paintRoll(ctx, animation, true);
      animation.sprite = { layer, left, top, tipVisible };
    }
    const { layer, left, top, tipVisible } = animation.sprite;
    context.drawImage(layer, left, top, layer.width / ratio, layer.height / ratio);
    return tipVisible;
  }

  function frame(now) {
    request = undefined;
    if (layoutDirty) {
      fitCanvas();
      layoutDirty = false;
    }
    if (captionDirty) {
      positionCaption();
      captionDirty = false;
    }
    context.clearRect(0, 0, width, height);
    for (const animation of active) {
      if (now >= animation.expiresAt) {
        animation.caption?.remove();
        active.delete(animation);
        continue;
      }
      const { compact, columns, rows, path } = animation;
      animation.radius = Math.min(compact ? 43 : 58, width / (columns * 3.25), height / (rows * 3.6));
      [animation.landingX, animation.landingY] = landingCenter(path, width, height, animation.radius, columns, rows);
    }

    if (!active.size) {
      lastFrame = undefined;
      element.hidden = true;
      return;
    }
    if (!width || !height) return;

    // Substep the collisions so fast throws can make contact between display frames.
    const interval = Math.max(0, Math.min(48, now - (lastFrame ?? now)));
    const steps = Math.max(1, Math.ceil(interval / 6));
    const step = interval / steps;
    for (let i = 1; i <= steps; i++) {
      const sample = now - (steps - i) * step;
      const dice = [];
      for (const animation of active) {
        if (sample < animation.started && i < steps) continue;
        if (!animation.sprite) positionRoll(animation, sample, step);
        dice.push(...animation.poses);
      }
      resolveDiceContacts(dice, sample);
    }
    lastFrame = now;

    let moving = false;
    let nextCleanup = Infinity;
    for (const animation of active) {
      const { duration, started, name, total, omitted } = animation;
      if (animation.pending) {
        const flying = now - started < duration * pendingLimit;
        paintRoll(context, animation, false);
        moving ||= flying;
        if (!flying && !animation.caption) {
          animation.caption = element.ownerDocument.createElement('span');
          animation.caption.textContent = 'Waiting for roll…';
          output.append(animation.caption);
        }
        continue;
      }
      if (now - started < duration) {
        paintRoll(context, animation, false);
        moving = true;
        continue;
      }

      const tipVisible = paintSettled(animation);
      if (!animation.caption) {
        for (const pose of animation.poses) pose.fixed = true;
        animation.expiresAt = now + 1450;
        animation.caption = element.ownerDocument.createElement('span');
        output.append(animation.caption);
      }
      const label = [name, String(total), tipVisible ? 'd4 · read the center' : '',
        omitted ? '+' + omitted + ' more ' + (omitted === 1 ? 'die' : 'dice') : ''].filter(Boolean).join(' · ');
      if (animation.caption.textContent !== label) animation.caption.textContent = label;
      nextCleanup = Math.min(nextCleanup, animation.expiresAt);
    }

    if (moving) scheduleFrame();
    else {
      // Resting dice are static. Wake only when a roll expires or another starts.
      lastFrame = undefined;
      if (Number.isFinite(nextCleanup)) cleanup = setTimeout(scheduleFrame, Math.max(0, nextCleanup - performance.now()));
    }
  }

  window.addEventListener('resize', () => {
    layoutDirty = captionDirty = true;
    scheduleFrame();
  });
  return { play, begin, warm, hide };
}
