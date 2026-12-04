const MAX_CONDITIONS = 16;
const MAX_NAME_LENGTH = 40;
const MAX_ROUNDS = 999;
const MAX_STACKS = 99;

export function normalizeTokenConditions(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const result = [];
  for (const entry of value) {
    if (!entry || typeof entry.name !== 'string') continue;
    const name = entry.name.trim().slice(0, MAX_NAME_LENGTH);
    const key = name.toLocaleLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    result.push({
      id: typeof entry.id === 'string' && entry.id.length <= 120 ? entry.id : crypto.randomUUID(),
      name,
      ...(Number.isInteger(entry.stacks) && entry.stacks > 1 && { stacks: Math.min(entry.stacks, MAX_STACKS) }),
      ...(Number.isInteger(entry.roundsRemaining) && entry.roundsRemaining > 0
        ? { roundsRemaining: Math.min(entry.roundsRemaining, MAX_ROUNDS) } : {}),
    });
    if (result.length >= MAX_CONDITIONS) break;
  }
  return result;
}

// Call once when initiative wraps to a new round. Effects without a duration persist.
export function advanceConditionRound(tokens) {
  const changes = new Map();
  for (const token of tokens) {
    if (!Array.isArray(token.conditions)) continue;
    const conditions = normalizeTokenConditions(token.conditions)
      .map((condition) => condition.roundsRemaining
        ? { ...condition, roundsRemaining: condition.roundsRemaining - 1 } : condition)
      .filter((condition) => !Number.isInteger(condition.roundsRemaining) || condition.roundsRemaining > 0);
    if (conditions.length !== token.conditions.length || conditions.some((item, index) => item.roundsRemaining !== token.conditions[index]?.roundsRemaining)) {
      changes.set(token.id, { conditions });
    }
  }
  return changes;
}

export function renderConditionBadges(container, conditions = []) {
  const normalized = normalizeTokenConditions(conditions);
  container.replaceChildren(...normalized.map((condition) => {
    const badge = document.createElement('span');
    badge.className = 'token-condition-badge';
    badge.textContent = `${condition.name}${condition.stacks > 1 ? ` ×${condition.stacks}` : ''}${condition.roundsRemaining ? ` · ${condition.roundsRemaining}r` : ''}`;
    return badge;
  }));
}

export function createConditionEditor(mount, onChange) {
  let currentToken = null;
  const heading = document.createElement('h3');
  heading.textContent = 'Conditions';
  const list = document.createElement('ul');
  list.className = 'token-condition-editor-list';
  const form = document.createElement('form');
  form.className = 'token-condition-editor-form';
  const nameLabel = document.createElement('label');
  nameLabel.textContent = 'Condition';
  const name = document.createElement('input');
  name.maxLength = MAX_NAME_LENGTH;
  name.required = true;
  name.autocomplete = 'off';
  nameLabel.append(name);
  const durationLabel = document.createElement('label');
  durationLabel.textContent = 'Rounds (optional)';
  const duration = document.createElement('input');
  duration.type = 'number';
  duration.min = '1';
  duration.max = String(MAX_ROUNDS);
  duration.step = '1';
  durationLabel.append(duration);
  const stacksLabel = document.createElement('label');
  stacksLabel.textContent = 'Stacks';
  const stacks = document.createElement('input');
  stacks.type = 'number';
  stacks.min = '1';
  stacks.max = String(MAX_STACKS);
  stacks.value = stacks.defaultValue = '1';
  stacksLabel.append(stacks);
  const add = document.createElement('button');
  add.type = 'submit';
  add.className = 'button compact';
  add.textContent = 'Set condition';
  const status = document.createElement('p');
  status.className = 'field-help';
  status.setAttribute('role', 'status');
  form.append(nameLabel, stacksLabel, durationLabel, add);
  mount.replaceChildren(heading, list, form, status);

  function render(token) {
    if (currentToken?.id !== token?.id) {
      form.reset();
      status.textContent = '';
    }
    currentToken = token ?? null;
    const conditions = normalizeTokenConditions(currentToken?.conditions);
    mount.hidden = !currentToken;
    list.replaceChildren(...conditions.map((condition) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = `${condition.name}${condition.stacks > 1 ? ` ×${condition.stacks}` : ''}${condition.roundsRemaining
        ? ` · ${condition.roundsRemaining} round${condition.roundsRemaining === 1 ? '' : 's'}` : ''}`;
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'button compact quiet';
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit ${condition.name}`);
      edit.addEventListener('click', () => {
        name.value = condition.name;
        stacks.value = condition.stacks ?? 1;
        duration.value = condition.roundsRemaining ?? '';
        name.focus();
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button compact quiet';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${condition.name} condition`);
      remove.addEventListener('click', () => {
        if (!currentToken) return;
        onChange?.(currentToken.id, normalizeTokenConditions(currentToken.conditions).filter((entry) => entry.id !== condition.id));
      });
      item.append(label, edit, remove);
      return item;
    }));
    add.disabled = !currentToken;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!currentToken) return;
    const conditionName = name.value.trim();
    const roundsRemaining = duration.value === '' ? undefined : duration.valueAsNumber;
    const stackCount = stacks.value === '' ? 1 : stacks.valueAsNumber;
    if (!conditionName || (roundsRemaining !== undefined && (!Number.isInteger(roundsRemaining) || roundsRemaining < 1 || roundsRemaining > MAX_ROUNDS))) return;
    const conditions = normalizeTokenConditions(currentToken.conditions);
    const index = conditions.findIndex((entry) => entry.name.toLocaleLowerCase() === conditionName.toLocaleLowerCase());
    if (index < 0 && conditions.length >= MAX_CONDITIONS) { status.textContent = 'A token can have up to 16 conditions.'; return; }
    const next = { id: conditions[index]?.id ?? crypto.randomUUID(), name: conditionName,
      ...(stackCount > 1 && { stacks: stackCount }), ...(roundsRemaining ? { roundsRemaining } : {}) };
    if (index < 0) conditions.push(next);
    else conditions[index] = next;
    onChange?.(currentToken.id, conditions);
    status.textContent = conditionName + ' saved.';
    form.reset();
    name.focus();
  });
  render(null);
  return { render };
}
