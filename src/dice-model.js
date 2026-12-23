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

function renderer() {
  // One shader and transparent depth buffer are shared by the entire set.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 192;
  const gl = tile.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power' });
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
      gl_FragColor = vec4(pow(rgb, vec3(1.0/2.2)), 1.0);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const pose = gl.getUniformLocation(program, 'pose');
  const pigment = gl.getUniformLocation(program, 'pigment');
  function upload(target, data) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return buffer;
  }
  const tintCache = new Map();
  let warmed = false;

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
      return (tint, neutral, bodyColor) => {
        bind.forEach(fn => fn());
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
        const base = i === 0 || neutral ? tint ?? bodyColor : color;
        gl.uniform4f(pigment, ...base, neutral ? 0 : i);
        gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
      };
    });
    if (gl.getError() !== gl.NO_ERROR) return null;
    const neutral = faces.values().next().value;

    function draw(ctx, label, rotate, color, x, y, radius, lift) {
      if (gl.isContextLost()) return false;
      const target = label == null ? neutral : faces.get(String(label));
      if (!target) return false;
      const camera = d4OverheadPose(target.map(rotate));
      if (!tintCache.has(color)) {
        if (tintCache.size >= 64) tintCache.delete(tintCache.keys().next().value);
        tintCache.set(color, color.toLowerCase() === '#bfa5ff' ? null :
          [1,3,5].map(i => 0.005 + 0.16 * (parseInt(color.slice(i,i+2),16)/255) ** 2.2));
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix3fv(pose, false, camera.flat());
      draws.forEach(draw => draw(tintCache.get(color), label == null, parts[0].color));
      drawContactShadow(ctx, x, y, radius, lift);
      // A small increase in scale conveys lift without shifting its footprint.
      const size = radius + lift * .2;
      ctx.drawImage(tile, x-size, y-size, size*2, size*2);
      return true;
    }
    // Warm shared shader execution and the WebGL-to-Canvas copy once.
    if (!warmed) {
      warmed = true;
      const preview = document.createElement('canvas');
      preview.width = preview.height = tile.width;
      const context = preview.getContext('2d');
      if (context) draw(context, null, vector => vector, '#bfa5ff', tile.width / 2, tile.height / 2, tile.width / 2, 0);
    }
    return draw;
  }
  return prepare;
}

const loading = new Map();
let prepareModel;
export function loadDiceModel(name) {
  if (!diceModelNames.includes(name) || prepareModel === null) return Promise.resolve(null);
  if (loading.has(name)) return loading.get(name);
  const file = name === 'd4' ? 'd4.glb?tip=1' : name + '.glb';
  const pending = fetch(new URL('../assets/dice/' + file, import.meta.url))
    .then(response => {
      if (!response.ok) throw Error('Dice asset unavailable');
      return response.arrayBuffer();
    }).then(buffer => readDie(buffer, name))
    .then(die => new Promise(resolve => {
      const prepare = () => {
        try {
          if (prepareModel === undefined) prepareModel = renderer();
          resolve(prepareModel?.(die) ?? null);
        }
        catch { resolve(null); }
      };
      if (window.requestIdleCallback) window.requestIdleCallback(prepare, { timeout: 1000 });
      else setTimeout(prepare, 0);
    })).catch(() => null);
  loading.set(name, pending);
  return pending;
}

export const loadD4 = () => loadDiceModel('d4');
