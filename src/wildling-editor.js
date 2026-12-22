import { accountApi } from './account-api.js';
import { send } from './tabletop-api.js';
import { wildling } from './wildling.js';
import { cosmetics, defaultWildling, normalizeWildling } from '../supabase/functions/tablewild-tabletop/wildling-data.js';

const key = 'tablewild-guest-wildling';
let localLook;
try {
  const stored = JSON.parse(localStorage.getItem(key));
  if (stored) localLook = normalizeWildling(stored);
} catch {}

export function guestAppearance() {
  return localLook;
}

export function mountWildlingEditor({ getSeat, refresh }) {
  const dialog = document.getElementById('wildling-editor');
  const form = document.getElementById('wildling-form');
  const preview = document.getElementById('wildling-preview');
  const fields = document.getElementById('wildling-fields');
  const status = document.getElementById('wildling-status');
  const destination = document.getElementById('wildling-destination');
  const signin = document.getElementById('wildling-signin');
  const opener = document.getElementById('edit-wildling');
  const controls = new Map();
  let appearance;
  let signedIn;
  let saving = false;
  let canSave = false;
  let loadSequence = 0;

  function draw() {
    for (const [name, select] of controls) select.value = appearance[name];
    preview.replaceChildren(wildling(appearance));
  }

  for (const [name, { label, options }] of Object.entries(cosmetics)) {
    const field = document.createElement('label');
    const select = document.createElement('select');
    field.textContent = label;
    for (const [value, title] of Object.entries(options)) {
      select.add(new Option(title.startsWith('#') ? value[0].toUpperCase() + value.slice(1) : title, value));
    }
    select.onchange = () => {
      appearance[name] = select.value;
      draw();
    };
    field.append(select);
    fields.append(field);
    controls.set(name, select);
  }

  function lock() {
    const disabled = saving || !canSave;
    for (const select of controls.values()) select.disabled = disabled;
    for (const id of ['wildling-random', 'wildling-reset', 'wildling-save']) {
      document.getElementById(id).disabled = disabled;
    }
    document.getElementById('wildling-close').disabled = saving;
  }

  opener.onclick = async () => {
    const seq = ++loadSequence;
    appearance = normalizeWildling(getSeat()?.appearance ?? guestAppearance());
    canSave = false;
    signin.hidden = true;
    destination.textContent = 'Checking your account…';
    status.textContent = '';
    lock();
    draw();
    dialog.showModal();
    try {
      signedIn = !!await accountApi.accessToken();
      const profile = signedIn ? await send({ type: 'wildling-profile' }) : null;
      if (seq !== loadSequence || !dialog.open) return;
      if (signedIn && !profile.signedIn) throw new Error('Your sign-in expired. Sign in again from the main menu.');
      const saved = signedIn ? profile.appearance : guestAppearance();
      appearance = normalizeWildling(saved ?? getSeat()?.appearance);
      destination.textContent = signedIn ? 'Saves across your TableWild rooms and devices.' : 'Guest appearance saves on this browser.';
      signin.hidden = signedIn;
      canSave = true;
      draw();
    } catch (error) {
      if (seq !== loadSequence || !dialog.open) return;
      status.textContent = error.message;
      destination.textContent = 'Account unavailable';
    } finally {
      if (seq === loadSequence) lock();
    }
  };

  document.getElementById('wildling-close').onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    loadSequence++;
    opener.focus();
  });
  document.getElementById('wildling-reset').onclick = () => {
    appearance = { ...defaultWildling };
    draw();
  };
  document.getElementById('wildling-random').onclick = () => {
    appearance = Object.fromEntries(Object.entries(cosmetics).map(([name, field]) => {
      const values = Object.keys(field.options);
      return [name, values[Math.floor(Math.random() * values.length)]];
    }));
    draw();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!canSave || saving) return;
    saving = true;
    lock();
    status.textContent = 'Saving…';
    try {
      if (signedIn) await send({ type: 'save-wildling', appearance });
      else {
        localStorage.setItem(key, JSON.stringify(appearance));
        localLook = appearance;
      }
      dialog.close();
      refresh();
    } catch (error) {
      status.textContent = 'Could not save. ' + error.message;
    } finally {
      saving = false;
      lock();
    }
  };
}
