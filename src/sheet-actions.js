import { abilities, spellSlots } from '../supabase/functions/tablewild-live/character-data.js';
import { actionKinds, parseActions, slotKey, usedSlotKey } from '../supabase/functions/tablewild-live/action-data.js';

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

export function setupSheetActions(sheet, characterId, { getFields, onEdit, onRun, onPin, setStatus, canAuthorRulings = false }) {
  let previousActions;
  const slots = slotEditor();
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
    if (kind === 'weapon') pane.prepend(activation('Roll initiative', 'initiative'), section);
    else if (kind === 'spell') castAt.after(section);
    else pane.prepend(section);
    panels.set(kind, { list, editor });
  }

  return {
    render(fields) {
      slots.render(fields);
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
  let signature;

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
      save([...current.filter((item) => getAction(item.characterId, item.actionId)), { characterId, actionId }]);
    }
    status.textContent = `${action.name} pinned.`;
  }

  function render() {
    const key = context();
    mount.hidden = !key;
    if (!key) return;
    const actions = pins().flatMap(({ characterId, actionId }) => {
      const action = getAction(characterId, actionId);
      return action ? [{ characterId, actionId, name: action.name, character: action.character }] : [];
    });
    const next = JSON.stringify([key, actions]);
    if (signature === next) return;
    signature = next;
    list.replaceChildren(...actions.map(({ characterId, actionId, name, character }) => {
      const item = make('li');
      const control = button(name, async () => {
        control.disabled = true;
        try { status.textContent = await run(characterId, actionId); }
        catch (error) { status.textContent = error.message; }
        finally { control.disabled = false; }
      });
      control.title = character;
      control.dataset.hotbarAction = actionId;
      const remove = button('×', () => {
        try { save(pins().filter((item) => item.characterId !== characterId || item.actionId !== actionId)); }
        catch (error) { status.textContent = error.message; }
      });
      remove.setAttribute('aria-label', `Unpin ${name}`);
      item.append(control, remove);
      return item;
    }));
    mount.querySelector('.hotbar-empty').hidden = actions.length > 0;
  }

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
    restorePins(items) {
      if (!context()) return;
      try { save(items.filter(({ characterId, actionId }) => getAction(characterId, actionId)).slice(0, 12)); }
      catch { render(); }
    },
  };
}
