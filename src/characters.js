import { abilities, characterFields, checkBonus, checkTraining, customCheckKeys, customCheckLimits, modifier, parseCustomCheck, proficiencyBonus, saveKey, skillKey, skills, spellcastingAbility, standardClasses } from '../supabase/functions/tablewild-live/character-data.js';
import { parseActions } from '../supabase/functions/tablewild-live/action-data.js';
import { setupCharacterHotbar, setupSheetActions } from './sheet-actions.js';

const $ = (id) => document.getElementById(id);
const sections = {
  Overview: ['name', 'className', 'subclass', 'species', 'background', 'level', 'alignment', 'xp', 'playerName'],
  Combat: ['hp', 'maxHp', 'tempHp', 'ac', 'initiative', 'speed', 'proficiency', 'passive', 'hitDice', 'inspiration', 'deathSuccess', 'deathFailure', 'attacks'],
  Features: ['features', 'proficiencies', 'equipment', 'currency'],
  Spells: ['spellAbility', 'spellDc', 'spellAttack', 'spells'],
  Notes: ['personality', 'appearance', 'notes'],
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function classPicker(input) {
  const panel = element('div', 'sheet-field class-picker');
  const choice = element('select');
  choice.dataset.classChoice = '';
  choice.append(new Option('Choose a class', ''), ...Object.keys(standardClasses).map((name) => new Option(name, name)),
    new Option('Homebrew / custom', 'custom'));
  const label = element('label', '', 'Class');
  label.append(choice);
  const manual = element('label', '', 'Custom class');
  input.maxLength = characterFields.className.limit;
  input.dataset.classValue = '';
  manual.append(input);
  manual.hidden = true;
  panel.append(label, manual);
  choice.addEventListener('change', () => {
    manual.hidden = choice.value !== 'custom';
    if (!manual.hidden) {
      if (Object.hasOwn(standardClasses, input.value)) input.value = '';
      input.focus();
      return;
    }
    input.value = choice.value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  return panel;
}

function field(key, { compact = false } = {}) {
  const { label, limit, min, max, multiline } = characterFields[key];
  const wrapper = element('label', multiline ? 'sheet-field sheet-field-wide' : 'sheet-field');
  const title = element('span', compact ? 'campaign-sr-only' : '', label);
  const input = element(multiline ? 'textarea' : 'input');
  input.dataset.field = key;
  if (key === 'className') return classPicker(input);
  input.required = key === 'name';
  if (limit) input.maxLength = limit;
  if (min !== undefined) {
    input.type = 'number';
    input.min = min;
    input.max = max;
    input.step = 1;
  }
  if (multiline) input.rows = 5;
  wrapper.append(title, input);
  return wrapper;
}

function checkRow(label, ability, key, grades) {
  const row = element('div', 'sheet-check-row');
  const select = element('select');
  select.dataset.field = key;
  select.setAttribute('aria-label', label + ' proficiency');
  select.append(...grades.map((name, index) => new Option(name, String(index))));
  const roll = element('button', 'button compact sheet-roll', label);
  roll.type = 'button';
  roll.dataset.roll = key;
  roll.dataset.ability = ability;
  roll.dataset.rollLabel = label;
  roll.append(element('strong', 'sheet-roll-value'));
  const override = field(key + ':bonus', { compact: true });
  override.lastElementChild.placeholder = 'Auto';
  override.title = 'Optional bonus override';
  row.append(roll, select, override);
  return row;
}

function buildChecks(panel) {
  for (const [label, entries, grades] of [
    ['Saving throws', Object.entries(abilities).map(([key, name]) => [name, key, saveKey(key)]), ['Untrained', 'Proficient']],
    ['Skills', Object.entries(skills).map(([name, ability]) => [name, ability, skillKey(name)]), ['Untrained', 'Proficient', 'Expertise']],
  ]) {
    panel.append(element('h3', '', label));
    for (const [name, ability, key] of entries) panel.append(checkRow(name, ability, key, grades));
  }
}

function buildSheet(node) {
  const tabs = node.querySelector('.sheet-tabs');
  const content = node.querySelector('.sheet-content');
  for (const name of ['Overview', 'Checks', 'Combat', 'Features', 'Spells', 'Notes']) {
    const tab = element('button', 'sheet-tab', name);
    tab.type = 'button';
    tab.dataset.section = name;
    tab.setAttribute('aria-pressed', String(name === 'Overview'));
    const pane = element('section', 'sheet-pane');
    pane.dataset.pane = name;
    pane.hidden = name !== 'Overview';
    if (name === 'Checks') {
      buildChecks(pane);
    } else {
      const grid = element('div', 'sheet-fields');
      grid.append(...sections[name].map((key) => field(key)));
      pane.append(grid);
    }
    tabs.append(tab);
    content.append(pane);
  }
  const abilityBar = node.querySelector('.sheet-abilities');
  for (const [key, label] of Object.entries(abilities)) {
    const card = element('div', 'sheet-ability');
    const roll = element('button', 'sheet-ability-roll');
    roll.type = 'button';
    roll.dataset.roll = 'ability';
    roll.dataset.ability = key;
    roll.dataset.rollLabel = label;
    roll.setAttribute('aria-label', 'Roll ' + label + ' check');
    roll.append(element('span', '', key.toUpperCase()), element('strong', 'sheet-roll-value'));
    card.append(roll, field(key, { compact: true }));
    abilityBar.append(card);
  }
}

function customCheckButton(label, action, type = 'button') {
  const button = element('button', 'button compact', label);
  button.type = type;
  if (action) button.addEventListener('click', action);
  return button;
}

function buildCustomSheet(sheet, { saveField, rollCheck, report }) {
  sheet.querySelector('.sheet-vitals').hidden = true;
  sheet.querySelector('.sheet-abilities').hidden = true;
  sheet.querySelector('.sheet-tabs').hidden = true;
  const identity = element('div', 'sheet-fields');
  identity.append(field('name'), field('systemName'));
  const checks = element('section', 'sheet-actions custom-checks');
  const header = element('div', 'section-heading first');
  const list = element('ul');
  const empty = element('p', 'field-help', 'No custom checks yet.');
  const add = customCheckButton('Add check', () => {
    const key = customCheckKeys.find((slot) => !fields[slot]);
    if (key) edit(key);
  });
  header.append(element('h3', '', 'Checks and abilities'), add);

  const editor = element('form', 'sheet-action-editor custom-check-editor');
  editor.hidden = true;
  const name = element('input');
  name.maxLength = customCheckLimits.name;
  name.required = true;
  const rating = element('input');
  rating.type = 'number';
  rating.step = '1';
  rating.min = String(-customCheckLimits.rating);
  rating.max = String(customCheckLimits.rating);
  const expression = element('input');
  expression.maxLength = customCheckLimits.expression;
  expression.placeholder = '2d6 + 3';
  const inputs = element('div', 'sheet-fields');
  for (const [text, input] of [['Check name', name], ['Rating', rating], ['Dice expression', expression]]) {
    const label = element('label', 'sheet-field', text);
    label.append(input);
    inputs.append(label);
  }
  const editorMessage = element('p', 'field-help');
  editorMessage.setAttribute('role', 'status');
  const submit = customCheckButton('Save check', null, 'submit');
  const cancel = customCheckButton('Cancel', () => hideEditor());
  const remove = customCheckButton('Remove check', () => {
    if (confirm('Remove this custom check?')) void save('');
  });
  const actions = element('div', 'sheet-action-buttons');
  actions.append(submit, cancel, remove);
  editor.append(inputs, element('p', 'field-help', 'Enter a rating, a dice expression, or both.'), editorMessage, actions);
  checks.append(header, empty, list, editor);
  sheet.querySelector('.sheet-content').append(identity, checks, field('notes'));

  let fields = {};
  let signature;
  let editing = null;
  let saving = false;

  function edit(key) {
    if (saving) return;
    const source = fields[key] ?? '';
    const check = source ? parseCustomCheck(source) : null;
    editing = { key, source };
    name.value = check?.name ?? '';
    rating.value = check?.rating ?? '';
    expression.value = check?.expression ?? '';
    remove.hidden = !check;
    editorMessage.textContent = '';
    editor.hidden = false;
    name.focus();
  }

  function hideEditor() {
    const key = editing?.key;
    editing = null;
    editor.hidden = true;
    (list.querySelector(`[data-edit-check="${key}"]`) ?? add).focus({ preventScroll: true });
  }

  async function save(value) {
    if (!editing || saving) return;
    const { key, source } = editing;
    if ((fields[key] ?? '') !== source) {
      editorMessage.textContent = 'This check changed. Close the editor and reopen the check before saving.';
      return;
    }
    saving = true;
    submit.disabled = cancel.disabled = remove.disabled = true;
    editorMessage.textContent = '';
    try {
      await saveField(key, value);
      hideEditor();
      report(value ? 'Check saved.' : 'Check removed.');
    } catch (error) {
      editing.source = fields[key] ?? '';
      editorMessage.textContent = error.message;
    } finally {
      saving = false;
      submit.disabled = cancel.disabled = remove.disabled = false;
    }
  }

  editor.addEventListener('submit', (event) => {
    event.preventDefault();
    void save(JSON.stringify({ name: name.value, rating: rating.value === '' ? null : rating.valueAsNumber, expression: expression.value }));
  });

  return {
    render(nextFields) {
      fields = nextFields;
      const checks = customCheckKeys.flatMap((key) => fields[key] ? [[key, fields[key]]] : []);
      const next = JSON.stringify(checks);
      if (signature === next) return;
      signature = next;
      add.disabled = checks.length === customCheckKeys.length;
      empty.hidden = Boolean(checks.length);
      const active = document.activeElement;
      const focused = list.contains(active) ? active.dataset.editCheck ?? active.dataset.rollCheck : null;
      list.replaceChildren(...checks.map(([key, value]) => {
        const { name, rating, expression } = parseCustomCheck(value);
        const row = element('li', 'custom-check-row');
        const detail = element('div');
        detail.append(element('strong', '', name), element('small', '', [rating === null ? '' : `Rating ${rating}`, expression].filter(Boolean).join(' · ')));
        const controls = element('div', 'sheet-action-buttons');
        if (expression) {
          const roll = customCheckButton('Roll', () => void rollCheck(name, expression));
          roll.dataset.rollCheck = key;
          roll.setAttribute('aria-label', `Roll ${name}`);
          controls.append(roll);
        }
        const change = customCheckButton('Edit', () => edit(key));
        change.dataset.editCheck = key;
        change.setAttribute('aria-label', `Edit ${name}`);
        controls.append(change);
        row.append(detail, controls);
        return row;
      }));
      if (focused) {
        const attribute = active.hasAttribute('data-roll-check') ? 'data-roll-check' : 'data-edit-check';
        (list.querySelector(`[${attribute}="${focused}"]`) ?? add).focus({ preventScroll: true });
      }
    },
  };
}

const signed = (value) => value < 0 ? String(value) : '+' + value;
const bonus = (fields, key, ability) => key === 'ability' ? modifier(fields, ability) : checkBonus(fields, key, ability);

export function setupCharacters({ isGM, floatingWindows, onCreate, onEdit, onOwner, onRemove, onRoll, onAction, hotbarContext }) {
  const list = $('character-list');
  const open = new Map();
  const controllers = new WeakMap();
  const pendingActions = new Set();
  let entries = new Map();
  let players = [];
  let lastOpened = null;

  const hotbar = setupCharacterHotbar($('character-hotbar'), hotbarContext, (characterId, actionId) => {
    const fields = entries.get(characterId)?.fields;
    if (!fields || fields.sheetType === 'custom') return null;
    const action = actionId === 'initiative' ? { name: 'Initiative' } : parseActions(fields.actions).find(({ id }) => id === actionId);
    return action ? { name: action.name, character: fields.name } : null;
  }, runAction);

  async function runAction(characterId, actionId, slot) {
    const key = `${characterId}:${actionId}`;
    if (pendingActions.has(key)) throw new Error('This action is already being used.');
    pendingActions.add(key);
    try { return await onAction(characterId, actionId, slot); }
    finally { pendingActions.delete(key); }
  }

  function closeSheet(id) {
    const window = open.get(id);
    if (!window) return;
    if (window.contains(document.activeElement)) document.activeElement.blur();
    if (!window.isConnected) return;
    window.remove();
    open.delete(id);
    if (!$('characters-panel').hidden) {
      (list.querySelector(`[data-character-id="${id}"]`) ?? $('characters-tab')).focus({ preventScroll: true });
    } else {
      $('viewport').focus({ preventScroll: true });
    }
  }

  function updateSheet(window, character) {
    const { fields } = character;
    const custom = fields.sheetType === 'custom';
    window.querySelector('h2').textContent = fields.name;
    window.querySelector('.sheet-monogram').textContent = fields.name.split(/\s+/u).slice(0, 2).map((word) => Array.from(word)[0]).join('').toUpperCase();
    window.querySelector('.sheet-subtitle').textContent = custom ? fields.systemName || 'Custom system'
      : [fields.species, fields.className, fields.level && `Level ${fields.level}`].filter(Boolean).join(' · ');
    for (const input of window.querySelectorAll('[data-field]')) {
      const key = input.dataset.field;
      const value = fields[key] ?? (input.tagName === 'SELECT' ? String(checkTraining(fields, key)) : '');
      if (input !== document.activeElement && input.value !== value) input.value = value;
    }
    if (!custom) {
      window.querySelector('.sheet-hp').textContent = fields.maxHp ? `${fields.hp ?? fields.maxHp}/${fields.maxHp}` : fields.hp ?? '—';
      window.querySelector('.sheet-ac').textContent = fields.ac ?? '—';
      window.querySelector('.sheet-prof').textContent = signed(proficiencyBonus(fields));
      const classInput = window.querySelector('[data-class-value]');
      if (classInput !== document.activeElement) {
        const value = fields.className ?? '';
        const choice = window.querySelector('[data-class-choice]');
        const standard = Object.keys(standardClasses).find((name) => name.toLowerCase() === value.toLowerCase());
        choice.value = standard ?? (value ? 'custom' : '');
        classInput.parentElement.hidden = choice.value !== 'custom';
      }
      const spellAbility = spellcastingAbility(fields);
      window.querySelector('[data-field="spellAbility"]').placeholder = abilities[spellAbility] ?? 'Choose an ability';
      window.querySelector('[data-field="spellDc"]').placeholder = String(8 + proficiencyBonus(fields) + modifier(fields, spellAbility));
      window.querySelector('[data-field="spellAttack"]').placeholder = signed(proficiencyBonus(fields) + modifier(fields, spellAbility));
      for (const roll of window.querySelectorAll('[data-roll]')) {
        roll.querySelector('.sheet-roll-value').textContent = signed(bonus(fields, roll.dataset.roll, roll.dataset.ability));
      }
    }
    if (isGM) {
      const owner = window.querySelector('[data-sheet-owner]');
      const options = [new Option('GM only', ''), ...players.map(({ id, name }) => new Option(name, id))];
      if (character.ownerId && !players.some(({ id }) => id === character.ownerId)) options.push(new Option('Unlisted player', character.ownerId));
      const sameOptions = options.length === owner.options.length && options.every((option, index) =>
        option.value === owner.options[index].value && option.text === owner.options[index].text);
      if (!sameOptions) owner.replaceChildren(...options);
      owner.value = character.ownerId ?? '';
    }
    controllers.get(window)?.render(fields);
  }

  async function rollFromSheet(id, status, label, formula) {
    const character = entries.get(id);
    if (!character) return;
    const result = await onRoll(formula, character.fields.name + ' · ' + label);
    if (result) status.textContent = `${label} · ${result.total} (${result.detail})`;
    else if (result === null) status.textContent = 'Blind roll sent to the GM.';
    else status.textContent = 'Roll could not be sent. See the Dice panel.';
  }

  function openSheet(id) {
    const character = entries.get(id);
    if (!character) return;
    lastOpened = id;
    const existing = open.get(id);
    if (existing) {
      floatingWindows.focus(existing);
      return;
    }
    const window = $('character-sheet-template').content.firstElementChild.cloneNode(true);
    const heading = window.querySelector('h2');
    heading.id = 'character-heading-' + id;
    window.setAttribute('aria-labelledby', heading.id);
    const status = window.querySelector('.sheet-status');
    if (character.fields.sheetType === 'custom') {
      window.dataset.sheetType = 'custom';
      controllers.set(window, buildCustomSheet(window, {
        saveField: (field, value) => onEdit(id, field, value),
        rollCheck: (label, formula) => rollFromSheet(id, status, label, formula),
        report: (message) => { status.textContent = message; },
      }));
    } else {
      buildSheet(window);
      controllers.set(window, setupSheetActions(window, id, {
        getFields: () => entries.get(id).fields,
        onEdit: (field, value) => onEdit(id, field, value),
        onRun: async (actionId, slot) => {
          try { status.textContent = await runAction(id, actionId, slot); }
          catch (error) { status.textContent = error.message; }
        },
        onPin: (actionId) => {
          try { hotbar.pin(id, actionId); status.textContent = 'Pinned to the hotbar.'; }
          catch (error) { status.textContent = error.message; }
        },
        canAuthorRulings: isGM,
        setStatus: (value) => { status.textContent = value; },
      }));
    }
    updateSheet(window, character);
    open.set(id, window);
    floatingWindows.mount(window, { onClose: () => closeSheet(id) });
    window.addEventListener('change', async (event) => {
      const input = event.target;
      try {
        if (input.dataset.field) {
          if (input.validity?.badInput) throw new Error('Enter a whole number.');
          const pending = onEdit(id, input.dataset.field, input.value);
          if (pending) {
            status.textContent = 'Saving…';
            await pending;
          }
          status.textContent = 'Updated';
        } else if (input.hasAttribute('data-sheet-owner') && isGM) {
          onOwner(id, input.value || null);
          status.textContent = 'Access updated';
        }
      } catch (error) {
        status.textContent = error.message;
        if (input.dataset.field) input.value = entries.get(id)?.fields[input.dataset.field] ?? (input.tagName === 'SELECT' ? '0' : '');
      }
    });
    window.addEventListener('click', async (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const { section, roll, ability, rollLabel } = button.dataset;
      if (section) {
        for (const tab of window.querySelectorAll('[data-section]')) tab.setAttribute('aria-pressed', String(tab === button));
        for (const pane of window.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== section;
      } else if (roll) {
        const value = bonus(entries.get(id).fields, roll, ability);
        await rollFromSheet(id, status, rollLabel, `d20${value < 0 ? ' - ' + Math.abs(value) : value ? ' + ' + value : ''}`);
      } else if (button.hasAttribute('data-sheet-delete') && isGM && confirm('Delete this character sheet from the campaign?')) {
        onRemove(id);
      }
    });
  }

  function render(characters, campaignPlayers) {
    const unchanged = characters.length === entries.size && characters.every((item) => {
      const old = entries.get(item.id);
      return old?.ownerId === item.ownerId && JSON.stringify(old.fields) === JSON.stringify(item.fields);
    });
    const samePlayers = players.length === campaignPlayers.length && players.every((player, index) =>
      player.id === campaignPlayers[index].id && player.name === campaignPlayers[index].name);
    if (unchanged && samePlayers) { hotbar.render(); return; }
    players = campaignPlayers;
    entries = new Map(characters.map((item) => [item.id, item]));
    hotbar.render();
    for (const [id, window] of [...open]) {
      const character = entries.get(id);
      if (character && character.fields.sheetType === window.dataset.sheetType) updateSheet(window, character);
      else {
        closeSheet(id);
        if (character) openSheet(id);
      }
    }
    const focused = document.activeElement?.dataset.characterId;
    $('characters-empty').hidden = characters.length > 0;
    list.replaceChildren(...characters.map(({ id, fields, ownerId }) => {
      const item = element('li');
      const button = element('button', 'button handout-row');
      button.type = 'button';
      button.dataset.characterId = id;
      button.append(element('span', '', fields.name));
      if (isGM) button.append(element('small', '', players.find((player) => player.id === ownerId)?.name ?? 'GM only'));
      button.addEventListener('click', () => openSheet(id));
      item.append(button);
      return item;
    }));
    if (focused) (list.querySelector(`[data-character-id="${focused}"]`) ?? $('characters-tab')).focus({ preventScroll: true });
  }

  const classInput = element('input');
  const createForm = $('character-new-form');
  const type = $('character-new-type');
  const classForm = classPicker(classInput);
  createForm.append(classForm);
  type.addEventListener('change', () => { classForm.hidden = type.value === 'custom'; });
  createForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = $('character-new-name');
    try {
      const id = onCreate(type.value === 'custom' ? { name: name.value, sheetType: 'custom' }
        : { name: name.value, className: classInput.value });
      createForm.reset();
      classForm.hidden = false;
      classInput.parentElement.hidden = true;
      openSheet(id);
    } catch (error) {
      $('character-import-status').textContent = error.message;
    }
  });
  const importInput = $('character-pdf');
  $('character-import').addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async () => {
    const file = importInput.files[0];
    if (!isGM || !file) return;
    const status = $('character-import-status');
    const button = $('character-import');
    importInput.value = '';
    button.disabled = true;
    status.textContent = 'Reading PDF…';
    try {
      const { importCharacterPdf } = await import('./character-pdf.js');
      const fields = await importCharacterPdf(file);
      const id = onCreate(fields);
      status.textContent = 'PDF imported. Review the sheet before play.';
      openSheet(id);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  return { render, openSheet, has: (id) => entries.has(id), runHotbarShortcut: hotbar.runShortcut,
    captureHandoff: () => ({ characterId: open.has(lastOpened) ? lastOpened : null, hotbarPins: hotbar.pins().slice(0, 12) }),
    restoreHandoff: ({ characterId, hotbarPins }) => {
      if (hotbarPins?.length) hotbar.restorePins(hotbarPins);
      if (characterId) openSheet(characterId);
    },
  };
}
