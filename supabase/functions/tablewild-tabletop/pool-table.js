const width = 800;
const height = 400;
const radius = 10;
const headString = width / 4;
const footSpot = { x: width * 3 / 4, y: height / 2 };
const pocketLayout = [
  ['nw', 0, 0, 'Upper left'], ['n', width / 2, 0, 'Upper middle'], ['ne', width, 0, 'Upper right'],
  ['sw', 0, height, 'Lower left'], ['s', width / 2, height, 'Lower middle'], ['se', width, height, 'Lower right'],
];

export const poolTable = {
  width, height, radius, headString, footSpot,
  pockets: pocketLayout.map(([id, x, y, label]) => ({ id, x, y, label, radius: x === width / 2 ? 20 : 22 })),
};

export function canPlacePoolCue(balls, { x, y }, zone) {
  return Number.isFinite(x) && Number.isFinite(y)
    && x >= radius && x <= width - radius && y >= radius && y <= height - radius
    && (zone !== 'head' || x < headString)
    && poolTable.pockets.every(p => Math.hypot(x - p.x, y - p.y) > p.radius)
    && balls.every(ball => ball.id === 'cue' || Math.hypot(x - ball.x, y - ball.y) >= 2 * radius);
}
