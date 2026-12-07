function searchText(value) {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function matchResults(items, query) {
  const phrase = searchText(query);
  if (!phrase) return items.filter(({ suggested }) => suggested);
  const terms = phrase.split(' ');
  const matches = [];
  for (const item of items) {
    const title = searchText(item.title);
    const fields = searchText([item.title, item.kind, item.detail, item.keywords].join(' '));
    if (!terms.every((term) => fields.includes(term))) continue;
    let rank = 4;
    if (title === phrase) rank = 0;
    else if (title.startsWith(phrase)) rank = 1;
    else if (title.includes(phrase)) rank = 2;
    else if (terms.every((term) => title.includes(term))) rank = 3;
    matches.push({ item, rank });
  }
  return matches.sort((a, b) => a.rank - b.rank || a.item.title.localeCompare(b.item.title, undefined, { numeric: true }))
    .map(({ item }) => item);
}

export function setupCampaignSearch({ trigger, dialog, canOpen, getItems }) {
  const input = dialog.querySelector('[role="combobox"]');
  const list = dialog.querySelector('[role="listbox"]');
  const empty = dialog.querySelector('#campaign-search-empty');
  const status = dialog.querySelector('[role="status"]');
  let items = [];
  let active = -1;

  function select(index, scroll = false) {
    list.children[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const row = list.children[active];
    if (!row) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    row.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', row.id);
    if (scroll) row.scrollIntoView({ block: 'nearest' });
  }

  function render() {
    items = matchResults(getItems(), input.value);
    const fragment = document.createDocumentFragment();
    items.forEach(({ title, kind, detail }, index) => {
      const row = document.createElement('li');
      row.id = `campaign-search-result-${index}`;
      row.dataset.index = index;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      const text = document.createElement('div');
      const heading = document.createElement('span');
      heading.className = 'campaign-search-result-title';
      heading.textContent = title;
      text.append(heading);
      if (detail) {
        const information = document.createElement('span');
        information.className = 'campaign-search-result-detail';
        information.textContent = detail;
        text.append(information);
      }
      const badge = document.createElement('span');
      badge.className = 'campaign-search-result-kind';
      badge.textContent = kind;
      row.append(text, badge);
      fragment.append(row);
    });
    list.replaceChildren(fragment);
    list.hidden = !items.length;
    empty.hidden = Boolean(items.length);
    input.setAttribute('aria-expanded', String(Boolean(items.length)));
    status.textContent = items.length ? `${items.length} ${items.length === 1 ? 'result' : 'results'}.` : 'No matching items.';
    list.scrollTop = 0;
    select(items.length ? 0 : -1);
  }

  function open() {
    if (!canOpen() || document.querySelector('dialog[open]')) return false;
    input.value = '';
    render();
    dialog.showModal();
    return true;
  }

  function activate(index) {
    const item = items[index];
    if (!item || !canOpen()) return;
    dialog.close();
    item.open();
  }

  trigger.addEventListener('click', open);
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.shiftKey) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && open()) event.preventDefault();
  });
  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) activate(active);
    } else if (items.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      select((active + direction + items.length) % items.length, true);
    }
  });
  list.addEventListener('click', (event) => {
    const row = event.target.closest('[data-index]');
    if (row) activate(Number(row.dataset.index));
  });
}
