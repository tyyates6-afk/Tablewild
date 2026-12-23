export const diceModelNames = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd10-tens', 'd10-ones'];

// Only the dice asset export profile is supported. No scene graph,
// textures, interleaving, compression or runtime glTF dependency.
export function readDie(buffer, kind = 'd4') {
  const header = new DataView(buffer);
  const length = header.getUint32(12, true);
  if (header.getUint32(0,true) !== 0x46546c67 || header.getUint32(4,true) !== 2 ||
      header.getUint32(8,true) !== buffer.byteLength || header.getUint32(24+length,true) !== 0x004e4942)
    throw Error('Invalid dice GLB');
  const model = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
  function data(id, indices = false) {
    const item = model.accessors[id];
    const view = model.bufferViews[item.bufferView];
    if (view.byteStride || item.sparse || item.componentType !== (indices ? 5123 : 5126) ||
        item.type !== (indices ? 'SCALAR' : 'VEC3')) throw Error('Unsupported dice attribute');
    const Type = indices ? Uint16Array : Float32Array;
    return new Type(buffer, 28 + length + (view.byteOffset || 0) + (item.byteOffset || 0),
      item.count * (indices ? 1 : 3));
  }
  const parts = model.meshes[0].primitives;
  if (parts.length !== 2) throw Error('Expected body and engraving');
  const extras = model.nodes[0].extras ?? {};
  function pose(key) {
    const matrix = extras[key];
    if (!Array.isArray(matrix) || matrix.length !== 9 || !matrix.every(Number.isFinite))
      throw Error('Missing dice pose ' + key);
    return [matrix.slice(0, 3), matrix.slice(3, 6), matrix.slice(6)];
  }
  let tips, faces;
  if (kind === 'd4') {
    // Keep the original tip-reading d4 asset and its calibrated poses.
    tips = [1, 2, 3, 4].map(value => pose('tip' + value));
    faces = new Map(tips.map((tip, i) => [String(i + 1), d4RestPose(tip)]));
  } else {
    const sides = Number(/^d(\d+)/.exec(kind)?.[1]);
    const glyphs = Array.from({ length: sides }, (_, i) =>
      kind === 'd10-tens' ? i + '0' : String(kind === 'd10-ones' ? i : i + 1));
    if (!glyphs.length) throw Error('Unknown die ' + kind);
    faces = new Map(glyphs.map(label => [label, pose('face_' + label)]));
  }
  const geometry = parts.map(({ attributes, indices, material }) => {
    const position = data(attributes.POSITION), normal = data(attributes.NORMAL), index = data(indices, true);
    if (!index.length || index.length % 3 || position.length !== normal.length ||
        index.some(i => i >= position.length / 3)) throw Error('Invalid dice geometry');
    const color = model.materials[material].pbrMetallicRoughness.baseColorFactor.slice(0,3);
    return { position, normal, index, color };
  });
  return { parts: geometry, tips, faces };
}

const modelScale = 0.98;

export function d4RestPose(previewPose) {
  // Undo the asset preview camera. The rolled tip is the world-up axis
  // and the three vertices of the opposite face share one ground height.
  const elevation = Math.atan2(.47, Math.hypot(1, .17));
  const cos = Math.cos(elevation), sin = Math.sin(elevation);
  // Keep a base corner near the top of the screen for all four results.
  return previewPose.map(([x, y, z]) => [-x, cos * y + sin * z, sin * y - cos * z]);
}

export function d4OverheadPose(worldPose) {
  // Screen axes lie in the board plane. World height only controls depth.
  return worldPose.map(([right, up, depth]) => [right, -depth, up]);
}

export function poseQuaternion([[xx, yx, zx], [xy, yy, zy], [xz, yz, zz]]) {
  const weights = [1 + xx - yy - zz, 1 - xx + yy - zz, 1 - xx - yy + zz, 1 + xx + yy + zz];
  const i = weights.indexOf(Math.max(...weights));
  const scale = 2 * Math.sqrt(weights[i]);
  const components = [
    [weights[0], xy + yx, xz + zx, zy - yz],
    [xy + yx, weights[1], yz + zy, xz - zx],
    [xz + zx, yz + zy, weights[2], yx - xy],
    [zy - yz, xz - zx, yx - xy, weights[3]],
  ];
  // The final component is the scalar part. The asset matrices store columns.
  return components[i].map(value => value / scale);
}

export function interpolateDiePose(start, end, progress) {
  const direction = start.reduce((sum, value, i) => sum + value * end[i], 0) < 0 ? -1 : 1;
  const q = start.map((value, i) => (1 - progress) * value + progress * direction * end[i]);
  const norm = Math.hypot(...q);
  const [x, y, z, w] = q.map(value => value / norm);
  return [
    [1 - 2 * (y*y + z*z), 2 * (x*y + z*w), 2 * (x*z - y*w)],
    [2 * (x*y - z*w), 1 - 2 * (x*x + z*z), 2 * (y*z + x*w)],
    [2 * (x*z + y*w), 2 * (y*z - x*w), 1 - 2 * (x*x + y*y)],
  ];
}

function drawContactShadow(ctx, x, y, radius, lift) {
  ctx.save();
  ctx.translate(x, y);
  const spread = 1 + lift / radius * .4;
  ctx.scale(radius * .85 * spread, radius * .85 * spread);
  const fade = 1 / (1 + lift / radius * 3);
  const shade = ctx.createRadialGradient(0, 0, .25, 0, 0, 1);
  shade.addColorStop(0, `rgba(12, 7, 19, ${.36 * fade})`);
  shade.addColorStop(.7, `rgba(12, 7, 19, ${.19 * fade})`);
  shade.addColorStop(1, 'rgba(12, 7, 19, 0)');
  ctx.fillStyle = shade;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

export function createDiceRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  function shader(type, source) {
    const stage = gl.createShader(type);
    gl.shaderSource(stage, source);
    gl.compileShader(stage);
    gl.attachShader(program, stage);
    gl.deleteShader(stage);
  }
  shader(gl.VERTEX_SHADER, `
    attribute vec3 position, normal;
    uniform mat3 pose;
    varying vec3 n, point;
    void main() {
      vec3 p = pose * position;
      gl_Position = vec4(p.xy * ${modelScale}, -p.z * 0.6, 1.0);
      n = pose * normal; point = p;
    }`);
  shader(gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying vec3 n, point;
    uniform vec4 pigment;
    uniform float opacity;
    void main() {
      vec3 v = normalize(n);
      vec3 light = normalize(vec3(-0.5,0.7,0.85));
      float diffuse = max(dot(v, light), 0.0);
      float sheen = pow(max(dot(v, normalize(light + vec3(0,0,1))), 0.0), 24.0);
      float rim = pow(1.0 - abs(v.z), 3.0);
      vec3 rgb = pigment.rgb * (0.36 + 1.15 * diffuse + 0.85 * max(v.z,0.0) + 0.32 * point.y)
               + vec3(0.11 * sheen + 0.012 * rim);
      if (pigment.a > 0.5) {
        float highlight = smoothstep(0.18, 0.42, point.z);
        rgb = pigment.rgb * (0.23 + 0.74 * abs(v.z) + 0.2 * diffuse + 0.69 * highlight);
      }
      gl_FragColor = vec4(pow(max(vec3(0.0), rgb), vec3(1.0/2.2)) * opacity, opacity);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const pose = gl.getUniformLocation(program, 'pose');
  const pigment = gl.getUniformLocation(program, 'pigment');
  const opacity = gl.getUniformLocation(program, 'opacity');
  function upload(target, data) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return buffer;
  }
  const tintCache = new Map();

  function prepare({ parts, faces }) {
    if (gl.isContextLost()) return null;
    const draws = parts.map(({ position, normal, index, color }, i) => {
      const indices = upload(gl.ELEMENT_ARRAY_BUFFER, index);
      const bind = Object.entries({ position, normal }).map(([name, data]) => {
        const location = gl.getAttribLocation(program, name);
        const buffer = upload(gl.ARRAY_BUFFER, data);
        gl.enableVertexAttribArray(location);
        return () => {
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
        };
      });
      return (palette, preview) => {
        bind.forEach(fn => fn());
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
        const base = i === 0 || preview ? palette?.body ?? parts[0].color : palette?.number ?? color;
        gl.uniform4f(pigment, ...base, preview ? 0 : i);
        gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
      };
    });
    if (gl.getError() !== gl.NO_ERROR) return null;
    const neutral = faces.values().next().value;
    const neutralRotation = poseQuaternion(neutral);
    const rotations = new Map(Array.from(faces, ([label, face]) => [label, poseQuaternion(face)]));

    function draw(ctx, label, rotate, color, x, y, radius, lift, ratio, reveal) {
      if (gl.isContextLost()) return false;
      const target = label == null ? neutral : faces.get(String(label));
      if (!target) return false;
      const resting = reveal <= 0 ? neutral : reveal >= 1 ? target
        : interpolateDiePose(neutralRotation, rotations.get(String(label)), reveal);
      const camera = d4OverheadPose(resting.map(rotate));
      if (!tintCache.has(color)) {
        if (tintCache.size >= 64) tintCache.delete(tintCache.keys().next().value);
        const rgb = [1, 3, 5].map(i => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2);
        const luminosity = rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
        tintCache.set(color, color.toLowerCase() === '#bfa5ff' ? null : {
          body: rgb.map(value => .003 + .29 * value),
          number: luminosity > .32 ? [.015, .009, .024] : [.84, .74, .63],
        });
      }
      const size = radius + lift * .2;
      const left = Math.round((x - size) * ratio);
      const bottom = canvas.height - Math.round((y + size) * ratio);
      const span = Math.max(1, Math.round(size * 2 * ratio));
      gl.viewport(left, bottom, span, span);
      gl.scissor(left, bottom, span, span);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix3fv(pose, false, camera.flat());
      gl.uniform1f(opacity, ctx.globalAlpha);
      draws.forEach(render => render(tintCache.get(color), label == null));
      drawContactShadow(ctx, x, y, radius, lift);
      return true;
    }
    return draw;
  }
  function begin() {
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
  }
  return { begin, prepare };
}

const loading = new Map();
export function loadDiceModel(name) {
  if (!diceModelNames.includes(name)) return Promise.resolve(null);
  if (loading.has(name)) return loading.get(name);
  const file = name === 'd4' ? 'd4.glb?tip=1' : name + '.glb';
  const pending = fetch(new URL('../assets/dice/' + file, import.meta.url))
    .then(response => {
      if (!response.ok) throw Error('Dice asset unavailable');
      return response.arrayBuffer();
    }).then(buffer => readDie(buffer, name)).catch(() => null);
  loading.set(name, pending);
  return pending;
}
