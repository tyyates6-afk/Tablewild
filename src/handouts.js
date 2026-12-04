const dragType = 'application/x-tablewild-handout';
const $ = (id) => document.getElementById(id);

export function setupHandouts({ isGM, onChange, prepareImage, floatingWindows }) {
  const list = $('handout-list');
  const editor = $('handout-editor');
  const form = $('handout-form');
  const error = $('handout-error');
  const save = $('handout-save');
  const windows = new Map();
  let entries = new Map();
  let editingId = null;
  let editorSession = 0;

  function closeWindow(id, returnFocus = false) {
    const element = windows.get(id);
    if (!element) return;
    const hadFocus = element.contains(document.activeElement);
    element.remove();
    windows.delete(id);
    if (returnFocus || hadFocus) {
      const target = $('handouts-panel').hidden ? $('viewport') : list.querySelector(`[data-handout-id="${id}"]`) ?? $('handouts-tab');
      target.focus({ preventScroll: true });
    }
  }

  function updateWindow(element, handout) {
    element.querySelector('h2').textContent = handout.title;
    const notes = element.querySelector('.handout-window-content p');
    notes.textContent = handout.text;
    notes.hidden = !handout.text;
    const image = element.querySelector('img');
    if (handout.image) {
      if (image.getAttribute('src') !== handout.image) image.src = handout.image;
      image.alt = handout.title;
    } else {
      image.removeAttribute('src');
    }
    image.hidden = !handout.image;
    element.querySelector('.handout-visibility').textContent = handout.shared ? 'Shared' : 'GM only';
    element.querySelector('[data-handout-share]').textContent = handout.shared ? 'Unshare' : 'Share';
  }

  function openWindow(id, drop) {
    const handout = entries.get(id);
    if (!handout) return;
    const existing = windows.get(id);
    if (existing) {
      if (drop) floatingWindows.move(existing, drop.x, drop.y);
      floatingWindows.focus(existing);
      return;
    }

    const element = $('handout-window-template').content.firstElementChild.cloneNode(true);
    const heading = element.querySelector('h2');
    heading.id = 'handout-heading-' + id;
    element.setAttribute('aria-labelledby', heading.id);
    updateWindow(element, handout);
    windows.set(id, element);
    floatingWindows.mount(element, { point: drop, onClose: () => closeWindow(id, true) });
    element.querySelector('[data-handout-edit]').addEventListener('click', () => editHandout(id));
    element.querySelector('[data-handout-share]').addEventListener('click', () => {
      if (!isGM) return;
      try {
        const shared = !entries.get(id).shared;
        onChange(id, (current) => current && { ...current, shared });
        $('handouts-status').textContent = shared ? 'Handout shared.' : 'Handout is now GM only.';
      } catch (failure) {
        editHandout(id);
        showError(failure.message);
      }
    });

  }

  function render(handouts) {
    const unchanged = handouts.length === entries.size && handouts.every((handout) => {
      const previous = entries.get(handout.id);
      return previous?.title === handout.title && previous.text === handout.text
        && previous.image === handout.image && previous.shared === handout.shared;
    });
    if (unchanged) return;
    entries = new Map(handouts.map((handout) => [handout.id, handout]));
    for (const [id, element] of windows) {
      const handout = entries.get(id);
      if (handout) updateWindow(element, handout);
      else closeWindow(id);
    }
    $('handouts-empty').hidden = entries.size > 0;
    const focusedId = document.activeElement?.dataset.handoutId;
    list.replaceChildren(...handouts.map((handout) => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      const title = document.createElement('span');
      button.type = 'button';
      button.className = 'button handout-row';
      button.dataset.handoutId = handout.id;
      button.draggable = true;
      title.textContent = handout.title;
      button.append(title);
      if (isGM) {
        const visibility = document.createElement('small');
        visibility.textContent = handout.shared ? 'Shared' : 'GM only';
        button.append(visibility);
      }
      button.addEventListener('click', () => openWindow(handout.id));
      button.addEventListener('dragstart', (event) => {
        event.dataTransfer.setData(dragType, handout.id);
        event.dataTransfer.effectAllowed = 'copy';
      });
      row.append(button);
      return row;
    }));
    if (focusedId) (list.querySelector(`[data-handout-id="${focusedId}"]`) ?? $('handouts-tab')).focus({ preventScroll: true });
  }

  function showError(message = '') {
    error.textContent = message;
    error.hidden = !message;
  }

  function editHandout(id = null) {
    if (!isGM) return;
    const entry = entries.get(id);
    editingId = id;
    editorSession += 1;
    form.reset();
    save.disabled = false;
    $('handout-editor-title').textContent = entry ? 'Edit handout' : 'New handout';
    $('handout-title').value = entry?.title ?? '';
    $('handout-text').value = entry?.text ?? '';
    $('handout-remove-image-field').hidden = !entry?.image;
    $('handout-delete').hidden = !entry;
    showError();
    if (!editor.open) editor.showModal();
  }

  $('handout-add').addEventListener('click', () => editHandout());
  $('handout-delete').addEventListener('click', () => {
    if (!isGM || !editingId || !entries.has(editingId)) return;
    if (!window.confirm('Delete this handout from the campaign?')) return;
    onChange(editingId, () => null);
    editor.close();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!isGM || save.disabled) return;
    const target = editingId;
    const original = entries.get(target);
    const id = target ?? crypto.randomUUID();
    const session = editorSession;
    const title = $('handout-title').value.trim();
    const text = $('handout-text').value.trim();
    const file = $('handout-image').files[0];
    let image = $('handout-remove-image').checked ? null : original?.image ?? null;
    showError();
    save.disabled = true;
    try {
      if (file) image = await prepareImage(file);
      if (!editor.open || editorSession !== session) return;
      onChange(id, (current) => {
        if (target && !current) throw new Error('This handout was removed.');
        return { id, title, text, image, shared: current?.shared ?? false };
      });
      editor.close();
      openWindow(id);
    } catch (failure) {
      if (editor.open && editorSession === session) showError(failure.message);
    } finally {
      if (editorSession === session) save.disabled = false;
    }
  });

  const viewport = $('viewport');
  viewport.addEventListener('dragover', (event) => {
    if (!event.dataTransfer.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  viewport.addEventListener('drop', (event) => {
    if (!event.dataTransfer.types.includes(dragType)) return;
    event.preventDefault();
    openWindow(event.dataTransfer.getData(dragType), { x: event.clientX, y: event.clientY });
  });

  return { render, openWindow };
}
