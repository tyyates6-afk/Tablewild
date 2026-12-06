const idPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const picture = /^data:image\/(?:webp|png|jpeg);base64,[\da-z+/]+={0,2}$/i;

export function parseAssets(assets = []) {
  if (!Array.isArray(assets) || assets.length > 100) throw new Error('A campaign can hold up to 100 art assets.');
  const used = new Set();
  const records = assets.map((asset) => {
    const { id, name, collection, image } = asset ?? {};
    if (typeof id !== 'string' || !idPattern.test(id) || used.has(id)
      || typeof name !== 'string' || !name.trim() || name.length > 80
      || typeof collection !== 'string' || collection.length > 60
      || typeof image !== 'string' || image.length > 600000 || !picture.test(image)) {
      throw new Error('The campaign artwork is invalid or too large.');
    }
    used.add(id);
    return { id, name: name.trim(), collection: collection.trim(), image };
  });
  if (records.reduce((size, { image }) => size + image.length, 0) > 8 * 1024 * 1024) {
    throw new Error('This campaign’s artwork library is full.');
  }
  return records;
}

export async function artworkFile(asset) {
  const image = await (await fetch(asset.image)).blob();
  return new File([image], asset.name, { type: image.type });
}

export function fillArtworkOptions(select, assets) {
  select.replaceChildren(new Option('Choose saved artwork', ''));
  for (const asset of assets) select.add(new Option(asset.collection ? `${asset.collection} / ${asset.name}` : asset.name, asset.id));
  select.disabled = !assets.length;
}

export function setupAssets(panel, { onChange, prepareImage }) {
  const form = panel.querySelector('form');
  const list = panel.querySelector('ul');
  const filter = panel.querySelector('select');
  const status = panel.querySelector('[role="status"]');
  let records = [];

  function renderList() {
    const displayed = records.filter(({ collection }) => filter.value === '' || collection === filter.value);
    list.replaceChildren(...displayed.map(({ id, name, collection, image }) => {
      const item = document.createElement('li');
      const preview = document.createElement('img');
      preview.loading = 'lazy';
      preview.src = image;
      preview.alt = '';
      const text = document.createElement('span');
      text.textContent = collection ? `${name} · ${collection}` : name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button compact';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${name} from artwork`);
      remove.addEventListener('click', () => onChange(records.filter((asset) => asset.id !== id)));
      item.append(preview, text, remove);
      return item;
    }));
    panel.querySelector('[data-assets-empty]').hidden = Boolean(displayed.length);
  }

  function render(assets = []) {
    if (assets === records) return;
    records = assets;
    const collection = filter.value;
    const collections = [...new Set(records.map((asset) => asset.collection).filter(Boolean))].sort();
    filter.replaceChildren(new Option('All collections', ''), ...collections.map((name) => new Option(name, name)));
    if (collections.includes(collection)) filter.value = collection;
    renderList();
  }

  filter.addEventListener('change', renderList);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button');
    const file = form.elements.artwork.files[0];
    if (!file || submit.disabled) return;
    const name = form.elements.assetName.value.trim();
    const collection = form.elements.collection.value.trim();
    submit.disabled = true;
    try {
      const image = await prepareImage(file);
      onChange(parseAssets([...records, { id: crypto.randomUUID(), name, collection, image }]));
      form.reset();
      status.textContent = `Saved ${name}.`;
    } catch (error) { status.textContent = error.message; }
    finally { submit.disabled = false; }
  });

  return { render };
}
