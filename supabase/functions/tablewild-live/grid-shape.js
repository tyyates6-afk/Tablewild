export const hiddenGridCellLimit = 50000;

export function gridOffset(offset, size) {
  const remainder = offset % size;
  return remainder < 0 ? remainder + size : remainder;
}

// Parameter range where the token center overlaps the expanded cell on one axis.
function axisOverlap(start, end, min, max) {
  if (start === end) return start > min && start < max ? [0, 1] : null;
  const first = (min - start) / (end - start);
  const last = (max - start) / (end - start);
  return [Math.min(first, last), Math.max(first, last)];
}

export function crossesErasedGrid(grid, token, to) {
  if (!grid?.visible || !grid.hiddenCells?.length || (token.x === to.x && token.y === to.y)) return false;
  const { size } = grid;
  const offsetX = gridOffset(grid.offsetX, size);
  const offsetY = gridOffset(grid.offsetY, size);
  // A footprint may touch the boundary of an erased square without entering it.
  const radius = token.size * size / 2 - 1e-7;
  const minX = Math.min(token.x, to.x);
  const maxX = Math.max(token.x, to.x);
  const minY = Math.min(token.y, to.y);
  const maxY = Math.max(token.y, to.y);
  for (const [col, row] of grid.hiddenCells) {
    const left = offsetX + col * size - radius;
    const right = offsetX + (col + 1) * size + radius;
    const top = offsetY + row * size - radius;
    const bottom = offsetY + (row + 1) * size + radius;
    if (maxX <= left || minX >= right || maxY <= top || minY >= bottom) continue;
    if (to.x > left && to.x < right && to.y > top && to.y < bottom) return true;
    // Allow a token already overlapping a cell to step out of that cell.
    if (token.x > left && token.x < right && token.y > top && token.y < bottom) continue;
    const overlapX = axisOverlap(token.x, to.x, left, right);
    const overlapY = axisOverlap(token.y, to.y, top, bottom);
    if (overlapX && overlapY && Math.max(0, overlapX[0], overlapY[0]) < Math.min(1, overlapX[1], overlapY[1])) return true;
  }
  return false;
}

export function parseHiddenGridCells(cells = []) {
  if (!Array.isArray(cells) || cells.length > hiddenGridCellLimit) {
    throw new Error('The grid has too many erased squares.');
  }
  const unique = new Map();
  for (const cell of cells) {
    if (!Array.isArray(cell) || cell.length !== 2 || !cell.every((value) => Number.isSafeInteger(value) && value >= -1)) {
      throw new Error('The grid contains an invalid erased square.');
    }
    unique.set(cell.join(','), cell);
  }
  return [...unique.values()];
}
