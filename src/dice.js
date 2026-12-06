import { evaluateRoll } from '../supabase/functions/tablewild-live/dice-engine.js';
export { evaluateRoll };

const HISTORY_LIMIT = 40;
export function setupDice({ panel, onChange, onRoll, initialHistory = [] }) {
  const form = panel.querySelector("#dice-form");
  const input = panel.querySelector("#dice-expression");
  const error = panel.querySelector("#dice-error");
  const historyList = panel.querySelector("#dice-history");
  const shared = panel.querySelector('#dice-shared');
  const sharedList = panel.querySelector('#dice-shared-history');
  const clear = panel.querySelector("#dice-clear");
  const latest = panel.querySelector("#dice-latest");
  const total = latest.querySelector("#dice-total");
  const detail = latest.querySelector("#dice-detail");
  const modeButtons = Array.from(panel.querySelectorAll("#dice-mode [data-roll-mode]"));
  let history = initialHistory.slice(0, HISTORY_LIMIT);
  let sharedSignature = '';
  let mode = "normal";

  function makeElement(tag, className, value) {
    const element = panel.ownerDocument.createElement(tag);
    element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  }

  function render() {
    const [last] = history;
    total.textContent = last ? String(last.total) : "–";
    detail.textContent = last ? last.detail : "Roll a die to see the result.";
    latest.classList.toggle("is-empty", !last);
    clear.disabled = !last;

    if (!last) {
      historyList.replaceChildren(makeElement("li", "dice-history-empty", "No rolls yet."));
      return;
    }
    const items = history.map(roll => {
      const item = makeElement("li", "dice-history-item");
      const heading = makeElement("div", "dice-history-top");
      const modeLabel = roll.mode === "normal" ? "" : ` · ${roll.mode}`;
      heading.append(
        makeElement("span", "dice-history-expression", roll.expression + modeLabel),
        makeElement("strong", "dice-history-total", String(roll.total)),
      );
      item.append(heading, makeElement("div", "dice-history-detail", roll.detail));
      return item;
    });
    historyList.replaceChildren(...items);
  }

  function showError(message = "") {
    error.textContent = message;
    error.hidden = !message;
    input.setAttribute("aria-invalid", String(Boolean(message)));
  }

  async function roll(expression, label = '') {
    let result;
    try {
      result = onRoll ? await onRoll(expression, mode, label) : evaluateRoll(expression, { mode });
    } catch (failure) {
      showError(failure.message);
      return;
    }
    showError();
    if (result === null) {
      total.textContent = '–';
      detail.textContent = 'Blind roll sent to the GM.';
      latest.classList.add('is-empty');
      return null;
    }
    history = [{ ...result, timestamp: Date.now() }, ...history].slice(0, HISTORY_LIMIT);
    render();
    onChange?.(history);
    return result;
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    roll(input.value);
  });
  input.addEventListener("input", () => showError());

  for (const button of panel.querySelectorAll("[data-die]")) {
    button.addEventListener("click", event => {
      event.preventDefault();
      const die = button.dataset.die;
      roll(die.toLowerCase().startsWith("d") ? die : `d${die}`);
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
  return { setHistory, setSharedRolls, roll };
}
