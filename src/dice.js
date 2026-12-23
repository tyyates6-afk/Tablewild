import { DICE_LIMIT, evaluateRoll, normalizePlayerColor, previewDice } from '../supabase/functions/tablewild-live/dice-engine.js';
import { setupDiceTray } from './dice-tray.js';
export { evaluateRoll };

const HISTORY_LIMIT = 40;
export function setupDice({ panel, onChange, onRoll, onPlayerColor, initialHistory = [] }) {
  const form = panel.querySelector("#dice-form");
  const input = panel.querySelector("#dice-expression");
  const quantity = panel.querySelector('#dice-quantity');
  const error = panel.querySelector("#dice-error");
  const historyList = panel.querySelector("#dice-history");
  const shared = panel.querySelector('#dice-shared');
  const sharedList = panel.querySelector('#dice-shared-history');
  const clear = panel.querySelector("#dice-clear");
  const latest = panel.querySelector("#dice-latest");
  const total = latest.querySelector("#dice-total");
  const detail = latest.querySelector("#dice-detail");
  const modeButtons = Array.from(panel.querySelectorAll("#dice-mode [data-roll-mode]"));
  const tray = setupDiceTray(panel.ownerDocument.getElementById('dice-tray'));
  const motion = panel.querySelector('#dice-animation');
  const colorControls = panel.querySelector('#player-color-controls');
  const picker = panel.querySelector('#dice-color');
  const resetColor = panel.querySelector('#dice-color-reset');
  const colorStatus = panel.querySelector('#player-color-status');
  let preferredColor = null;
  let effectiveColor = '#bfa5ff';
  let savingColor = false;
  let history = initialHistory.slice(0, HISTORY_LIMIT);
  let sharedSignature = '';
  let mode = "normal";

  try { motion.checked = localStorage.getItem('tablewild-3d-dice') !== 'off'; }
  catch { motion.checked = true; }
  if (motion.checked) tray.warm();

  motion.addEventListener('change', () => {
    try { localStorage.setItem('tablewild-3d-dice', motion.checked ? 'on' : 'off'); } catch {}
    if (!motion.checked) tray.hide();
    else tray.warm();
  });

  function updateColorPicker() {
    if (!savingColor) picker.value = effectiveColor;
    picker.disabled = savingColor;
    resetColor.disabled = savingColor || !preferredColor;
  }

  async function applyColor(next) {
    if (savingColor || colorControls.hidden) return;
    savingColor = true;
    updateColorPicker();
    try {
      await onPlayerColor(next);
      colorStatus.textContent = next ? 'Player color saved.' : 'Using your token’s original color.';
    } catch (failure) { colorStatus.textContent = failure.message; }
    finally { savingColor = false; updateColorPicker(); }
  }

  picker.addEventListener('change', () => void applyColor(picker.value));
  resetColor.addEventListener('click', () => void applyColor(null));

  function setColorContext(preferred, fallback, editable) {
    const nextPreferred = normalizePlayerColor(preferred);
    const nextColor = nextPreferred ?? normalizePlayerColor(fallback) ?? '#bfa5ff';
    if (colorControls.hidden === !editable && nextPreferred === preferredColor && nextColor === effectiveColor) return;
    preferredColor = nextPreferred;
    effectiveColor = nextColor;
    colorControls.hidden = !editable;
    updateColorPicker();
  }

  function animate(result, name) {
    if (motion.checked) tray.play(result, name);
  }

  function makeElement(tag, className, value) {
    const element = panel.ownerDocument.createElement(tag);
    element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  }

  function historyItem(roll) {
    const item = makeElement("li", "dice-history-item");
    const heading = makeElement("div", "dice-history-top");
    const modeLabel = roll.mode === "normal" ? "" : ` · ${roll.mode}`;
    heading.append(
      makeElement("span", "dice-history-expression", roll.expression + modeLabel),
      makeElement("strong", "dice-history-total", String(roll.total)),
    );
    item.append(heading, makeElement("div", "dice-history-detail", roll.detail));
    return item;
  }

  function render(prepend = false) {
    const [last] = history;
    total.textContent = last ? String(last.total) : "–";
    detail.textContent = last ? last.detail : "Roll a die to see the result.";
    latest.classList.toggle("is-empty", !last);
    clear.disabled = !last;

    if (!last) {
      historyList.replaceChildren(makeElement("li", "dice-history-empty", "No rolls yet."));
      return;
    }
    if (prepend) {
      historyList.querySelector('.dice-history-empty')?.remove();
      historyList.prepend(historyItem(last));
      if (historyList.childElementCount > HISTORY_LIMIT) historyList.lastElementChild.remove();
    } else historyList.replaceChildren(...history.map(historyItem));
  }

  function showError(message = "") {
    error.textContent = message;
    error.hidden = !message;
    input.setAttribute("aria-invalid", String(Boolean(message)));
  }

  async function roll(expression, label = '') {
    let result;
    let preview;
    try {
      if (onRoll && motion.checked) preview = tray.begin(previewDice(expression, mode), effectiveColor);
      result = onRoll ? await onRoll(expression, mode, label) : evaluateRoll(expression, { mode });
    } catch (failure) {
      preview?.cancel();
      showError(failure.message);
      return;
    }
    showError();
    if (result === null) {
      preview?.cancel();
      total.textContent = '–';
      detail.textContent = 'Blind roll sent to the GM.';
      latest.classList.add('is-empty');
      return null;
    }
    if (!result) {
      preview?.cancel();
      return;
    }
    const visual = { ...result, color: result.color ?? effectiveColor };
    if (!preview?.confirm(visual)) animate(visual);
    history = [{ ...result, timestamp: Date.now() }, ...history].slice(0, HISTORY_LIMIT);
    render(true);
    onChange?.(history);
    return result;
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    roll(input.value);
  });
  input.addEventListener("input", () => showError());

  quantity.max = DICE_LIMIT;
  function setQuantity(value) {
    const count = Math.max(1, Math.min(DICE_LIMIT, Math.trunc(value) || 1));
    quantity.value = count;
    return count;
  }
  quantity.addEventListener('change', () => setQuantity(quantity.valueAsNumber));
  for (const step of panel.querySelectorAll('[data-quantity-step]')) {
    step.addEventListener('click', event => {
      const count = setQuantity(quantity.valueAsNumber);
      setQuantity(count + Number(step.dataset.quantityStep) * (event.shiftKey ? 10 : 1));
    });
  }

  for (const button of panel.querySelectorAll("[data-die]")) {
    button.addEventListener("click", event => {
      event.preventDefault();
      const count = setQuantity(quantity.valueAsNumber);
      roll(`${count === 1 ? '' : count}d${button.dataset.die}`);
    });
  }

  function updateMode() {
    for (const button of modeButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.rollMode === mode));
    }
  }
  for (const button of modeButtons) {
    button.addEventListener("click", event => {
      event.preventDefault();
      mode = button.dataset.rollMode;
      updateMode();
    });
  }

  function setHistory(entries) {
    history = entries.slice(0, HISTORY_LIMIT);
    showError();
    render();
  }

  function setSharedRolls(entries, inLiveRoom) {
    shared.hidden = !inLiveRoom;
    const rolls = inLiveRoom ? entries.filter(({ kind, audience, hidden, result }) =>
      kind === 'roll' && audience === 'public' && !hidden && result).slice(-HISTORY_LIMIT).reverse() : [];
    const signature = JSON.stringify([inLiveRoom, rolls.map(({ id }) => id)]);
    if (signature === sharedSignature) return;
    sharedSignature = signature;
    const rows = rolls.map(({ authorName, label, result }) => {
      const item = makeElement('li', 'dice-history-item');
      const heading = makeElement('div', 'dice-history-top');
      heading.append(makeElement('span', 'dice-history-expression', result.expression),
        makeElement('strong', 'dice-history-total', String(result.total)));
      item.append(heading, makeElement('div', 'dice-history-detail', [authorName, label, result.detail].filter(Boolean).join(' · ')));
      return item;
    });
    sharedList.replaceChildren(...(rows.length ? rows : [makeElement('li', 'dice-history-empty', 'No public rolls yet.')]));
  }
  clear.addEventListener("click", event => {
    event.preventDefault();
    setHistory([]);
    input.focus();
    onChange?.(history);
  });

  updateMode();
  showError();
  render();
  return { setHistory, setSharedRolls, setColorContext, animate, roll, mode: () => mode,
    color: () => effectiveColor, animationsEnabled: () => motion.checked };
}
