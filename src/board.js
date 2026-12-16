import { gridOffset, hiddenGridCellLimit } from '../supabase/functions/tablewild-live/grid-shape.js';
import { tokenHealth } from '../supabase/functions/tablewild-live/combat-data.js';
import { createVisionRenderer } from './vision.js';

const MIN_SCALE = 0.05;
const MAX_SCALE = 6;
const DRAG_THRESHOLD = 4;
const MIN_GRID_SPACING = 5;
const ARROW_DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const GRID_CORNERS = {
  nw: { x: -1, y: -1, label: 'top left' },
  ne: { x: 1, y: -1, label: 'top right' },
  sw: { x: -1, y: 1, label: 'bottom left' },
  se: { x: 1, y: 1, label: 'bottom right' },
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function snapToAxis(value, origin, cellSize, min = -Infinity, max = Infinity) {
  const firstCell = Math.ceil((min - origin) / cellSize);
  const lastCell = Math.floor((max - origin) / cellSize);

  if (firstCell > lastCell) return clamp(value, min, max);

  const cell = clamp(Math.round((value - origin) / cellSize), firstCell, lastCell);
  return origin + cell * cellSize;
}

function isBoardControl(target) {
  return target instanceof Element && Boolean(target.closest(
    '[data-board-ui], button:not(.board-token), input, label, select, textarea, a',
  ));
}

function gridCellOrigin(value, offset, size) {
  return offset + Math.floor((value - offset) / size) * size;
}

function walkGridCells(from, to, visit) {
  let [x, y] = from;
  const [endX, endY] = to;
  const dx = Math.abs(endX - x);
  const dy = -Math.abs(endY - y);
  const stepX = x < endX ? 1 : -1;
  const stepY = y < endY ? 1 : -1;
  let error = dx + dy;
  for (;;) {
    visit(x, y);
    if (x === endX && y === endY) return;
    const doubled = error * 2;
    if (doubled >= dy) {
      error += dy;
      x += stepX;
    }
    if (doubled <= dx) {
      error += dx;
      y += stepY;
    }
  }
}

function gridHandleAxis(start, size, viewportSize) {
  const inset = Math.min(20, viewportSize / 4);
  const gap = Math.min(20, (viewportSize - inset * 2) / 2);
  const center = clamp(start + size / 2, inset + gap, viewportSize - inset - gap);
  return [
    clamp(start, inset, center - gap),
    center,
    clamp(start + size, center + gap, viewportSize - inset),
  ];
}

function gridOffsetNear(boundary, offset, size) {
  return boundary - Math.round((boundary - offset) / size) * size;
}

function createGridEditor({ layer, onAdjust, getFrame, getPoint, canStart }) {
  let cell;
  let gesture;
  const outline = document.createElement('div');
  outline.className = 'grid-edit-cell';
  outline.setAttribute('aria-hidden', 'true');
  const moveHandle = makeHandle();
  const resizeHandles = new Map(Object.entries(GRID_CORNERS).map(([name, corner]) => [name, makeHandle(corner, name)]));
  layer.append(outline, moveHandle, ...resizeHandles.values());

  function place(element, x, y) {
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
  }

  function render() {
    const { active, grid, map, scale, x, y, width, height } = getFrame();
    layer.hidden = !active || !grid || !width || !height;
    if (layer.hidden) return;

    const { size, offsetX, offsetY } = grid;
    const left = clamp(-x / scale, 0, map.width);
    const right = clamp((width - x) / scale, 0, map.width);
    const top = clamp(-y / scale, 0, map.height);
    const bottom = clamp((height - y) / scale, 0, map.height);

    if (!gesture) {
      const pinned = {
        x: gridCellOrigin((cell?.x ?? NaN) + size / 2, offsetX, size),
        y: gridCellOrigin((cell?.y ?? NaN) + size / 2, offsetY, size),
      };
      const centerX = pinned.x + size / 2;
      const centerY = pinned.y + size / 2;
      cell = centerX >= left && centerX <= right && centerY >= top && centerY <= bottom
        ? pinned
        : { x: gridCellOrigin((left + right) / 2, offsetX, size), y: gridCellOrigin((top + bottom) / 2, offsetY, size) };
    }

    const screenX = x + cell.x * scale;
    const screenY = y + cell.y * scale;
    const screenSize = size * scale;
    place(outline, screenX, screenY);
    outline.style.width = `${screenSize}px`;
    outline.style.height = `${screenSize}px`;

    // Keep targets usable even when the square is smaller than a hit target or extends beyond the view.
    const handleX = gridHandleAxis(screenX, screenSize, width);
    const handleY = gridHandleAxis(screenY, screenSize, height);
    place(moveHandle, handleX[1], handleY[1]);
    for (const [name, button] of resizeHandles) {
      const { x: horizontal, y: vertical } = GRID_CORNERS[name];
      place(button, handleX[horizontal + 1], handleY[vertical + 1]);
    }
  }

  function adjust(start, dx, dy) {
    const { grid, origin, corner } = start;
    let patch = { size: grid.size, offsetX: grid.offsetX + dx, offsetY: grid.offsetY + dy };
    if (corner) {
      const size = clamp(grid.size + (corner.x * dx + corner.y * dy) / 2, 8, 512);
      const delta = grid.size - size;
      cell = { x: origin.x + (corner.x < 0 ? delta : 0), y: origin.y + (corner.y < 0 ? delta : 0) };
      patch = { size, offsetX: gridOffsetNear(cell.x, grid.offsetX, size), offsetY: gridOffsetNear(cell.y, grid.offsetY, size) };
    } else {
      cell = { x: origin.x + dx, y: origin.y + dy };
    }
    onAdjust(patch);
  }

  function finish(revert = false) {
    if (!gesture) return;
    const { button, pointerId, origin, grid, moved } = gesture;
    gesture = undefined;
    delete layer.dataset.gridEditDragging;
    if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
    if (revert && moved) {
      cell = origin;
      const { size, offsetX, offsetY } = grid;
      onAdjust({ size, offsetX, offsetY });
    }
    render();
  }

  function updatePointer(event) {
    if (gesture?.pointerId !== event.pointerId) return;
    const point = getPoint(event);
    const dx = point.x - gesture.start.x;
    const dy = point.y - gesture.start.y;
    gesture.moved ||= Math.hypot(dx, dy) * getFrame().scale >= 2;
    if (gesture.moved) adjust(gesture, dx, dy);
  }

  function makeHandle(corner, name) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = corner ? 'grid-edit-resize' : 'grid-edit-move';
    if (corner) button.dataset.corner = name;
    button.setAttribute('aria-label', corner ? `Resize grid from ${corner.label} corner` : 'Move grid');
    button.addEventListener('pointerdown', (event) => {
      const { grid } = getFrame();
      if (event.button !== 0 || gesture || layer.hidden || !canStart()) return;
      event.preventDefault();
      gesture = { button, pointerId: event.pointerId, start: getPoint(event), grid: { ...grid }, origin: { ...cell }, corner };
      layer.dataset.gridEditDragging = name ?? 'move';
      button.focus({ preventScroll: true });
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener('lostpointercapture', (event) => {
      if (gesture?.button === button && gesture.pointerId === event.pointerId && !button.hasPointerCapture(event.pointerId)) {
        finish(true);
      }
    });
    button.addEventListener('keydown', (event) => {
      const direction = ARROW_DIRECTIONS[event.key];
      if (!Array.isArray(direction) || event.ctrlKey || event.metaKey || event.altKey || gesture) return;
      event.preventDefault();
      const { grid } = getFrame();
      const step = (event.shiftKey ? 10 : 1) * (corner ? 2 : 1);
      adjust({ grid, origin: { ...cell }, corner }, direction[0] * step, direction[1] * step);
    });
    return button;
  }

  // Follow the gesture even when the moving handle leaves the pointer's hit target.
  window.addEventListener('pointermove', updatePointer, true);
  window.addEventListener('pointerup', (event) => {
    if (gesture?.pointerId !== event.pointerId) return;
    updatePointer(event);
    finish();
  }, true);
  window.addEventListener('pointercancel', (event) => {
    if (gesture?.pointerId === event.pointerId) finish(true);
  }, true);
  window.addEventListener('blur', () => finish(true));

  return {
    render,
    isDragging: () => Boolean(gesture),
    reset() {
      finish();
      cell = undefined;
    },
  };
}

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function samePoint(first, second) {
  return first.x === second.x && first.y === second.y;
}

function routeLength(points) {
  let distance = 0;
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    const previous = points[index - 1];
    distance += Math.hypot(point.x - previous.x, point.y - previous.y);
  }
  return distance;
}

function circlePath(radius) {
  const diameter = radius * 2;
  return `M ${-radius} 0 a ${radius} ${radius} 0 1 0 ${diameter} 0 a ${radius} ${radius} 0 1 0 ${-diameter} 0 Z`;
}

function rulerGeometry(shape, dx, dy, pixelsPerUnit, widthUnits, unit) {
  const distance = Math.hypot(dx, dy);
  const length = number.format(distance / pixelsPerUnit);
  const angle = Math.atan2(dy, dx) * 180 / Math.PI;

  switch (shape) {
    case 'circle':
      return { path: circlePath(distance), label: `${length} ${unit} radius` };
    case 'cone': {
      // The cone is as wide as it is long at its far edge.
      const half = distance / 2;
      return { path: `M 0 0 L ${distance} ${-half} V ${half} Z`, angle, label: `${length} ${unit} cone` };
    }
    case 'square': {
      const half = distance / 2;
      return { path: `M 0 ${-half} H ${distance} V ${half} H 0 Z`, angle, label: `${length} ${unit} square` };
    }
    case 'rectangle': {
      const width = number.format(Math.abs(dx) / pixelsPerUnit);
      const height = number.format(Math.abs(dy) / pixelsPerUnit);
      return { path: `M 0 0 H ${dx} V ${dy} H 0 Z`, label: `${width} × ${height} ${unit}` };
    }
    case 'beam': {
      const half = widthUnits * pixelsPerUnit / 2;
      return { path: `M 0 ${-half} H ${distance} V ${half} H 0 Z`, angle, label: `${length} × ${number.format(widthUnits)} ${unit}` };
    }
    case 'ring': {
      const innerRadius = distance - widthUnits * pixelsPerUnit;
      const path = innerRadius > 0 ? `${circlePath(distance)} ${circlePath(innerRadius)}` : circlePath(distance);
      return { path, label: `${length} ${unit} outer radius` };
    }
    default:
      return { path: '', label: `${length} ${unit}` };
  }
}

function createRuler({ layer, distanceLabel, status }) {
  const group = layer.querySelector('#ruler-template');
  const outline = layer.querySelector('#ruler-shape');
  const guide = layer.querySelector('#ruler-guide');
  const endpoint = layer.querySelector('#ruler-end');

  function draw(points, gridSize, options, view, sceneScale = { distance: 5, unit: 'ft' }) {
    const isRoute = options.shape === 'route';
    const visible = points?.length > 0 && (isRoute || !samePoint(points[0], points.at(-1)));
    layer.toggleAttribute('hidden', !visible);
    distanceLabel.hidden = !visible;
    if (!visible) return '';

    const { x, y, scale, width, height } = view;
    const start = points[0];
    const end = points.at(-1);
    const startX = x + start.x * scale;
    const startY = y + start.y * scale;
    const dx = (end.x - start.x) * scale;
    const dy = (end.y - start.y) * scale;
    const { distance, unit } = sceneScale;
    const { path, angle, label } = isRoute
      ? { path: '', label: `${number.format(routeLength(points) / gridSize * distance)} ${unit} total` }
      : rulerGeometry(options.shape, dx, dy, gridSize * scale / distance, options.width, unit);
    group.setAttribute('transform', `translate(${startX} ${startY})`);
    outline.setAttribute('d', path);
    if (angle === undefined) outline.removeAttribute('transform');
    else outline.setAttribute('transform', `rotate(${angle})`);
    const segments = points.slice(1).map((point) => `L ${(point.x - start.x) * scale} ${(point.y - start.y) * scale}`);
    guide.setAttribute('d', ['M 0 0', ...segments].join(' '));
    guide.classList.toggle('is-area-guide', Boolean(path));
    guide.classList.toggle('is-route', isRoute);
    endpoint.setAttribute('cx', dx);
    endpoint.setAttribute('cy', dy);

    if (distanceLabel.textContent !== label) distanceLabel.textContent = label;
    const labelWidth = distanceLabel.offsetWidth;
    const labelHeight = distanceLabel.offsetHeight;
    const labelX = Math.max(4, Math.min(startX + dx - labelWidth / 2, width - labelWidth - 4));
    const labelY = Math.max(4, Math.min(startY + dy + 12, height - labelHeight - 4));
    distanceLabel.style.left = `${labelX}px`;
    distanceLabel.style.top = `${labelY}px`;
    return label;
  }

  return { draw, announce: (label) => { status.textContent = label; } };
}

export function createBoard({
  viewport, world, mapLayer, mapImage, gridLayer, tokenLayer, alignmentLayer,
  gridEditLayer, gridBrushCell, rulerElements, visionCover, visionEditor, onVisionGesture, onMapOverlay, onMapClick,
  onGridAdjust, onGridPaint, onTokenMove, onSelect, onOpenToken, onAlignPoint, onZoom, onPointer, onPing,
}) {
  let state;
  let renderedMap;
  let renderedSceneId;
  let mode = 'select';
  let action;
  let measurement;
  let rulerOptions = { shape: 'line', width: 5, snap: false };
  let scale = 1;
  let fitView = true;
  let minimumScale = MIN_SCALE;
  let viewX = 0;
  let viewY = 0;
  let viewportWidth = 0;
  let viewportHeight = 0;
  let gridBrush = 'erase';
  let gridCursor;
  let renderedGridMask;
  const emptyGridMask = [];
  const tokenElements = new Map();
  const touchPointers = new Map();
  const majorGridLines = gridLayer.querySelector('#grid-major-lines');
  const minorGridLines = gridLayer.querySelector('#grid-minor-lines');
  const gridLines = gridLayer.querySelector('#grid-lines');
  const gridErasedCells = gridLayer.querySelector('#grid-erased-cells');
  const visionRenderer = visionCover && visionEditor ? createVisionRenderer(visionCover, visionEditor) : null;
  const ruler = rulerElements && createRuler(rulerElements);
  const gridEditor = gridEditLayer && onGridAdjust ? createGridEditor({
    layer: gridEditLayer,
    onAdjust: onGridAdjust,
    getFrame: () => ({
      active: mode === 'grid-edit', grid: state?.grid, map: state?.map,
      scale, x: viewX, y: viewY, width: viewportWidth, height: viewportHeight,
    }),
    getPoint: (event) => mapPoint(localPoint(event)),
    canStart: () => !action,
  }) : null;

  function localPoint(event) {
    const rect = viewport.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function mapPoint(point) {
    return { x: (point.x - viewX) / scale, y: (point.y - viewY) / scale };
  }

  function nearMap(point) {
    return point.x >= 0 && point.x <= state.map.width && point.y >= 0 && point.y <= state.map.height;
  }

  function boundedMapPoint(point) {
    const { x, y } = mapPoint(point);
    return { x: clamp(x, 0, state.map.width), y: clamp(y, 0, state.map.height) };
  }

  function drawVision() {
    const sketch = action?.type === 'vision' && action.moved ? { ...action.sketch, tool: state.visionFrame?.tool } : null;
    const camera = { x: viewX, y: viewY, scale, width: viewportWidth, height: viewportHeight };
    visionRenderer?.draw(state.visionFrame, state.map, camera, sketch);
    onMapOverlay?.(camera, sketch);
  }

  function cellAtMapPoint(point) {
    const { grid, map } = state;
    const size = grid.size;
    const x = clamp(point.x, 0, map.width - 0.000001);
    const y = clamp(point.y, 0, map.height - 0.000001);
    return [
      Math.floor((x - gridOffset(grid.offsetX, size)) / size),
      Math.floor((y - gridOffset(grid.offsetY, size)) / size),
    ];
  }

  function drawGridCursor() {
    gridBrushCell.hidden = mode !== 'grid-shape' || !gridCursor;
    if (gridBrushCell.hidden) return;
    const { grid, map } = state;
    const x = gridOffset(grid.offsetX, grid.size) + gridCursor[0] * grid.size;
    const y = gridOffset(grid.offsetY, grid.size) + gridCursor[1] * grid.size;
    const left = Math.max(0, x);
    const top = Math.max(0, y);
    gridBrushCell.style.left = `${viewX + left * scale}px`;
    gridBrushCell.style.top = `${viewY + top * scale}px`;
    gridBrushCell.style.width = `${(Math.min(x + grid.size, map.width) - left) * scale}px`;
    gridBrushCell.style.height = `${(Math.min(y + grid.size, map.height) - top) * scale}px`;
  }

  function setGridBrush(brush) {
    gridBrush = brush;
    viewport.dataset.gridBrush = brush;
  }

  function newGridStroke(pointerId) {
    const cells = new Map((state.grid.hiddenCells ?? []).map((cell) => [cell.join(','), cell]));
    return { type: 'grid-shape', pointerId, cells, brush: gridBrush };
  }

  function paintGridStroke(stroke, cell) {
    let changed = false;
    walkGridCells(stroke.lastCell ?? cell, cell, (x, y) => {
      const key = `${x},${y}`;
      if (stroke.brush === 'restore') {
        if (stroke.cells.delete(key)) changed = true;
      } else if (!stroke.cells.has(key)) {
        if (stroke.cells.size >= hiddenGridCellLimit) {
          stroke.limit = true;
          return;
        }
        stroke.cells.set(key, [x, y]);
        changed = true;
      }
    });
    stroke.lastCell = cell;
    if (changed) stroke.preview = [...stroke.cells.values()];
    return changed;
  }

  function paintGridPointer(point) {
    const position = mapPoint(point);
    const inside = nearMap(position);
    gridCursor = inside ? cellAtMapPoint(position) : undefined;
    if (action?.type === 'grid-shape') {
      const cell = gridCursor ?? (action.lastCell && cellAtMapPoint(position));
      if (cell && paintGridStroke(action, cell)) drawGrid();
      if (!inside) action.lastCell = undefined;
    }
    drawGridCursor();
  }

  function rulerPoint(point, origin = false) {
    const position = mapPoint(point);
    if (!rulerOptions.snap) return position;

    const { grid, map } = state;
    const step = grid.size / 2;
    if (origin) {
      return {
        x: snapToAxis(position.x, grid.offsetX, step, 0, map.width),
        y: snapToAxis(position.y, grid.offsetY, step, 0, map.height),
      };
    }
    return {
      x: snapToAxis(position.x, grid.offsetX, step),
      y: snapToAxis(position.y, grid.offsetY, step),
    };
  }

  function drawMeasurement() {
    const preview = action?.type === 'ruler' && action.moved ? action.measurement : measurement;
    return ruler?.draw(preview, state.grid.size, rulerOptions, {
      x: viewX, y: viewY, scale, width: viewportWidth, height: viewportHeight,
    }, state.sceneScale);
  }

  function clearMeasurement() {
    measurement = undefined;
    if (action?.type === 'ruler' || action?.placeWaypoint) clearAction();
    drawMeasurement();
    ruler?.announce('');
  }

  function addRoutePoint(point) {
    const waypoint = rulerPoint(point, true);
    const previous = measurement?.at(-1);
    if (previous && samePoint(previous, waypoint)) return;

    measurement ??= [];
    measurement.push(waypoint);
    ruler?.announce(drawMeasurement());
  }

  function undoRoutePoint() {
    if (rulerOptions.shape !== 'route' || !measurement?.length) return;
    measurement.pop();
    ruler?.announce(drawMeasurement());
  }

  function setRulerOptions(options) {
    const shapeChanged = options.shape !== rulerOptions.shape;
    rulerOptions = options;
    if (shapeChanged) clearMeasurement();
    else if (measurement) ruler?.announce(drawMeasurement());
  }

  function drawGridMask(grid) {
    const cells = (action?.type === 'grid-shape' && action.preview) || grid.hiddenCells || emptyGridMask;
    const { size } = grid;
    const x = gridOffset(grid.offsetX, size);
    const y = gridOffset(grid.offsetY, size);
    if (renderedGridMask?.cells !== cells || renderedGridMask.size !== size || renderedGridMask.x !== x || renderedGridMask.y !== y) {
      const path = cells.map(([col, row]) => `M ${x + col * size} ${y + row * size} h ${size} v ${size} h ${-size} Z`).join(' ');
      gridErasedCells.setAttribute('d', path);
      if (cells.length) gridLines.setAttribute('mask', 'url(#grid-shape-mask)');
      else gridLines.removeAttribute('mask');
      renderedGridMask = { cells, size, x, y };
    }
    if (cells.length) gridErasedCells.setAttribute('transform', `translate(${viewX} ${viewY}) scale(${scale})`);
  }

  function drawGrid() {
    const { grid, map } = state;
    gridLayer.toggleAttribute('hidden', !grid.visible);
    if (!grid.visible) return;

    const cell = grid.size * scale;
    const skip = 2 ** Math.max(0, Math.ceil(Math.log2(MIN_GRID_SPACING / cell)));
    const step = cell * skip;
    const left = Math.max(0, viewX);
    const top = Math.max(0, viewY);
    const right = Math.min(viewportWidth, viewX + map.width * scale);
    const bottom = Math.min(viewportHeight, viewY + map.height * scale);
    const paths = ['', ''];

    function addLines(min, max, origin, segment) {
      const first = Math.ceil((min - origin) / step);
      const last = Math.floor((max - origin) / step);
      for (let index = first; index <= last; index++) {
        paths[Math.abs(index % 2)] += segment(origin + index * step);
      }
    }

    if (left < right && top < bottom) {
      addLines(left, right, viewX + grid.offsetX * scale, (x) => `M ${x} ${top} V ${bottom} `);
      addLines(top, bottom, viewY + grid.offsetY * scale, (y) => `M ${left} ${y} H ${right} `);
    }

    // Fade alternate lines before dropping them, while both sets stay on the same map grid.
    majorGridLines.setAttribute('d', paths[0]);
    minorGridLines.setAttribute('d', paths[1]);
    minorGridLines.style.opacity = clamp(step / MIN_GRID_SPACING - 1, 0, 1);
    gridLayer.style.opacity = grid.opacity;
    drawGridMask(grid);
  }

  function drawView() {
    const transform = `translate(${viewX}px, ${viewY}px) scale(${scale})`;
    mapLayer.style.transform = transform;
    world.style.transform = transform;
    world.style.setProperty('--board-scale', scale);
    drawGrid();
    drawGridCursor();
    gridEditor?.render();
    drawMeasurement();
    drawVision();
  }

  function constrainView() {
    const width = state.map.width * scale;
    const height = state.map.height * scale;
    const marginX = Math.min(60, width / 2, viewportWidth / 2);
    const marginY = Math.min(60, height / 2, viewportHeight / 2);
    viewX = clamp(viewX, marginX - width, viewportWidth - marginX);
    viewY = clamp(viewY, marginY - height, viewportHeight - marginY);
  }

  function fittedScale(width, height) {
    if (!state?.map?.width || !state?.map?.height || !width || !height) return 0;
    const padding = Math.min(64, width * 0.11, height * 0.11);
    return Math.min(
      (width - padding * 2) / state.map.width,
      (height - padding * 2) / state.map.height,
      MAX_SCALE,
    );
  }

  function fit() {
    if (!state || !viewport.clientWidth || !viewport.clientHeight) return;

    fitView = true;
    viewportWidth = viewport.clientWidth;
    viewportHeight = viewport.clientHeight;
    scale = fittedScale(viewportWidth, viewportHeight);
    minimumScale = Math.min(MIN_SCALE, scale);
    viewX = (viewportWidth - state.map.width * scale) / 2;
    viewY = (viewportHeight - state.map.height * scale) / 2;
    drawView();
    onZoom?.(scale);
  }

  function applyZoom(nextScale, anchor, mapAnchor = mapPoint(anchor)) {
    fitView = false;
    scale = clamp(nextScale, minimumScale, MAX_SCALE);
    viewX = anchor.x - mapAnchor.x * scale;
    viewY = anchor.y - mapAnchor.y * scale;
    constrainView();
    drawView();
    onZoom?.(scale);
  }

  function zoomBy(factor) {
    if (!state) return;
    applyZoom(scale * factor, { x: viewportWidth / 2, y: viewportHeight / 2 });
  }

  function centerOn(x, y) {
    if (!state) return;
    fitView = false;
    viewX = viewportWidth / 2 - x * scale;
    viewY = viewportHeight / 2 - y * scale;
    constrainView();
    drawView();
  }

  // Zoom is relative to the local fit scale so saved views transfer across
  // different viewport sizes while preserving the same framing intent.
  function captureView() {
    const baseScale = fittedScale(viewportWidth, viewportHeight);
    if (!state || !baseScale || !scale) return null;
    const focus = mapPoint({ x: viewportWidth / 2, y: viewportHeight / 2 });
    return {
      x: clamp(focus.x / state.map.width, 0, 1),
      y: clamp(focus.y / state.map.height, 0, 1),
      zoom: clamp(scale / baseScale, Number.EPSILON, 10000),
    };
  }

  function applyView(view) {
    if (!state || !view || !viewportWidth || !viewportHeight) return false;
    const x = Number(view.x);
    const y = Number(view.y);
    const zoom = Number(view.zoom);
    const baseScale = fittedScale(viewportWidth, viewportHeight);
    if (![x, y, zoom, baseScale].every(Number.isFinite) || zoom <= 0 || !baseScale) return false;
    fitView = false;
    minimumScale = Math.min(MIN_SCALE, baseScale);
    scale = clamp(baseScale * clamp(zoom, Number.EPSILON, 10000), minimumScale, MAX_SCALE);
    viewX = viewportWidth / 2 - clamp(x, 0, 1) * state.map.width * scale;
    viewY = viewportHeight / 2 - clamp(y, 0, 1) * state.map.height * scale;
    constrainView();
    drawView();
    onZoom?.(scale);
    return true;
  }

  function boundedTokenPoint(token, x, y, { grid, map } = state) {
    const radius = token.size * grid.size / 2;
    const minX = Math.min(radius, map.width / 2);
    const minY = Math.min(radius, map.height / 2);
    const maxX = map.width - minX;
    const maxY = map.height - minY;

    if (!grid.snap) return { x: clamp(x, minX, maxX), y: clamp(y, minY, maxY) };

    return {
      x: snapToAxis(x, grid.offsetX + radius, grid.size, minX, maxX),
      y: snapToAxis(y, grid.offsetY + radius, grid.size, minY, maxY),
    };
  }

  function positionToken(element, x, y) {
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
  }

  function findMovableToken(id) {
    return state.tokens.find((token) => token.id === id && token.movable !== false);
  }

  function createTokenElement(id) {
    const element = document.createElement('button');
    const aura = document.createElement('span');
    const art = document.createElement('span');
    const label = document.createElement('span');
    const health = document.createElement('span');
    const temporaryHealth = document.createElement('span');
    const conditions = document.createElement('span');
    const initiative = document.createElement('span');
    element.type = 'button';
    element.className = 'board-token';
    element.dataset.tokenId = id;
    aura.className = 'board-token-aura';
    aura.setAttribute('aria-hidden', 'true');
    art.className = 'board-token-art';
    label.className = 'board-token-label';
    art.setAttribute('aria-hidden', 'true');
    label.setAttribute('aria-hidden', 'true');
    health.className = 'board-token-hp';
    temporaryHealth.className = 'board-token-temp-hp';
    temporaryHealth.setAttribute('aria-hidden', 'true');
    conditions.className = 'board-token-conditions';
    conditions.setAttribute('aria-hidden', 'true');
    initiative.className = 'board-token-initiative';
    initiative.setAttribute('aria-hidden', 'true');
    health.setAttribute('aria-hidden', 'true');
    health.append(document.createElement('span'));
    element.append(aura, art, label, temporaryHealth, health, conditions, initiative);
    element.addEventListener('click', (event) => {
      if (event.detail === 0 && mode === 'select') onSelect?.(id);
    });
    element.addEventListener('dblclick', (event) => {
      if (mode === 'select' && event.pointerType !== 'touch' && !event.sourceCapabilities?.firesTouchEvents) onOpenToken?.(id);
    });
    element.addEventListener('keydown', (event) => {
      if (mode !== 'select' || event.ctrlKey || event.metaKey || event.altKey) return;
      const direction = ARROW_DIRECTIONS[event.key];
      if (!Array.isArray(direction)) return;
      event.preventDefault();
      if (!findMovableToken(id)) return;
      onSelect?.(id);
      const token = findMovableToken(id);
      if (!token) return;

      const step = (state.grid.snap ? state.grid.size : state.grid.size / 4) * (event.shiftKey ? 4 : 1);
      const next = boundedTokenPoint(token, token.x + direction[0] * step, token.y + direction[1] * step);
      onTokenMove?.(id, next.x, next.y);
    });
    return { element, aura, art, label, health, temporaryHealth, conditions, initiative, image: null };
  }

  function renderToken(token) {
    let node = tokenElements.get(token.id);
    if (!node) {
      node = createTokenElement(token.id);
      tokenElements.set(token.id, node);
      tokenLayer.append(node.element);
    }

    const { element, aura, art, label, health, temporaryHealth, conditions, initiative } = node;
    const isSelected = token.id === state.selectedTokenId;
    const isLocked = token.movable === false;
    const isDragging = action?.type === 'token' && action.id === token.id && action.moved;
    element.classList.toggle('is-selected', isSelected);
    element.classList.toggle('is-locked', isLocked);
    element.classList.toggle('is-dragging', Boolean(isDragging));
    element.style.setProperty('--token-size', `${token.size * state.grid.size}px`);
    element.style.setProperty('--token-color', token.color || '#529d8a');
    art.style.transform = `rotate(${token.rotation ?? 0}deg) scale(${token.flipX ? -1 : 1}, ${token.flipY ? -1 : 1})`;
    aura.hidden = !token.aura;
    if (token.aura) {
      aura.style.setProperty('--token-aura-size', `${2 * token.aura.radius * state.grid.size}px`);
      aura.style.setProperty('--token-aura-color', token.aura.color);
    }
    const character = state.characters?.find(({ id }) => id === token.characterId);
    const { hp, maxHp, tempHp } = tokenHealth(token, character);
    const hpParts = [maxHp ? `${hp}/${maxHp} HP` : '', tempHp ? `${tempHp} temporary HP` : ''].filter(Boolean);
    const hpText = hpParts.length ? ` (${hpParts.join(', ')})` : '';
    health.hidden = !maxHp;
    if (maxHp) health.style.setProperty('--hp-percent', `${100 * hp / maxHp}%`);
    temporaryHealth.hidden = !tempHp;
    temporaryHealth.textContent = tempHp ? `+${tempHp}` : '';
    const tracked = Array.isArray(token.conditions) ? token.conditions.filter((item) => item && typeof item.name === 'string').slice(0, 8) : [];
    conditions.replaceChildren(...tracked.map((item) => {
      const badge = document.createElement('span');
      badge.className = 'board-token-condition';
      badge.textContent = item.name.slice(0, 24) + (item.stacks > 1 ? ` ×${item.stacks}` : '');
      return badge;
    }));
    initiative.hidden = !Number.isInteger(token.initiative);
    initiative.textContent = Number.isInteger(token.initiative) ? String(token.initiative) : '';
    const conditionText = tracked.map((item) => item.name + (item.stacks > 1 ? ` ×${item.stacks}` : '')
      + (Number.isInteger(item.roundsRemaining) ? ` (${item.roundsRemaining}r)` : '')).join(', ');
    element.setAttribute('aria-label', token.name + hpText + (conditionText ? `; ${conditionText}` : ''));
    element.setAttribute('aria-pressed', String(isSelected));
    if (isLocked) element.setAttribute('aria-description', 'Movement locked');
    else element.removeAttribute('aria-description');
    element.title = token.name + hpText + (conditionText ? `; Conditions: ${conditionText}` : '') + (isLocked ? ' (movement locked)' : '');
    element.tabIndex = mode === 'select' ? 0 : -1;
    if (label.textContent !== token.name) label.textContent = token.name;

    if (token.image) {
      if (!node.image) {
        node.image = document.createElement('img');
        node.image.alt = '';
        node.image.draggable = false;
        art.replaceChildren(node.image);
      }
      if (node.image.getAttribute('src') !== token.image) node.image.src = token.image;
    } else {
      node.image = null;
      const initials = token.name.trim().split(/\s+/u).slice(0, 2).map((word) => Array.from(word)[0]).join('');
      const badge = token.personalPortraitMode === 'neutral' ? '●' : initials.toUpperCase() || '?';
      if (art.textContent !== badge) art.textContent = badge;
    }

    const point = isDragging ? action.preview : token;
    positionToken(element, point.x, point.y);
  }

  function render(nextState) {
    const previousGrid = state?.grid;
    state = nextState;
    const { map, tokens, alignmentPoints } = state;
    const mapChanged = renderedMap?.url !== map.url || renderedMap?.width !== map.width || renderedMap?.height !== map.height;
    if (mapChanged || renderedSceneId !== state.sceneId || previousGrid?.size !== state.grid.size
      || previousGrid?.offsetX !== state.grid.offsetX || previousGrid?.offsetY !== state.grid.offsetY) {
      gridCursor = undefined;
      if (action?.type === 'grid-shape') clearAction();
    }
    if (mapChanged || renderedMap?.version !== map.version || renderedSceneId !== state.sceneId) clearMeasurement();
    renderedMap = map;
    renderedSceneId = state.sceneId;
    mapLayer.style.width = `${map.width}px`;
    mapLayer.style.height = `${map.height}px`;
    world.style.width = `${map.width}px`;
    world.style.height = `${map.height}px`;

    if (mapImage.getAttribute('src') !== map.url) {
      if (map.url) mapImage.src = map.url;
      else mapImage.removeAttribute('src');
    }
    mapImage.hidden = !map.url;
    mapImage.draggable = false;

    if (action?.type === 'token' && (mapChanged || !findMovableToken(action.id))) clearAction();
    const tokenIds = new Set(tokens.map((token) => token.id));
    for (const [id, node] of tokenElements) {
      if (!tokenIds.has(id)) {
        node.element.remove();
        tokenElements.delete(id);
      }
    }
    for (const token of tokens) renderToken(token);

    alignmentLayer.replaceChildren(...(alignmentPoints || []).map((point, index) => {
      const marker = document.createElement('span');
      marker.className = 'board-alignment-point';
      marker.style.left = `${point.x ?? point[0]}px`;
      marker.style.top = `${point.y ?? point[1]}px`;
      marker.textContent = index + 1;
      return marker;
    }));

    if (mapChanged) {
      gridEditor?.reset();
      fit();
    } else {
      drawGrid();
      drawGridCursor();
      gridEditor?.render();
      drawMeasurement();
      drawVision();
    }
  }

  function clearAction() {
    const wasMeasuring = action?.type === 'ruler';
    const wasPainting = action?.type === 'grid-shape';
    const wasDrawingVision = action?.type === 'vision';
    if (action?.type === 'token') {
      const token = state.tokens.find((item) => item.id === action.id);
      const node = tokenElements.get(action.id);
      node?.element.classList.remove('is-dragging');
      if (token && node) positionToken(node.element, token.x, token.y);
    }
    action = undefined;
    viewport.classList.remove('is-panning');
    if (wasPainting) drawGrid();
    if (wasDrawingVision) drawVision();
    if (wasMeasuring) return drawMeasurement();
  }

  function setMode(nextMode) {
    const alignMode = ['align', 'grid', 'alignment'].includes(nextMode);
    const resolvedMode = alignMode ? 'align' : ['pan', 'grid-edit', 'grid-shape', 'ping', 'ruler', 'vision'].includes(nextMode) ? nextMode : 'select';
    if (mode !== resolvedMode) {
      if (mode === 'ruler') clearMeasurement();
      if (action) clearAction();
      gridEditor?.reset();
      gridCursor = undefined;
    }
    mode = resolvedMode;
    viewport.dataset.mode = mode;
    drawGridCursor();
    for (const node of tokenElements.values()) node.element.tabIndex = mode === 'select' ? 0 : -1;
    gridEditor?.render();
  }

  let lastTokenTap;

  function pinchFrame() {
    const [first, second] = touchPointers.values();
    return {
      center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
      distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
    };
  }

  function beginPinch() {
    const { center, distance } = pinchFrame();
    action = { type: 'pinch', scale, distance, anchor: mapPoint(center) };
  }

  function nearestTouchToken(point) {
    const worldPoint = mapPoint(point);
    let nearest;
    let radius = 18 / scale;
    for (const token of state.tokens) {
      const distance = Math.hypot(worldPoint.x - token.x, worldPoint.y - token.y);
      if (distance > radius) continue;
      nearest = token;
      radius = distance;
    }
    return nearest;
  }

  function selectTouchToken(id, event) {
    onSelect?.(id);
    const point = localPoint(event);
    if (lastTokenTap?.id === id && event.timeStamp - lastTokenTap.at < 360
      && Math.hypot(point.x - lastTokenTap.x, point.y - lastTokenTap.y) < 26) {
      lastTokenTap = undefined;
      onOpenToken?.(id);
    } else lastTokenTap = { id, at: event.timeStamp, ...point };
  }

  viewport.addEventListener('pointerdown', (event) => {
    if (!state || gridEditor?.isDragging() || isBoardControl(event.target) || event.button > 1) return;
    const point = localPoint(event);
    const pointerId = event.pointerId;

    if (event.pointerType === 'touch') {
      touchPointers.set(pointerId, point);
      if (touchPointers.size >= 2) {
        lastTokenTap = undefined;
        viewport.setPointerCapture(pointerId);
        if (action?.type === 'pinch') return;
        clearAction();
        gridCursor = undefined;
        drawGridCursor();
        beginPinch();
        return;
      }
    }
    if (action) return;

    const canSelect = mode === 'select' && event.button === 0;
    const touch = event.pointerType === 'touch';
    const target = event.target instanceof Element ? event.target.closest('.board-token') : null;
    const token = state.tokens.find((item) => item.id === target?.dataset.tokenId)
      ?? (touch && canSelect ? nearestTouchToken(point) : undefined);
    const tokenElement = tokenElements.get(token?.id)?.element;
    const canMeasure = mode === 'ruler' && event.button === 0 && nearMap(mapPoint(point));
    const placeWaypoint = canMeasure && rulerOptions.shape === 'route';
    if (mode === 'vision' && event.button === 0 && nearMap(mapPoint(point))) {
      const origin = boundedMapPoint(point);
      action = { type: 'vision', pointerId, start: point, sketch: { a: origin, b: origin } };
    } else if (mode === 'grid-shape' && event.button === 0 && nearMap(mapPoint(point))) {
      action = newGridStroke(pointerId);
      paintGridPointer(point);
    } else if (canMeasure && !placeWaypoint) {
      const origin = rulerPoint(point, true);
      action = { type: 'ruler', pointerId, start: point, measurement: [origin, origin] };
    } else if ((mode === 'align' || mode === 'ping') && event.button === 0) {
      action = { type: mode, pointerId, start: point, origin: { x: viewX, y: viewY } };
    } else if (canSelect && token && token.movable !== false) {
      action = { type: 'token', pointerId, id: token.id, start: point, origin: { x: token.x, y: token.y } };
      if (!touch) {
        tokenElement.focus({ preventScroll: true });
        onSelect?.(token.id);
      }
    } else {
      action = {
        type: 'pan', pointerId, start: point, origin: { x: viewX, y: viewY },
        placeWaypoint,
        selectOnClick: canSelect ? token?.id ?? null : undefined,
      };
      if (canSelect && tokenElement && !touch) tokenElement.focus({ preventScroll: true });
    }

    (canSelect && tokenElement ? tokenElement : viewport).setPointerCapture(pointerId);
    if (event.button === 1) event.preventDefault();
  });

  viewport.addEventListener('pointermove', (event) => {
    if (!state) return;
    const point = localPoint(event);
    if (touchPointers.has(event.pointerId)) touchPointers.set(event.pointerId, point);

    if (action?.type === 'pinch' && touchPointers.has(event.pointerId)) {
      const { center, distance } = pinchFrame();
      applyZoom(action.scale * distance / action.distance, center, action.anchor);
      return;
    }

    if (mode === 'grid-shape' && (!action || action.type === 'grid-shape' && action.pointerId === event.pointerId)) {
      paintGridPointer(point);
    }

    if (action?.pointerId === event.pointerId && action.type !== 'grid-shape') {
      const dx = point.x - action.start.x;
      const dy = point.y - action.start.y;
      const startedDragging = !action.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD;
      action.moved ||= startedDragging;
      if (startedDragging && event.pointerType === 'touch') {
        lastTokenTap = undefined;
        if (action.type === 'token') onSelect?.(action.id);
      }

      if (action.type === 'vision' && action.moved) {
        action.sketch.b = boundedMapPoint(point);
        drawVision();
      }
      if (action.type === 'ruler' && action.moved) {
        action.measurement[1] = rulerPoint(point);
        drawMeasurement();
      }

      if ((action.type === 'pan' || action.type === 'align' || action.type === 'ping') && action.moved) {
        fitView = false;
        viewX = action.origin.x + dx;
        viewY = action.origin.y + dy;
        constrainView();
        drawView();
        viewport.classList.add('is-panning');
      }

      if (action.type === 'token' && action.moved) {
        const token = findMovableToken(action.id);
        const node = tokenElements.get(action.id);
        if (token && node) {
          action.preview = boundedTokenPoint(token, action.origin.x + dx / scale, action.origin.y + dy / scale);
          positionToken(node.element, action.preview.x, action.preview.y);
          node.element.classList.add('is-dragging');
        }
      }
    }

    const coordinates = mapPoint(point);
    if (nearMap(coordinates)) onPointer?.(coordinates.x, coordinates.y);
    else onPointer?.(null, null);
  });

  function finishPointer(event, cancelled = false) {
    const touch = touchPointers.delete(event.pointerId);
    if (action?.type === 'pinch') {
      if (!touch) return;
      if (touchPointers.size === 1) {
        const [pointerId, start] = touchPointers.entries().next().value;
        action = { type: 'pan', pointerId, start, origin: { x: viewX, y: viewY }, moved: true };
      } else if (!touchPointers.size) {
        clearAction();
      } else beginPinch();
      return;
    }
    if (action?.pointerId !== event.pointerId) return;

    const completed = action;
    if (completed.type === 'grid-shape' && !cancelled) paintGridPointer(localPoint(event));
    if (completed.type === 'ruler' && !cancelled) {
      const point = localPoint(event);
      if (completed.moved || Math.hypot(point.x - completed.start.x, point.y - completed.start.y) >= DRAG_THRESHOLD) {
        const end = rulerPoint(point);
        const [start] = completed.measurement;
        if (!samePoint(start, end)) measurement = [start, end];
      }
    }
    const label = clearAction();
    if (cancelled) return;

    if (completed.type === 'vision') {
      const end = localPoint(event);
      const moved = completed.moved || Math.hypot(end.x - completed.start.x, end.y - completed.start.y) >= DRAG_THRESHOLD;
      onVisionGesture?.(completed.sketch.a, boundedMapPoint(end), moved, 10 / scale);
    } else if (completed.type === 'grid-shape') {
      if (completed.preview || completed.limit) onGridPaint?.(completed.preview, completed.limit);
      if (event.pointerType === 'touch') {
        gridCursor = undefined;
        drawGridCursor();
      }
    } else if (completed.type === 'ruler') {
      if (measurement) ruler?.announce(label);
    } else if (completed.type === 'token') {
      if (completed.preview && findMovableToken(completed.id)) onTokenMove?.(completed.id, completed.preview.x, completed.preview.y);
      else if (touch && !completed.moved) selectTouchToken(completed.id, event);
    } else if ((completed.type === 'align' || completed.type === 'ping') && !completed.moved) {
      const point = mapPoint(localPoint(event));
      if (nearMap(point)) {
        const callback = completed.type === 'ping' ? onPing : onAlignPoint;
        callback?.(point.x, point.y);
      }
    } else if (completed.type === 'pan' && !completed.moved) {
      if (completed.placeWaypoint) {
        const point = localPoint(event);
        if (nearMap(mapPoint(point))) addRoutePoint(point);
        return;
      }
      const id = completed.selectOnClick;
      if (touch && !id) lastTokenTap = undefined;
      if (id === null && onMapClick?.(mapPoint(localPoint(event)), 11 / scale)) return;
      if (touch && id && state.tokens.some((token) => token.id === id)) selectTouchToken(id, event);
      else if (id === null || state.tokens.some((token) => token.id === id)) onSelect?.(id);
    }
  }

  viewport.addEventListener('pointerup', (event) => finishPointer(event));
  viewport.addEventListener('pointercancel', (event) => finishPointer(event, true));
  viewport.addEventListener('lostpointercapture', (event) => {
    if (touchPointers.has(event.pointerId) || action?.pointerId === event.pointerId) finishPointer(event, true);
  });
  viewport.addEventListener('pointerleave', () => {
    gridCursor = undefined;
    drawGridCursor();
    onPointer?.(null, null);
  });
  viewport.addEventListener('keydown', (event) => {
    if (mode !== 'grid-shape' || event.target !== viewport || action || event.ctrlKey || event.altKey || event.metaKey) return;
    const step = Object.hasOwn(ARROW_DIRECTIONS, event.key) ? ARROW_DIRECTIONS[event.key] : undefined;
    if (!step && event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    gridCursor ??= cellAtMapPoint(mapPoint({ x: viewportWidth / 2, y: viewportHeight / 2 }));
    if (step) {
      const first = cellAtMapPoint({ x: 0, y: 0 });
      const last = cellAtMapPoint({ x: state.map.width, y: state.map.height });
      gridCursor = gridCursor.map((value, index) => clamp(value + step[index], first[index], last[index]));
    } else {
      const stroke = newGridStroke();
      paintGridStroke(stroke, gridCursor);
      if (stroke.preview || stroke.limit) onGridPaint?.(stroke.preview, stroke.limit);
    }
    drawGridCursor();
  });
  viewport.addEventListener('wheel', (event) => {
    const onGridEditor = mode === 'grid-edit' && gridEditLayer?.contains(event.target);
    if (!state || action || gridEditor?.isDragging() || (isBoardControl(event.target) && !onGridEditor)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
    const delta = clamp(event.deltaY * unit, -400, 400);
    applyZoom(scale * Math.exp(-delta * 0.0018), localPoint(event));
  }, { passive: false });

  const observer = new ResizeObserver(() => {
    if (!state) return;
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    if (!width || !height || (width === viewportWidth && height === viewportHeight)) return;
    if (fitView || !viewportWidth || !viewportHeight) {
      fit();
      return;
    }
    viewX += (width - viewportWidth) / 2;
    viewY += (height - viewportHeight) / 2;
    viewportWidth = width;
    viewportHeight = height;
    constrainView();
    drawView();
  });
  observer.observe(viewport);
  setMode('select');

  return { render, fit, zoomBy, setMode, centerOn, captureView, applyView, setGridBrush, setRulerOptions, clearMeasurement, undoRoutePoint, positionWithinMap: boundedTokenPoint };
}
