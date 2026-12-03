const arrowSteps = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

export function setupFloatingWindows(layer) {
  let front = 0;

  function move(element, x, y) {
    const margin = 8;
    const maxX = Math.max(margin, layer.clientWidth - element.offsetWidth - margin);
    const maxY = Math.max(margin, layer.clientHeight - element.offsetHeight - margin);
    element.style.left = `${Math.min(maxX, Math.max(margin, x))}px`;
    element.style.top = `${Math.min(maxY, Math.max(margin, y))}px`;
  }

  function raise(element) {
    element.style.zIndex = ++front;
  }

  function focus(element) {
    raise(element);
    element.querySelector('.floating-window-bar').focus({ preventScroll: true });
  }

  function mount(element, { point, onClose }) {
    const bar = element.querySelector('.floating-window-bar');
    const offset = (layer.childElementCount % 5) * 22;
    layer.append(element);
    move(element, point?.x ?? (layer.clientWidth - element.offsetWidth) / 2 + offset, point?.y ?? 88 + offset);
    element.addEventListener('pointerdown', () => raise(element));
    element.addEventListener('focusin', () => raise(element));
    element.querySelector('[data-window-close]').addEventListener('click', onClose);

    let drag;
    bar.addEventListener('pointerdown', (event) => {
      if (drag || event.button !== 0 || event.target.closest('button')) return;
      event.preventDefault();
      bar.focus({ preventScroll: true });
      drag = { id: event.pointerId, x: event.clientX - element.offsetLeft, y: event.clientY - element.offsetTop };
      bar.setPointerCapture(event.pointerId);
    });
    bar.addEventListener('pointermove', (event) => {
      if (drag?.id === event.pointerId) move(element, event.clientX - drag.x, event.clientY - drag.y);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      bar.addEventListener(type, (event) => {
        if (drag?.id === event.pointerId) drag = undefined;
      });
    }
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.target === bar && Object.hasOwn(arrowSteps, event.key)) {
        event.preventDefault();
        const [x, y] = arrowSteps[event.key];
        move(element, element.offsetLeft + x * 24, element.offsetTop + y * 24);
      }
    });
    focus(element);
  }

  window.addEventListener('resize', () => {
    for (const element of layer.children) move(element, element.offsetLeft, element.offsetTop);
  });
  return { mount, move, focus };
}
