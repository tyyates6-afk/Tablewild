// The animation uses screen-space discs for contact. Roll values and resting
// face rotations never enter the collision calculation.
const cellSize = 128;
const lastImpact = new WeakMap();

export function confineDie(die) {
  const x = Math.max(die.minX, Math.min(die.maxX, die.x));
  const y = Math.max(die.minY, Math.min(die.maxY, die.y));
  if ((die.x - x) * die.kickX > 0) die.kickX *= -.5;
  if ((die.y - y) * die.kickY > 0) die.kickY *= -.5;
  die.offsetX += x - die.x;
  die.offsetY += y - die.y;
  die.x = x;
  die.y = y;
}

function collide(a, b, now) {
  if (a.fixed && b.fixed) return;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const overlap = a.contact + b.contact - distance;
  if (overlap <= 0) return;

  const nx = distance > .001 ? dx / distance : 1;
  const ny = distance > .001 ? dy / distance : 0;
  const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  const mass = Number(!a.fixed) + Number(!b.fixed);
  // Correct overlaps every step, but avoid repeated kicks during one impact.
  let impulse = 0;
  if (relative < -.1 && now - (lastImpact.get(a)?.get(b) ?? -Infinity) >= 42) {
    impulse = Math.min(12, -1.45 * relative / mass);
    for (const [die, other] of [[a, b], [b, a]]) {
      if (!lastImpact.has(die)) lastImpact.set(die, new WeakMap());
      lastImpact.get(die).set(other, now);
    }
  }
  const shift = (overlap + .1) / mass;

  if (!a.fixed) deflect(a, -nx, -ny, shift, impulse);
  if (!b.fixed) deflect(b, nx, ny, shift, impulse);
}

function deflect(die, nx, ny, shift, impulse) {
  const dx = nx * shift, dy = ny * shift;
  die.x += dx;
  die.y += dy;
  die.offsetX += dx;
  die.offsetY += dy;
  die.kickX += nx * impulse;
  die.kickY += ny * impulse;
  die.vx += nx * impulse;
  die.vy += ny * impulse;
  die.tumbleX += ny * impulse * .043;
  die.tumbleY -= nx * impulse * .043;
  confineDie(die);
}

export function resolveDiceContacts(dice, now = 0) {
  if (dice.length < 2) return;
  const cells = new Map();
  for (const die of dice) {
    const column = Math.floor(die.x / cellSize);
    const row = Math.floor(die.y / cellSize);
    for (let y = row - 1; y <= row + 1; y++) {
      for (let x = column - 1; x <= column + 1; x++) {
        const neighbors = cells.get(x + ',' + y);
        if (neighbors) for (const other of neighbors) collide(other, die, now);
      }
    }
    const key = Math.floor(die.x / cellSize) + ',' + Math.floor(die.y / cellSize);
    const bucket = cells.get(key);
    if (bucket) bucket.push(die);
    else cells.set(key, [die]);
  }
}
