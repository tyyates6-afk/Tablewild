import { abilities, spellSlots } from '../supabase/functions/tablewild-live/character-data.js';
import { actionKinds, parseActions, slotKey, usedSlotKey } from '../supabase/functions/tablewild-live/action-data.js';
import { hitDicePool } from '../supabase/functions/tablewild-live/sheet-actions.js';

const actionTransfer = 'application/x-tablewild-sheet-action';
const make = (tag, text = '') => Object.assign(document.createElement(tag), { textContent: text });

function button(text, run) {
  const element = make('button', text);
  element.className = 'button compact';
  element.type = 'button';
  element.addEventListener('click', run);
  return element;
}

function options(values) {
  const select = make('select');
  select.append(...values.map(([value, label]) => new Option(label, value)));
  return select;
}

function field(name, label, attributes = {}) {
  const wrapper = make('label', label);
  wrapper.className = 'sheet-field';
  const input = attributes.tagName === 'textarea' ? make('textarea') : make('input');
  const { tagName, ...props } = attributes;
  Object.assign(input, { name, ...props });
  wrapper.append(input);
  return wrapper;
}

function choice(name, label, values) {
  const wrapper = make('label', label);
  wrapper.className = 'sheet-field';
  const select = options(values);
  select.name = name;
  wrapper.append(select);
  return wrapper;
}

function actionEditor(kind, onSave, onCancel, canAuthorRulings) {
  const form = make('form');
  form.className = 'sheet-action-editor';
  form.hidden = true;
  const grid = make('div');
  grid.className = 'sheet-fields';
  const dice = field('formula', 'Damage or healing formula', { maxLength: 90, placeholder: '1d8 + 2 or 4' });
  const abilityChoices = [['', 'None'], ['spell', 'Sheet spellcasting ability'], ...Object.entries(abilities)];
  grid.append(field('name', 'Name', { maxLength: 100, required: true }),
    choice('resolution', 'Roll type', [['direct', 'No attack or save'], ['attack', 'Attack roll'], ['save', 'Saving throw DC']]),
    choice('ability', 'Ability modifier', abilityChoices),
    choice('save', 'Target save', Object.entries(abilities)),
    field('bonus', 'Attack bonus or save DC override', { type: 'number', min: '-99', max: '99', placeholder: 'Auto' }),
    field('proficient', 'Add proficiency to attack', { type: 'checkbox' }),
    dice, choice('outcome', 'Apply as', [['damage', 'Damage'], ['heal', 'Healing']]),
    field('addAbility', 'Add ability to damage or healing', { type: 'checkbox' }),
    field('condition', 'Condition', { maxLength: 40, placeholder: 'Optional' }),
    field('rounds', 'Condition rounds', { type: 'number', min: '1', max: '999' }));
  if (kind === 'spell') grid.append(field('level', 'Spell level', { type: 'number', min: '0', max: '9', required: true, title: 'Use 0 for a cantrip.' }));
  const description = field('text', 'Instructions or notes', { tagName: 'textarea', maxLength: 450, rows: 2 });
  description.classList.add('sheet-field-wide');
  grid.append(description);
  if (canAuthorRulings) {
    grid.append(field('rulingTitle', 'Ruling title (optional)', { maxLength: 100, placeholder: 'Optional title' }));
    const ruling = field('ruling', 'Campaign house ruling', { tagName: 'textarea', maxLength: 450, rows: 2, placeholder: 'Optional table ruling' });
    ruling.classList.add('sheet-field-wide');
    grid.append(ruling, field('rulingDate', 'Ruling date', { type: 'date' }));
  }
  const controls = make('div');
  controls.className = 'sheet-action-buttons';
  const save = make('button', 'Save action');
  save.type = 'submit';
  save.className = 'button compact primary';
  controls.append(save, button('Cancel', () => { form.hidden = true; onCancel(); }));
  form.append(grid, controls);
  const get = (name) => form.elements.namedItem(name);
  let id;

  function updateVisibility() {
    const resolution = get('resolution').value;
    get('save').parentElement.hidden = resolution !== 'save';
    get('proficient').parentElement.hidden = resolution !== 'attack';
    get('bonus').parentElement.hidden = resolution === 'direct';
    get('bonus').min = resolution === 'save' ? '0' : '-99';
  }

  function open(config) {
    const weapon = kind === 'weapon';
    const spell = kind === 'spell';
    form.reset();
    id = config?.id ?? crypto.randomUUID();
    const defaults = { name: '', resolution: weapon ? 'attack' : 'direct', ability: weapon ? 'str' : spell ? 'spell' : '',
      proficient: weapon || spell, save: 'dex', bonus: '', outcome: 'damage', formula: '', addAbility: weapon,
        condition: '', rounds: '', text: '', ...(canAuthorRulings && { rulingTitle: '', ruling: '', rulingDate: '' }), ...(spell && { level: 0 }) };
    for (const [key, fallback] of Object.entries(defaults)) {
      const input = get(key);
      const value = config?.[key] ?? fallback;
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
    }
    updateVisibility();
    form.hidden = false;
    get('name').focus();
  }

  get('resolution').addEventListener('change', updateVisibility);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = new FormData(form);
    const resolution = input.get('resolution');
    save.disabled = true;
    try {
      const config = { id, kind, name: input.get('name'), resolution, ability: input.get('ability'),
        proficient: input.has('proficient'), addAbility: input.has('addAbility'), outcome: input.get('outcome'),
        formula: input.get('formula'), condition: input.get('condition'), text: input.get('text'),
        ...(canAuthorRulings && { rulingTitle: input.get('rulingTitle'), ruling: input.get('ruling'), rulingDate: input.get('rulingDate') }),
        level: Number(input.get('level') || 0), save: input.get('save'),
        ...(resolution !== 'direct' && input.get('bonus') && { bonus: Number(input.get('bonus')) }),
        ...(input.get('rounds') && { rounds: Number(input.get('rounds')) }) };
      await onSave(config);
      form.hidden = true;
      onCancel();
    } catch (error) { form.dispatchEvent(new CustomEvent('action-error', { detail: error.message })); }
    finally { save.disabled = false; }
  });
  return { form, open };
}

function attachDrag(control, characterId, actionId) {
  control.draggable = true;
  control.addEventListener('dragstart', (event) => {
    event.dataTransfer.setData(actionTransfer, JSON.stringify({ characterId, actionId }));
    event.dataTransfer.effectAllowed = 'copy';
  });
}

function slotEditor() {
  const panel = make('details');
  panel.className = 'sheet-slot-editor';
  const summary = make('summary', 'Spell slots');
  const slots = make('div');
  slots.className = 'sheet-slots';
  for (let level = 1; level <= 9; level += 1) {
    const row = make('div');
    row.append(make('strong', `Level ${level}`));
    for (const [key, label] of [[slotKey(level), 'Maximum'], [usedSlotKey(level), 'Used']]) {
      const wrapper = field(key, label, { type: 'number', min: '0', max: '99', step: '1' });
      wrapper.lastElementChild.dataset.field = key;
      wrapper.lastElementChild.setAttribute('aria-label', `${label} level ${level} spell slots`);
      row.append(wrapper);
    }
    slots.append(row);
  }
  panel.append(summary, slots);
  return {
    panel,
    render(fields) {
      const available = [];
      for (let level = 1; level <= 9; level += 1) {
        const { max, used, automatic } = spellSlots(fields, level);
        slots.querySelector(`[data-field="${slotKey(level)}"]`).placeholder = String(automatic);
        slots.querySelector(`[data-field="${usedSlotKey(level)}"]`).placeholder = '0';
        if (max) available.push(`L${level} ${max - used}/${max}`);
      }
      summary.textContent = `Spell slots${available.length ? ' · ' + available.join(' · ') : ''}`;
    },
  };
}

function restEditor(getFields, onRun) {
  const panel = make('details');
  panel.className = 'sheet-slot-editor';
  const summary = make('summary', 'Rest and recovery');
  const availability = make('p');
  availability.className = 'field-help';
  const diceField = field('rest-hit-dice', 'Hit dice to spend on a short rest', { type: 'number', min: '0', step: '1', value: '0' });
  const dice = diceField.lastElementChild;
  const controls = make('div');
  controls.className = 'sheet-action-buttons';
  const short = button('Short rest', () => {
    if (dice.reportValidity()) void rest('rest:short', dice.valueAsNumber || 0);
  });
  const long = button('Long rest', () => void rest('rest:long', 0));
  short.dataset.rest = 'short';
  long.dataset.rest = 'long';
  controls.append(short, long);
  panel.append(summary, availability, diceField, controls);
  let pending = false;

  function render(fields) {
    const { total, available, size } = hitDicePool(fields);
    const hasMaxHp = Number(fields.maxHp) > 0;
    const max = hasMaxHp ? available : 0;
    const needsMaxHp = available > 0 && !hasMaxHp;
    availability.textContent = total ? `${available}/${total} hit dice available (d${size})${needsMaxHp ? ' · Set maximum HP to spend dice' : ''}`
      : 'Set the class or enter hit dice such as 5d8 to track them.';
    dice.max = String(max);
    if (Number(dice.value) > max) dice.value = String(max);
    dice.disabled = pending || !max;
    short.disabled = long.disabled = pending;
  }

  async function rest(action, amount) {
    pending = true;
    render(getFields());
    try { await onRun(action, amount); }
    finally {
      pending = false;
      if (panel.isConnected) render(getFields());
    }
  }

  return { panel, render };
}

export function setupSheetActions(sheet, characterId, { getFields, onEdit, onRun, onPin, setStatus, canAuthorRulings = false }) {
  let previousActions;
  const slots = slotEditor();
  const rests = restEditor(getFields, onRun);
  const panels = new Map();
  const spellPanel = sheet.querySelector('[data-pane="Spells"]');
  spellPanel.prepend(slots.panel);
  const castAt = choice('cast-at', 'Cast with', [['0', 'Lowest available slot']]);
  castAt.hidden = true;
  spellPanel.append(castAt);

  function activation(label, actionId, level = 0) {
    const row = make('div');
    row.className = 'sheet-action-buttons';
    const use = button(label, () => onRun(actionId, level ? Number(castAt.lastElementChild.value) : 0));
    use.dataset.useSheetAction = actionId;
    attachDrag(use, characterId, actionId);
    const pin = button('Pin', () => onPin(actionId));
    pin.setAttribute('aria-label', `Pin ${label} to the hotbar`);
    row.append(use, pin);
    return row;
  }

  async function save(config) {
    const list = parseActions(getFields().actions);
    const index = list.findIndex(({ id }) => id === config.id);
    if (index < 0) list.push(config);
    else list[index] = config;
    await onEdit('actions', JSON.stringify(list));
    setStatus('Action saved.');
  }

  for (const [kind, name, heading] of [['weapon', 'Combat', 'Weapons'], ['feature', 'Features', 'Usable features'], ['spell', 'Spells', 'Castable spells']]) {
    const section = make('section');
    section.className = 'sheet-actions';
    const list = make('ul');
    const editor = actionEditor(kind, save, () => add.focus(), canAuthorRulings);
    const add = button(`Add ${actionKinds[kind].toLowerCase()}`, () => editor.open());
    add.dataset.addSheetAction = kind;
    editor.form.addEventListener('action-error', (event) => setStatus(event.detail));
    section.append(make('h3', heading), list, add, editor.form);
    const pane = sheet.querySelector(`[data-pane="${name}"]`);
    if (kind === 'weapon') pane.prepend(activation('Roll initiative', 'initiative'), rests.panel, section);
    else if (kind === 'spell') castAt.after(section);
    else pane.prepend(section);
    panels.set(kind, { list, editor });
  }

  return {
    render(fields) {
      slots.render(fields);
      rests.render(fields);
      const select = castAt.lastElementChild;
      const availableLevels = Array.from({ length: 9 }, (_, i) => i + 1).filter((level) => {
        const { max, used } = spellSlots(fields, level);
        return max > used;
      });
      const selected = select.value;
      if (select.dataset.levels !== availableLevels.join(',')) {
        select.dataset.levels = availableLevels.join(',');
        select.replaceChildren(new Option('Lowest available slot', '0'), ...availableLevels.map((level) => new Option(`Level ${level}`, level)));
        if (availableLevels.includes(Number(selected))) select.value = selected;
      }
      if (fields.actions === previousActions) return;
      previousActions = fields.actions;
      const actions = parseActions(fields.actions);
      castAt.hidden = !actions.some(({ level }) => level > 0);
      for (const [kind, { list, editor }] of panels) {
        list.replaceChildren(...actions.filter((action) => action.kind === kind).map((action) => {
          const item = make('li');
          const label = kind === 'spell' ? `Cast ${action.name}` : `Use ${action.name}`;
          const row = activation(label, action.id, action.level);
          row.append(button('Edit', () => editor.open(action)), button('Remove', async () => {
            try {
              const remaining = parseActions(getFields().actions).filter(({ id }) => id !== action.id);
              await onEdit('actions', JSON.stringify(remaining));
              setStatus('Action removed.');
            } catch (error) { setStatus(error.message); }
          }));
          item.append(row);
          const detail = [action.level ? `Level ${action.level}` : kind === 'spell' ? 'Cantrip' : '', action.formula, action.condition].filter(Boolean);
          if (detail.length) item.append(make('small', detail.join(' · ')));
          if (action.ruling || action.rulingTitle) {
            const ruling = make('p', `${action.rulingTitle ? `${action.rulingTitle}${action.ruling ? ': ' : ''}` : 'House ruling: '}${action.ruling ?? ''}${action.rulingDate ? ` (${action.rulingDate})` : ''}`);
            ruling.className = 'sheet-action-ruling';
            item.append(ruling);
          }
          return item;
        }));
      }
    },
  };
}

export function setupCharacterHotbar(mount, context, getAction, run) {
  const list = mount.querySelector('ul');
  const status = mount.querySelector('output');
  const arrange = mount.querySelector('#character-hotbar-arrange');
  const dialog = document.getElementById('character-hotbar-dialog');
  const order = document.getElementById('character-hotbar-order');
  const orderStatus = document.getElementById('character-hotbar-order-status');
  const shortcuts = '1234567890';
  let signature;
  let renderedContext;

  function storageKey() { return `tablewild-hotbar:${context()}`; }
  function pins() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey()) ?? '[]');
      return Array.isArray(saved) ? saved.filter((pin) => typeof pin?.characterId === 'string' && typeof pin?.actionId === 'string') : [];
    } catch { return []; }
  }

  function save(next) {
    localStorage.setItem(storageKey(), JSON.stringify(next));
    render();
  }

  function pin(characterId, actionId) {
    const action = getAction(characterId, actionId);
    if (!context() || !action) return;
    const current = pins();
    if (!current.some((item) => item.characterId === characterId && item.actionId === actionId)) {
      save([...current, { characterId, actionId }]);
    }
    status.textContent = `${action.name} pinned.`;
  }

  function unpin(characterId, actionId) {
    save(pins().filter((item) => item.characterId !== characterId || item.actionId !== actionId));
  }

  function changeOrder(pinned, position, offset, label) {
    try {
      if (!offset) {
        const { characterId, actionId } = pinned[position];
        unpin(characterId, actionId);
        orderStatus.textContent = `${label} unpinned.`;
        const row = order.children[Math.min(position, order.children.length - 1)];
        (row?.querySelector('button:not(:disabled)') ?? dialog.querySelector('[data-close]'))?.focus();
        return;
      }
      const destination = position + offset;
      const next = [...pinned];
      [next[position], next[destination]] = [next[destination], next[position]];
      save(next);
      const row = order.children[destination];
      const move = row.querySelector(`[data-offset="${offset}"]`);
      (move.disabled ? row.querySelector('button:not(:disabled)') : move)?.focus();
      const key = shortcuts[destination];
      orderStatus.textContent = key ? `${label} moved to key ${key}.` : `${label} moved to position ${destination + 1}.`;
    } catch (error) { orderStatus.textContent = error.message; }
  }

  function renderOrder(pinned, actions) {
    order.replaceChildren(...actions.map((action, position) => {
      const row = make('li');
      const label = action ? `${action.character} · ${action.name}` : 'Unavailable action';
      const title = make('span', label);
      title.className = 'hotbar-order-label';
      const key = shortcuts[position];
      if (key) {
        const cap = make('kbd', key);
        cap.className = 'hotbar-key';
        title.prepend(cap, ' ');
      }
      const controls = make('div');
      controls.className = 'hotbar-order-controls';
      const earlier = button('Move earlier', () => changeOrder(pinned, position, -1, label));
      earlier.dataset.offset = '-1';
      earlier.disabled = position === 0;
      earlier.setAttribute('aria-label', `Move ${label} earlier`);
      const later = button('Move later', () => changeOrder(pinned, position, 1, label));
      later.dataset.offset = '1';
      later.disabled = position === pinned.length - 1;
      later.setAttribute('aria-label', `Move ${label} later`);
      const remove = button('Unpin', () => changeOrder(pinned, position, 0, label));
      remove.setAttribute('aria-label', `Unpin ${label}`);
      controls.append(earlier, later, remove);
      row.append(title, controls);
      return row;
    }));
  }

  function render() {
    const key = context();
    if (renderedContext !== key) {
      renderedContext = key;
      signature = null;
      status.textContent = '';
      if (dialog.open) dialog.close();
    }
    mount.hidden = !key;
    if (!key) return;
    const pinned = pins();
    const actions = pinned.map(({ characterId, actionId }) => getAction(characterId, actionId));
    const next = JSON.stringify([pinned, actions]);
    if (signature === next) return;
    signature = next;
    arrange.hidden = !pinned.length;
    if (dialog.open) renderOrder(pinned, actions);
    list.replaceChildren(...actions.flatMap((action, position) => {
      if (!action) return [];
      const { characterId, actionId } = pinned[position];
      const { name, character } = action;
      const item = make('li');
      const control = button('', async () => {
        if (key !== context()) return;
        control.disabled = true;
        try {
          const message = await run(characterId, actionId);
          if (key === context()) status.textContent = message;
        } catch (error) {
          if (key === context()) status.textContent = error.message;
        }
        finally { control.disabled = false; }
      });
      control.title = `${character} · ${name}`;
      control.setAttribute('aria-label', `${name} · ${character}`);
      control.dataset.hotbarAction = actionId;
      const label = make('span', name);
      label.className = 'hotbar-action-label';
      const shortcut = shortcuts[position];
      if (shortcut) {
        const cap = make('kbd', shortcut);
        cap.className = 'hotbar-key';
        cap.setAttribute('aria-hidden', 'true');
        control.append(cap, ' ');
        control.setAttribute('aria-keyshortcuts', shortcut);
        control.dataset.hotbarShortcut = shortcut;
      }
      control.append(label);
      const remove = button('×', () => {
        try { unpin(characterId, actionId); }
        catch (error) { status.textContent = error.message; }
      });
      remove.setAttribute('aria-label', `Unpin ${name}`);
      item.append(control, remove);
      return item;
    }));
    mount.querySelector('.hotbar-empty').hidden = Boolean(list.children.length);
  }

  arrange.addEventListener('click', () => {
    if (!context()) return;
    const pinned = pins();
    if (!pinned.length) return;
    renderOrder(pinned, pinned.map(({ characterId, actionId }) => getAction(characterId, actionId)));
    orderStatus.textContent = '';
    dialog.showModal();
  });

  window.addEventListener('storage', (event) => {
    if (event.storageArea === localStorage && (event.key === storageKey() || event.key === null)) render();
  });

  function accepts(event) { return event.dataTransfer.types.includes(actionTransfer); }
  mount.addEventListener('dragover', (event) => {
    if (!accepts(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    mount.classList.add('hotbar-drop');
  });
  mount.addEventListener('dragleave', (event) => {
    if (!mount.contains(event.relatedTarget)) mount.classList.remove('hotbar-drop');
  });
  mount.addEventListener('drop', (event) => {
    mount.classList.remove('hotbar-drop');
    if (!accepts(event)) return;
    event.preventDefault();
    try {
      const { characterId, actionId } = JSON.parse(event.dataTransfer.getData(actionTransfer));
      pin(characterId, actionId);
    } catch (error) { status.textContent = error.message; }
  });
  return { pin, render, pins,
    runShortcut(key, repeat) {
      if (!/^[0-9]$/.test(key) || !context() || mount.hidden || !mount.getClientRects().length) return false;
      const control = list.querySelector(`[data-hotbar-shortcut="${key}"]`);
      if (!control) return false;
      if (!repeat && !control.disabled) control.click();
      return true;
    },
    restorePins(items) {
      if (!context()) return;
      try { save(items.filter(({ characterId, actionId }) => getAction(characterId, actionId)).slice(0, 12)); }
      catch { render(); }
    },
  };
}
