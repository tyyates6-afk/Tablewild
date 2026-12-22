import { loadD4 } from './dice-model.js';

const defaultColor = '#bfa5ff';
const phi = (1 + Math.sqrt(5)) / 2;
const supported = new Set([4, 6, 8, 10, 12, 20]);
const meshes = new Map();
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

function makeDie(sides, face, labels, kept) {
  const mesh = meshFor(sides);
  const surface = mesh.faces[face];
  const align = vector => [dot(vector, surface.horizontal), dot(vector, surface.vertical), dot(vector, surface.normal)];
  return {
    d4: sides === 4 ? face + 1 : null,
    points: mesh.points.map(align),
    faces: mesh.faces.map(({ ids, normal }, index) => ({ ids, normal: align(normal), label: labels[index], result: index === face })),
    kept,
    spinSpeed: .85 + Math.random() * .3,
  };
}

function visualDice(roll, limit) {
  const result = [];
  let omitted = Math.max(0, (roll.diceCount || 0) - (roll.dice?.length || 0));
  for (const die of roll.dice ?? []) {
    const { sides, value, kept } = die ?? {};
    if (!Number.isInteger(sides) || !Number.isInteger(value) || value < 1 || value > sides) continue;
    if (sides === 100 && result.length + 2 <= limit) {
      const percentile = value % 100;
      result.push(makeDie(10, Math.floor(percentile / 10), ['00','10','20','30','40','50','60','70','80','90'], kept),
        makeDie(10, percentile % 10, ['0','1','2','3','4','5','6','7','8','9'], kept));
    } else if (result.length < limit && sides !== 100) {
      if (supported.has(sides)) result.push(makeDie(sides, value - 1, Array.from({ length: sides }, (_, index) => String(index + 1)), kept));
      else result.push(makeDie(6, 0, [String(value), 'd' + sides], kept));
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
  if (die.d4 && model && model(ctx, die.d4, transform, color, x, y, radius, height)) {
    ctx.globalAlpha = 1;
    return true;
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
  const pending = [];
  const canvas = element.querySelector('canvas');
  const text = element.querySelector('output');
  let request, dismiss, number = 0;
  let context;
  let previousPath = -1;

  function hide() {
    pending.length = 0;
    number += 1;
    cancelAnimationFrame(request);
    clearTimeout(dismiss);
    element.hidden = true;
  }

  async function play(roll, name = '') {
    if (!Array.isArray(roll?.dice) || !roll.dice.length) return;
    if (!element.hidden) {
      pending.push([roll, name]);
      if (pending.length > 10) pending.shift();
      return;
    }
    context ??= canvas.getContext('2d');
    if (!context) return;
    element.hidden = false;
    const serial = number;
    let { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) { hide(); return; }
    function landingArea() {
      const rect = board?.getBoundingClientRect();
      const left = Math.max(0, rect?.left ?? 0);
      const top = Math.max(0, rect?.top ?? 0);
      const right = Math.min(width, rect?.right ?? width);
      const bottom = Math.min(height, rect?.bottom ?? height);
      if (right - left < 80 || bottom - top < 80) return { left: 0, top: 0, width, height };
      return { left, top, width: right - left, height: bottom - top };
    }
    let landing = landingArea();
    const compact = width < 430;
    const { result, omitted } = visualDice(roll, compact ? 8 : 12);
    if (!result.length) { hide(); return; }
    const hasD4 = result.some(die => die.d4);
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    function resizeCanvas() {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      element.style.setProperty('--dice-caption-left', landing.left + landing.width / 2 + 'px');
      element.style.setProperty('--dice-caption-bottom', height - landing.top - landing.height * .91 + 'px');
    }
    resizeCanvas();
    const color = /^#[\da-f]{6}$/i.test(roll.color) ? roll.color : defaultColor;
    element.style.setProperty('--dice-roll-color', color);
    text.value = '';
    // Clear the previous roll before waiting for the first model load.
    const model = hasD4 ? await Promise.race([loadD4(), new Promise(resolve => setTimeout(resolve, 450))]) : null;
    if (serial !== number) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced || document.hidden ? 0 : 1310;
    const started = performance.now();
    const columns = Math.min(result.length, compact ? 4 : 6);
    const rows = Math.ceil(result.length / columns);
    previousPath = chooseThrowPath(previousPath);
    const path = throwPaths[previousPath];

    function frame(now) {
      if (serial !== number) return;
      if (element.clientWidth !== width || element.clientHeight !== height) {
        width = element.clientWidth;
        height = element.clientHeight;
        landing = landingArea();
        resizeCanvas();
      }
      const radius = Math.min(compact ? 43 : 58, width / (columns * 3.25), height / (rows * 3.6));
      const [landingX, landingY] = landingCenter(path, width, height, radius, columns, rows);
      const time = duration ? Math.max(0, Math.min(1, (now - started) / duration)) : 1;
      const remaining = (1 - time) ** 2;
      let tipVisible = false;
      context.clearRect(0, 0, width, height);
      result.forEach((die, i) => {
        const row = Math.floor(i / columns);
        const column = i % columns;
        const inRow = Math.min(columns, result.length - row * columns);
        const targetX = landingX + (column - (inRow - 1) / 2) * radius * 2.44;
        const targetY = landingY + (row - (rows - 1) / 2) * radius * 2.32 + Math.sin(i*4)*radius*.18;
        const progress = 1 - remaining * (1 + .14 * (i % 5) * time);
        const [launchX, launchY] = path.launch.map(value => value === 0 || value === 1 ? value :
          value + ((i % 5) - 2) * .045);
        const pad = radius * 1.14;
        const x = rebound(launchX, targetX, pad, width-pad, path.tiles[0], progress);
        const y = rebound(launchY, targetY, pad, height-pad, path.tiles[1], progress);
        let lift = Math.abs(Math.sin(time * Math.PI * 4)) * remaining;
        let rest = [0.19, -0.24, (i % 3 - 1) * 0.12];
        if (die.d4 && model) {
          // Rock briefly around the face-down resting pose.
          const hop = Math.min(3, Math.floor((1 - Math.sqrt(1 - time)) * 4));
          const span = 7 - 2 * hop;
          const t = (time * 16 - hop * (8 - hop)) / span;
          lift = 4 * t * (1 - t) * (span / 7) ** 2;
          const rock = Math.sin(time * Math.PI * 9) * (1-time) * 0.3;
          rest = [rock, 0, 0];
        }
        const bounce = Math.max(0, Math.min(y-pad, radius * lift));
        const angles = rest.map((angle, axis) => angle + path.spin[axis] * die.spinSpeed * remaining);
        const drawn = drawDie(context, die, { x, y, radius, height: bounce, rotation: rotation(angles), color, settled: time === 1, model });
        if (drawn) tipVisible = true;
      });
      if (time < 1) request = requestAnimationFrame(frame);
      else {
        text.value = [name, String(roll.total), tipVisible ? 'd4 · read the center' : '', omitted ? '+' + omitted + ' more ' + (omitted === 1 ? 'die' : 'dice') : ''].filter(Boolean).join(' · ');
        dismiss = setTimeout(() => {
          element.hidden = true;
          if (pending.length) play(...pending.shift());
        }, pending.length ? 450 : 1450);
      }
    }
    if (duration) request = requestAnimationFrame(frame);
    else frame(started);
  }

  return { play, hide };
}
