import { SESSION_PLAN_LIMIT, SESSION_PLAN_NAME_LIMIT } from './storage.js';

export function setupSessionPlans(section, changePlan) {
  const mount = document.createElement('div');
  mount.className = 'scene-editor';
  const label = document.createElement('label');
  label.textContent = 'Active plan';
  const select = document.createElement('select');
  select.id = 'session-plan-select';
  label.htmlFor = select.id;
  label.append(select);

  function button(text, extra = '') {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = `button compact${extra ? ` ${extra}` : ''}`;
    control.textContent = text;
    return control;
  }

  const actions = document.createElement('div');
  actions.className = 'scene-management';
  const add = button('New plan');
  const branch = button('Branch plan');
  const rename = button('Rename');
  const remove = button('Delete plan', 'danger');
  actions.append(add, branch, rename, remove);

  const editor = document.createElement('form');
  editor.hidden = true;
  const name = document.createElement('input');
  name.maxLength = SESSION_PLAN_NAME_LIMIT;
  name.required = true;
  name.id = 'session-plan-name';
  const nameLabel = document.createElement('label');
  nameLabel.htmlFor = name.id;
  nameLabel.textContent = 'Plan name';
  nameLabel.append(name);
  const editorRow = document.createElement('div');
  editorRow.className = 'input-action';
  const save = button('Save plan', 'primary');
  save.type = 'submit';
  const cancel = button('Cancel', 'quiet');
  editorRow.append(save, cancel);
  editor.append(nameLabel, editorRow);

  mount.append(label, actions, editor);
  section.querySelector('summary').after(mount);
  let plans;
  let mode;
  let opener;
  let busy = false;

  function closeEditor() {
    editor.hidden = true;
    opener?.setAttribute('aria-expanded', 'false');
    mode = null;
    opener = null;
  }

  function openEditor(action, control) {
    if (busy) return;
    closeEditor();
    mode = action;
    opener = control;
    opener.setAttribute('aria-expanded', 'true');
    name.value = action === 'rename' ? plans.name : '';
    save.textContent = { new: 'Create plan', branch: 'Create branch', rename: 'Save name' }[action];
    editor.hidden = false;
    name.focus();
    name.select();
  }

  async function run(change) {
    if (busy) return false;
    busy = true;
    try {
      return await changePlan(change);
    } finally {
      busy = false;
    }
  }

  editor.id = 'session-plan-editor';
  for (const [control, action] of [[add, 'new'], [branch, 'branch'], [rename, 'rename']]) {
    control.setAttribute('aria-controls', editor.id);
    control.setAttribute('aria-expanded', 'false');
    control.addEventListener('click', () => openEditor(action, control));
  }
  select.addEventListener('change', async () => {
    closeEditor();
    if (!await run({ action: 'switch', id: select.value })) select.value = plans.id;
    select.focus({ preventScroll: true });
  });
  remove.addEventListener('click', async () => {
    if (!window.confirm(`Delete the session plan “${plans.name}”?`)) return;
    closeEditor();
    if (await run({ action: 'delete' })) select.focus({ preventScroll: true });
  });
  editor.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!mode) return;
    if (await run({ action: mode, name: name.value })) {
      closeEditor();
      select.focus({ preventScroll: true });
    } else {
      name.focus({ preventScroll: true });
    }
  });
  cancel.addEventListener('click', () => {
    const control = opener;
    closeEditor();
    control?.focus({ preventScroll: true });
  });
  section.closest('dialog').addEventListener('close', closeEditor);

  return ({ id, name, alternatives }) => {
    if (plans?.id !== id) closeEditor();
    plans = { id, name };
    select.replaceChildren(...[plans, ...alternatives]
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
      .map((plan) => new Option(plan.name, plan.id)));
    select.value = id;
    add.disabled = branch.disabled = alternatives.length + 1 >= SESSION_PLAN_LIMIT;
    remove.disabled = alternatives.length === 0;
  };
}
