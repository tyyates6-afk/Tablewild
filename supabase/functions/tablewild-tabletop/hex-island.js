export const supplies = {
  timber: { label: 'Timber', terrain: 'Cedar stand', icon: '♠' },
  brine: { label: 'Brine', terrain: 'Salt pans', icon: '◆' },
  reeds: { label: 'Reeds', terrain: 'Reed marsh', icon: '≋' },
  stone: { label: 'Stone', terrain: 'Slate shelf', icon: '▲' },
};
export const supplyKeys = Object.keys(supplies);
export const costs = {
  route: { timber: 1, reeds: 1 },
  camp: { timber: 2, brine: 1, reeds: 1 },
  lodge: { timber: 1, brine: 1, stone: 2 },
  plan: { brine: 1, reeds: 1, stone: 1 },
};
export const plans = {
  survey: { name: 'Trail Survey', effect: 'Build one connected route for free.' },
  stores: { name: 'Supply Cache', effect: 'Take two of one supply from the depot.' },
  archive: { name: 'Island Archive', effect: 'Gain one permanent renown.' },
};
export const goal = 8;
export const fogLimit = 9;
export const tradeLimit = 4;
export const depotRate = 3;
export const requiredWaystones = 2;

const corners = [[0,-2], [1,-1], [1,1], [0,2], [-1,1], [-1,-1]];
const neighbors = [[1,0], [0,1], [-1,1], [-1,0], [0,-1], [1,-1]];
const key = (x, y) => x + ',' + y;
const adjacent = (a, b) => neighbors.some(([q,r]) => b.q === a.q + q && b.r === a.r + r);

function axialIsland(shuffle) {
  const points = [];
  const removed = new Set(['2,-2', '2,-1', '-2,2', '-2,1']);
  const capes = shuffle([[[3,-1], [-3,1]], [[2,1], [-2,-1]], [[0,3], [0,-3]]])[0];
  const rotation = shuffle([0, 1, 2, 3, 4, 5])[0];
  for (let q = -2; q <= 2; q++) {
    for (let r = -2; r <= 2; r++) {
      if ((q || r) && Math.abs(q + r) <= 2 && !removed.has(key(q, r))) points.push([q, r]);
    }
  }
  return points.concat(capes).map(([q, r]) => {
    for (let i = 0; i < rotation; i++) [q, r] = [-r, q + r];
    return { q, r };
  });
}

function spreadHighRolls(pool, placed = []) {
  if (placed.length === 4) return placed;
  for (let i = 0; i < pool.length; i++) {
    const tile = pool[i];
    const result = spreadHighRolls(pool.slice(i + 1).filter(next => !adjacent(tile, next)), [...placed, tile]);
    if (result) return result;
  }
}

export function createIsland(shuffle) {
  const spots = axialIsland(shuffle);
  const rich = spreadHighRolls(shuffle(spots));
  const richNumbers = shuffle([5, 6, 8, 9]);
  const richSupplies = shuffle(supplyKeys);
  const otherNumbers = shuffle([2, 3, 4, 4, 5, 5, 9, 9, 10, 10, 11, 12]);
  const otherSupplies = shuffle([...supplyKeys, ...supplyKeys, ...supplyKeys]);
  const vertices = {};
  const edges = {};
  const tiles = {};

  spots.forEach(({ q, r }, index) => {
    const id = 't' + (index + 1);
    const x = q * 2 + r;
    const y = r * 3;
    const i = rich.indexOf(spots[index]);
    const tile = {
      id, q, r, x, y,
      number: i >= 0 ? richNumbers[i] : otherNumbers.pop(),
      supply: i >= 0 ? richSupplies[i] : otherSupplies.pop(),
      vertices: corners.map(([dx, dy]) => key(x + dx, y + dy)),
    };
    tiles[id] = tile;
    tile.vertices.forEach((a, j) => {
      const [vx, vy] = a.split(',').map(Number);
      (vertices[a] ??= { id: a, x: vx, y: vy, tiles: [], edges: [] }).tiles.push(id);
      const b = tile.vertices[(j + 1) % 6];
      const edge = [a, b].sort().join('/');
      (edges[edge] ??= { id: edge, a, b, tiles: [] }).tiles.push(id);
    });
  });
  for (const edge of Object.values(edges)) {
    vertices[edge.a].edges.push(edge.id);
    vertices[edge.b].edges.push(edge.id);
  }
  const waystones = [Math.PI * .25, Math.PI * .75, Math.PI * 1.25, Math.PI * 1.75].map(angle => {
    const east = Math.cos(angle);
    const south = Math.sin(angle);
    return Object.values(vertices).reduce((best, v) => {
      const projection = p => p.x * Math.sqrt(3) * east + p.y * south;
      return projection(v) > projection(best) ? v : best;
    }).id;
  });
  return { tiles, edges, vertices, waystones: [...new Set(waystones)] };
}
