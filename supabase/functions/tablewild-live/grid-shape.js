export const hiddenGridCellLimit = 50000;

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
