import { parseFoundryScene } from './scene-document.js';

export function setupFoundrySceneImport({ dialog, trigger, canOpen, loadImage, onImport }) {
  const form = dialog.querySelector('#foundry-import-form');
  const review = dialog.querySelector('#foundry-import-review');
  const image = dialog.querySelector('#foundry-import-image');
  const close = dialog.querySelector('#foundry-import-close');
  const status = dialog.querySelector('#foundry-import-status');
  const add = dialog.querySelector('#foundry-import-apply');
  let candidate;
  let reviewRequest = 0;
  let saving = false;

  function discardReview() {
    reviewRequest++;
    image.removeAttribute('src');
    if (candidate) URL.revokeObjectURL(candidate.map.url);
    candidate = undefined;
    review.hidden = true;
    status.textContent = '';
  }

  function lockReviewForm(locked) {
    for (const control of form.elements) control.disabled = locked;
    add.disabled = locked;
  }

  trigger.addEventListener('click', () => {
    if (dialog.open || !canOpen()) return;
    discardReview();
    lockReviewForm(false);
    form.reset();
    dialog.showModal();
  });
  close.addEventListener('click', () => { if (!saving) dialog.close(); });
  dialog.addEventListener('cancel', (event) => { if (saving) event.preventDefault(); });
  dialog.addEventListener('close', () => { if (!dialog.open) discardReview(); });
  form.addEventListener('change', discardReview);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const sceneFile = form.elements.scene.files[0];
    const imageFile = form.elements.background.files[0];
    if (!sceneFile || !imageFile || saving || form.elements.scene.disabled) return;
    discardReview();
    const request = reviewRequest;
    let loaded;
    lockReviewForm(true);
    status.textContent = 'Reading scene…';
    try {
      loaded = await loadImage(imageFile);
      const scene = await parseFoundryScene(sceneFile, loaded.map);
      if (!dialog.open || request !== reviewRequest) return;
      candidate = { scene, ...loaded };
      loaded = undefined;
      image.src = candidate.map.url;
      dialog.querySelector('#foundry-import-name').textContent = scene.name;
      const gridLabel = scene.grid.snap ? `${Math.round(scene.grid.size * 100) / 100} px square grid` : 'Gridless';
      const count = (quantity, label) => `${quantity} ${label}${quantity === 1 ? '' : 's'}`;
      dialog.querySelector('#foundry-import-summary').textContent =
        [gridLabel, count(scene.vision.walls.length, 'wall segment'), count(scene.vision.lights.length, 'light'),
          count(scene.tokens.length, 'token')].join(' · ');
      dialog.querySelector('#foundry-import-warnings').replaceChildren(...scene.warnings.map((warning) => {
        const item = document.createElement('li');
        item.textContent = warning;
        return item;
      }));
      review.hidden = false;
      status.textContent = 'Review ready.';
    } catch (error) {
      if (dialog.open && request === reviewRequest) status.textContent = error.message;
    } finally {
      if (loaded) URL.revokeObjectURL(loaded.map.url);
      if (request === reviewRequest) lockReviewForm(false);
    }
  });

  add.addEventListener('click', async () => {
    if (!candidate || saving) return;
    saving = true;
    close.disabled = true;
    lockReviewForm(true);
    status.textContent = 'Saving scene…';
    try {
      await onImport(candidate);
      dialog.close();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      saving = false;
      close.disabled = false;
      lockReviewForm(false);
    }
  });
}
