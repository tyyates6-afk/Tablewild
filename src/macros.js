const STORE_KEY = 'tablewild-macros-v1';
const MAX_MACROS = 40;
const NAME_LIMIT = 48;
const TEXT_LIMIT = 2000;

function safeKey(value) { return String(value ?? '').trim().slice(0, 180) || 'local'; }
function readStore(storage) {
  try { const parsed = JSON.parse(storage?.getItem(STORE_KEY) || '{}'); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; }
  catch { return {}; }
}

export function setupMacros({ mount, context, onRoll, onChat, canEdit = () => true, validateRoll }) {
  if (!mount || typeof context !== 'function' || typeof onRoll !== 'function' || typeof onChat !== 'function') throw new TypeError('Macros need a mount, context, roll, and chat callback.');
  const doc = mount.ownerDocument;
  let storage;
  try { storage = doc.defaultView?.localStorage; } catch { /* The form reports unavailable storage when saved. */ }
  const root = doc.createElement('section'); root.className = 'macros-panel'; root.setAttribute('aria-label', 'Saved macros and quick actions');
  const heading = doc.createElement('div'); heading.className = 'macros-heading';
  const title = doc.createElement('h2'); title.textContent = 'Quick actions';
  const manage = doc.createElement('button'); manage.type = 'button'; manage.className = 'button compact'; manage.textContent = 'Manage'; manage.setAttribute('aria-haspopup', 'dialog');
  heading.append(title, manage);
  const notice = doc.createElement('p'); notice.className = 'macros-notice'; notice.setAttribute('role', 'status'); notice.setAttribute('aria-live', 'polite');
  const hotbar = doc.createElement('div'); hotbar.className = 'macros-hotbar'; hotbar.setAttribute('role', 'group'); hotbar.setAttribute('aria-label', 'One-click macro actions');
  const dialog = doc.createElement('dialog'); dialog.className = 'dialog macros-dialog'; dialog.setAttribute('aria-labelledby', 'macros-dialog-title');
  const form = doc.createElement('form'); form.className = 'dialog-content macros-form';
  const formTitle = doc.createElement('h2'); formTitle.id = 'macros-dialog-title';
  const nameLabel = doc.createElement('label'); nameLabel.textContent = 'Name';
  const nameInput = doc.createElement('input'); nameInput.required = true; nameInput.maxLength = NAME_LIMIT; nameInput.autocomplete = 'off'; nameLabel.append(nameInput);
  const kindLabel = doc.createElement('label'); kindLabel.textContent = 'Action';
  const kindInput = doc.createElement('select'); kindInput.innerHTML = '<option value="roll">Dice roll</option><option value="chat">Chat message</option>'; kindLabel.append(kindInput);
  const payloadLabel = doc.createElement('label');
  const payloadText = doc.createElement('span');
  const payloadInput = doc.createElement('textarea'); payloadInput.required = true; payloadInput.rows = 3; payloadLabel.append(payloadText, payloadInput);
  const error = doc.createElement('p'); error.className = 'input-error'; error.setAttribute('role', 'alert'); error.hidden = true;
  const actions = doc.createElement('div'); actions.className = 'dialog-actions';
  const cancel = doc.createElement('button'); cancel.type = 'button'; cancel.className = 'button'; cancel.textContent = 'Cancel';
  const saveButton = doc.createElement('button'); saveButton.type = 'submit'; saveButton.className = 'button primary'; saveButton.textContent = 'Save macro'; actions.append(cancel, saveButton);
  form.append(formTitle, nameLabel, kindLabel, payloadLabel, error, actions); dialog.append(form);
  const manager = doc.createElement('div'); manager.className = 'macros-manage-list';
  root.append(heading, notice, hotbar, manager, dialog); mount.append(root);
  let editingId = null;
  let running = false;

  function scope() { const c = context() || {}; return [safeKey(c.campaignId), safeKey(c.roomId), safeKey(c.identityId), c.role === 'gm' ? 'gm' : 'player'].join(':'); }
  function items() { const value = readStore(storage)[scope()]; return Array.isArray(value) ? value.slice(0, MAX_MACROS) : []; }
  function permitted() { try { return Boolean(canEdit()); } catch { return false; } }
  function makeButton(label, callback, cls = 'button compact') { const b = doc.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label; b.addEventListener('click', callback); return b; }
  function write(next) {
    const data = readStore(storage); data[scope()] = next.slice(0, MAX_MACROS);
    try { if (!storage) throw new Error(); storage.setItem(STORE_KEY, JSON.stringify(data)); notice.textContent = ''; }
    catch { notice.textContent = 'Could not save macros in this browser.'; }
    render();
  }
  function setFormType() {
    const roll = kindInput.value === 'roll'; payloadText.textContent = roll ? 'Dice expression' : 'Chat message';
    payloadInput.maxLength = roll ? 120 : TEXT_LIMIT; payloadInput.placeholder = roll ? '1d20 + 5' : 'Message to send to everyone';
  }
  function openEditor(item) {
    if (!permitted()) { notice.textContent = 'Macro management is read-only for this viewer.'; return; }
    editingId = item?.id || null; formTitle.textContent = editingId ? 'Edit macro' : 'New macro';
    nameInput.value = item?.name || ''; kindInput.value = item?.kind || 'roll'; payloadInput.value = item?.payload || ''; error.hidden = true; error.textContent = ''; setFormType();
    if (!dialog.open) dialog.showModal(); nameInput.focus();
  }
  function closeEditor() { if (dialog.open) dialog.close(); }
  function validPayload(kind, value) {
    if (!value) return 'Enter an action.';
    if (kind === 'roll') {
      if (value.length > 120) return 'Dice expressions can be up to 120 characters.';
      if (validateRoll) { try { const result = validateRoll(value); if (result === false) return 'Enter a valid dice expression.'; } catch (failure) { return failure?.message || 'Enter a valid dice expression.'; } }
    } else if (value.length > TEXT_LIMIT) return `Chat messages can be up to ${TEXT_LIMIT} characters.`;
    return '';
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!permitted()) { error.textContent = 'Macro management is read-only for this viewer.'; error.hidden = false; return; }
    const name = nameInput.value.trim(), kind = kindInput.value, payload = payloadInput.value.trim();
    const message = !name || name.length > NAME_LIMIT ? `Enter a name of 1 to ${NAME_LIMIT} characters.` : validPayload(kind, payload);
    if (message) { error.textContent = message; error.hidden = false; (name ? payloadInput : nameInput).focus(); return; }
    const current = items();
    if (editingId) { const index = current.findIndex(item => item.id === editingId); if (index >= 0) current[index] = { ...current[index], name, kind, payload }; }
    else if (current.length >= MAX_MACROS) { error.textContent = `You can save up to ${MAX_MACROS} macros.`; error.hidden = false; return; }
    else current.push({ id: doc.defaultView.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`, name, kind, payload });
    write(current); closeEditor();
  });
  cancel.addEventListener('click', closeEditor); dialog.addEventListener('click', event => { if (event.target === dialog) closeEditor(); });
  kindInput.addEventListener('change', setFormType);
  manage.addEventListener('click', () => {
    if (!permitted()) { notice.textContent = 'Macro management is read-only for this viewer.'; return; }
    manager.hidden = !manager.hidden; if (!manager.hidden) renderManager();
  });
  async function run(item) {
    if (running || !permitted()) return;
    const c = context() || {}; if (c.spectator) { notice.textContent = 'Spectators cannot use quick actions.'; return; }
    running = true;
    notice.textContent = `Running ${item.name}…`; hotbar.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try {
      if (item.kind === 'roll') await onRoll(item.payload, item.name);
      else await onChat({ kind: 'text', text: item.payload, audience: 'public', recipient: '' });
      notice.textContent = `${item.name} used.`;
    } catch (failure) { notice.textContent = failure?.message || 'Action failed.'; }
    finally { running = false; hotbar.querySelectorAll('button').forEach(button => { button.disabled = !permitted(); }); }
  }
  function renderManager() {
    manager.replaceChildren(); const allowed = permitted();
    const add = makeButton('Add macro', () => openEditor(null)); add.hidden = !allowed; manager.append(add);
    const values = items();
    if (!values.length) { const empty = doc.createElement('p'); empty.textContent = allowed ? 'No macros saved yet.' : 'No saved macros.'; manager.append(empty); return; }
    for (const item of values) {
      const row = doc.createElement('div'); row.className = 'macro-manage-item';
      const label = doc.createElement('span'); label.textContent = `${item.name} · ${item.kind}`; row.append(label);
      if (allowed) {
        row.append(makeButton('Edit', () => openEditor(item)));
        row.append(makeButton('Delete', () => { if (!permitted()) return; write(items().filter(entry => entry.id !== item.id)); }));
      }
      manager.append(row);
    }
  }
  function render() {
    const values = items(), allowed = permitted();
    mount.hidden = !allowed;
    hotbar.replaceChildren(); hotbar.setAttribute('aria-disabled', String(!allowed));
    for (const item of values) { const b = makeButton(item.name, () => run(item), 'button macro-action'); b.disabled = running || !allowed; b.title = `${item.kind}: ${item.payload}`; hotbar.append(b); }
    if (!values.length) { const empty = doc.createElement('span'); empty.className = 'macros-empty'; empty.textContent = allowed ? 'No quick actions yet.' : 'Quick actions unavailable.'; hotbar.append(empty); }
    manage.hidden = !allowed; if (!manager.hidden) renderManager();
  }
  manager.hidden = true; render();
  return { refresh: render, destroy() { root.remove(); } };
}
