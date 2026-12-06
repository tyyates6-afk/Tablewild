const importId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const formats = {
  map: new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/gif', 'application/json']),
  note: new Set(['text/plain']),
  handout: new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/gif', 'application/pdf', 'text/plain']),
  sheet: new Set(['application/pdf', 'application/json']),
};

export async function readImportPackage(file) {
  if (file.size > 65 * 1024 * 1024) throw new Error('Choose a smaller Tablewild import package.');
  const data = JSON.parse(await file.text());
  const entry = data?.entry;
  if (data?.format !== 'tablewild-campaign-import' || data.version !== 1 || !entry || typeof entry.id !== 'string'
    || !importId.test(entry.id) || !Object.hasOwn(formats, entry.kind) || typeof entry.title !== 'string'
    || !entry.title.trim() || entry.title.length > 80 || typeof entry.text !== 'string' || entry.text.length > 12000
    || entry.file && (typeof entry.file.name !== 'string' || !entry.file.name || entry.file.name.length > 255
      || !formats[entry.kind].has(entry.file.type) || typeof data.asset !== 'string' || !data.asset.length)
    || !entry.file && (data.asset !== undefined || ['map', 'sheet'].includes(entry.kind))) {
    throw new Error('Choose a valid Tablewild import package.');
  }
  return { entry, async load() {
    if (!entry.file) return null;
    const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(data.asset) : Uint8Array.from(atob(data.asset), (c) => c.charCodeAt(0));
    return new File([bytes], entry.file.name, { type: entry.file.type });
  } };
}

export function setupCampaignImports({ dialog, getCampaignId, getInventory, onImport }) {
  const code = dialog.querySelector('#campaign-inbox-code');
  const status = dialog.querySelector('#campaign-inbox-status');
  const list = dialog.querySelector('ul');
  const refresh = dialog.querySelector('#campaign-inbox-refresh');
  const copy = dialog.querySelector('#campaign-inbox-copy');
  const share = dialog.querySelector('#campaign-inventory-share');
  const revoke = dialog.querySelector('#campaign-inventory-revoke');
  const inventoryStatus = dialog.querySelector('#campaign-inventory-status');
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const localControls = dialog.querySelector('#campaign-inbox-local');
  const packageFile = dialog.querySelector('#campaign-package-file');
  localControls.hidden = !local;
  let loading = false;

  async function request(item, method = 'GET', { inventory = false, data } = {}) {
    const url = new URL('./campaign-helper', location.href);
    if (item) url.searchParams.set('item', item);
    if (inventory) url.searchParams.set('inventory', '1');
    const response = await fetch(url, { method, headers: { 'X-Tablewild-Inbox': code.value, ...(data && { 'Content-Type': 'application/json' }) },
      ...(data && { body: JSON.stringify(data) }), cache: 'no-store' });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.error || 'Open this campaign from the local Tablewild server to review assistant imports.');
    }
    return item && method === 'GET' ? response.blob() : response.json();
  }

  function action(label, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button compact';
    button.textContent = label;
    button.addEventListener('click', callback);
    return button;
  }

  function row(entry, packageEntry = null) {
    const item = document.createElement('li');
    if (packageEntry) item.dataset.importPackage = '';
    const details = document.createElement('details');
    const label = document.createElement('summary');
    label.textContent = `${entry.title} · ${entry.kind}`;
    details.append(label);
    for (const text of [entry.file?.name, entry.text]) {
      if (!text) continue;
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      details.append(paragraph);
    }
    const update = async (apply) => {
      if (loading) return;
      loading = true;
      refresh.disabled = importButton.disabled = discardButton.disabled = true;
      let imported = false;
      try {
        if (apply) {
          const file = packageEntry ? await packageEntry.load()
            : entry.file && new File([await request(entry.id)], entry.file.name, { type: entry.file.type });
          await onImport(entry, file);
          imported = true;
        }
        if (!packageEntry) await request(entry.id, 'DELETE');
        item.remove();
        status.textContent = apply ? `Imported ${entry.title}.` : 'Staged item discarded.';
      } catch (error) {
        status.textContent = imported ? `Imported ${entry.title}. Refresh the inbox to retry clearing its entry.` : error.message;
      } finally { loading = false; refresh.disabled = importButton.disabled = discardButton.disabled = false; }
    };
    const importButton = action('Import', () => void update(true));
    const discardButton = action('Discard', () => void update(false));
    item.append(details, importButton, discardButton);
    return item;
  }

  async function readInbox() {
    if (loading) return;
    loading = true;
    refresh.disabled = true;
    status.textContent = 'Checking inbox…';
    try {
      const [{ entries }, { inventory }] = await Promise.all([request(), request(null, 'GET', { inventory: true })]);
      const packages = [...list.querySelectorAll('[data-import-package]')];
      list.replaceChildren(...packages, ...entries.map((entry) => row(entry)));
      status.textContent = entries.length ? `${entries.length} ready to review.` : 'No imports waiting.';
      showInventory(inventory);
    } catch (error) {
      for (const item of [...list.children]) if (!item.hasAttribute('data-import-package')) item.remove();
      status.textContent = error.message;
    }
    finally { loading = false; refresh.disabled = false; }
  }

  function showInventory(inventory) {
    revoke.hidden = !inventory;
    share.textContent = inventory ? 'Update shared titles' : 'Share inventory titles';
    inventoryStatus.textContent = inventory ? `${inventory.items.length} titles shared with this inbox.` : 'Inventory titles are private.';
  }

  async function updateInventory(method) {
    share.disabled = revoke.disabled = true;
    try {
      const result = await request(null, method, { inventory: true, ...(method === 'PUT' && { data: getInventory() }) });
      showInventory(result.inventory ?? null);
    } catch (error) { inventoryStatus.textContent = error.message; }
    finally { share.disabled = revoke.disabled = false; }
  }

  share.addEventListener('click', () => void updateInventory('PUT'));
  revoke.addEventListener('click', () => void updateInventory('DELETE'));
  dialog.querySelector('#campaign-import-package').addEventListener('click', () => packageFile.click());
  packageFile.addEventListener('change', async () => {
    const file = packageFile.files[0];
    packageFile.value = '';
    if (!file || loading) return;
    try {
      const bundle = await readImportPackage(file);
      list.prepend(row(bundle.entry, bundle));
      status.textContent = 'Package ready to review.';
    } catch (error) { status.textContent = error.message; }
  });
  dialog.querySelector('#campaign-inventory-download').addEventListener('click', () => {
    const file = new Blob([JSON.stringify(getInventory(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tablewild-inventory.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    status.textContent = 'Inventory titles downloaded.';
  });

  refresh.addEventListener('click', () => void readInbox());
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(code.value); status.textContent = 'Inbox code copied.'; }
    catch { code.select(); status.textContent = 'Copy the selected inbox code.'; }
  });
  return {
    open() {
      const campaign = getCampaignId();
      if (!campaign) return;
      dialog.showModal();
      if (!local) {
        status.textContent = 'Open a package prepared by your assistant to review its contents.';
        return;
      }
      try {
        const key = `tablewild-campaign-inbox:${campaign}`;
        code.value = localStorage.getItem(key) ?? crypto.randomUUID();
        localStorage.setItem(key, code.value);
      } catch { code.value ||= crypto.randomUUID(); }
      showInventory(null);
      void readInbox();
    },
  };
}
