import { MAX_HANDOUT_PDF_BYTES, MAX_JOURNAL_PAGES } from './handout-data.js';
import { artworkFile, fillArtworkOptions } from './campaign-assets.js';
import { confirmPublicShare } from './player-options.js';

const dragType = 'application/x-tablewild-handout';
const $ = (id) => document.getElementById(id);

function fillFormatted(container, text) {
  container.replaceChildren();
  let list;
  for (const line of text.split('\n')) {
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const bullet = /^-\s+(.+)$/.exec(line);
    const block = document.createElement(heading ? `h${heading[1].length + 2}` : bullet ? 'li' : 'p');
    const content = heading?.[2] ?? bullet?.[1] ?? line;
    for (const [index, span] of content.split(/\*\*([^*]+)\*\*/).entries()) {
      if (index % 2) {
        const strong = document.createElement('strong');
        strong.textContent = span;
        block.append(strong);
      } else block.append(span);
    }
    if (bullet) {
      if (!list) { list = document.createElement('ul'); container.append(list); }
      list.append(block);
    } else {
      list = null;
      if (line.trim()) container.append(block);
    }
  }
}

function readPdf(file) {
  if (file.size > MAX_HANDOUT_PDF_BYTES) throw new Error('Choose a PDF of up to 2 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the PDF.'));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file.slice(0, file.size, 'application/pdf'));
  });
}

function openPdf(section, data) {
  section.hidden = false;
  const canvas = section.querySelector('[data-pdf-preview]');
  const status = section.querySelector('[data-pdf-status]');
  const position = section.querySelector('output');
  const back = section.querySelector('[data-pdf-back]');
  const next = section.querySelector('[data-pdf-next]');
  const download = section.querySelector('a');
  const bytes = Uint8Array.from(atob(data.split(',')[1]), (byte) => byte.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  download.href = url;
  download.download = 'handout.pdf';
  let loading;
  let pdf;
  let page = 1;
  let closed = false;

  async function showPage() {
    canvas.hidden = true;
    back.disabled = next.disabled = true;
    status.textContent = 'Loading PDF page…';
    position.value = '';
    try {
      if (!pdf) {
        const { getDocument, GlobalWorkerOptions } = await import('../vendor/pdfjs/pdf.min.mjs');
        if (closed) return;
        GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
        loading = getDocument({ data: bytes, isEvalSupported: false });
        pdf = await loading.promise;
      }
      if (closed) return;
      const sheet = await pdf.getPage(page);
      if (closed) return;
      const size = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: Math.min(2, 800 / size.width, 1500 / size.height) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await sheet.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      if (closed) return;
      canvas.hidden = false;
      position.value = `${page} / ${pdf.numPages}`;
      back.disabled = page <= 1;
      next.disabled = page >= pdf.numPages;
      status.textContent = '';
    } catch {
      if (!closed) status.textContent = 'The preview is unavailable. Download the PDF to open it.';
    }
  }
  back.onclick = () => { page -= 1; void showPage(); };
  next.onclick = () => { page += 1; void showPage(); };
  void showPage();
  return () => {
    closed = true;
    void loading?.destroy().catch(() => {});
    URL.revokeObjectURL(url);
    download.removeAttribute('href');
    section.hidden = true;
  };
}

export function setupHandouts({ isGM, onChange, onPostToChat, prepareImage, floatingWindows, getAssets = () => [], confirmShare = confirmPublicShare, getShareLinks = () => [] }) {
  const list = $('handout-list');
  const editor = $('handout-editor');
  const form = $('handout-form');
  const error = $('handout-error');
  const save = $('handout-save');
  const windows = new Map();
  const pdfViewers = new Map();
  const posting = new Set();
  let entries = new Map();
  let editingId = null;
  let editorSession = 0;

  function closeWindow(id, returnFocus = false) {
    const element = windows.get(id);
    if (!element) return;
    const hadFocus = element.contains(document.activeElement);
    pdfViewers.get(element)?.close();
    pdfViewers.delete(element);
    element.remove();
    windows.delete(id);
    if (returnFocus || hadFocus) {
      const panel = $('handouts-panel');
      const row = panel.querySelector(`[data-handout-id="${id}"]`);
      const target = panel.hidden ? $('viewport') : row?.getClientRects().length ? row : $('handouts-tab');
      target.focus({ preventScroll: true });
    }
  }

  function updatePostButton(element, handout) {
    const post = element.querySelector('[data-handout-post]');
    post.hidden = !isGM || !onPostToChat || !handout.shared;
    post.disabled = posting.has(handout.id);
    post.textContent = post.disabled ? 'Posting…' : 'Post to chat';
  }

  async function postToChat(id) {
    const handout = entries.get(id);
    if (!isGM || !onPostToChat || !handout?.shared || posting.has(id)) return;
    const element = windows.get(id);
    if (!element) return;
    posting.add(id);
    updatePostButton(element, handout);
    element.querySelector('[data-handout-post-status]').textContent = '';
    let message = 'Handout posted to chat.';
    try {
      await onPostToChat(id);
    } catch (failure) {
      message = failure.message;
    } finally {
      posting.delete(id);
    }
    const current = windows.get(id);
    if (current) {
      updatePostButton(current, entries.get(id));
      current.querySelector('[data-handout-post-status]').textContent = message;
    } else {
      $('handouts-status').textContent = message;
    }
  }

  function updateWindow(element, handout, page) {
    element.querySelector('h2').textContent = handout.title;
    const select = element.querySelector('[data-journal-page]');
    const pages = handout.pages ?? [];
    const index = Math.min(page ?? Number(select.value), pages.length);
    select.replaceChildren(new Option('Overview', '0'), ...pages.map(({ title }, i) => new Option(title, i + 1)));
    select.value = String(index);
    select.parentElement.hidden = !pages.length;
    select.onchange = () => updateWindow(element, handout);
    const text = index ? pages[index - 1].text : handout.text;
    const notes = element.querySelector('[data-journal-text]');
    fillFormatted(notes, text);
    notes.hidden = !text;
    const quest = element.querySelector('[data-quest-status]');
    quest.hidden = !handout.quest;
    quest.textContent = handout.quest === 'completed' ? 'Completed quest' : 'Active quest';
    const image = element.querySelector('img');
    if (handout.image) {
      if (image.getAttribute('src') !== handout.image) image.src = handout.image;
      image.alt = handout.title;
    } else {
      image.removeAttribute('src');
    }
    image.hidden = !handout.image || index !== 0;
    const attachment = element.querySelector('[data-handout-pdf]');
    const previous = pdfViewers.get(element);
    if (previous?.data !== handout.pdf) {
      previous?.close();
      pdfViewers.delete(element);
      if (handout.pdf) pdfViewers.set(element, { data: handout.pdf, close: openPdf(attachment, handout.pdf) });
    }
    attachment.hidden = !handout.pdf || index !== 0;
    element.querySelector('.handout-visibility').textContent = handout.shared ? 'Shared' : 'GM only';
    element.querySelector('[data-handout-share]').textContent = handout.shared ? 'Unshare' : 'Share';
    updatePostButton(element, handout);
  }

  function openWindow(id, { point, page } = {}) {
    const handout = entries.get(id);
    if (!handout) return;
    const existing = windows.get(id);
    if (existing) {
      if (page !== undefined) updateWindow(existing, handout, page);
      if (point) floatingWindows.move(existing, point.x, point.y);
      floatingWindows.focus(existing);
      return;
    }

    const element = $('handout-window-template').content.firstElementChild.cloneNode(true);
    const heading = element.querySelector('h2');
    heading.id = 'handout-heading-' + id;
    element.setAttribute('aria-labelledby', heading.id);
    updateWindow(element, handout, page);
    windows.set(id, element);
    floatingWindows.mount(element, { point, onClose: () => closeWindow(id, true) });
    element.querySelector('[data-handout-edit]').addEventListener('click', () => editHandout(id));
    element.querySelector('[data-handout-post]').addEventListener('click', () => void postToChat(id));
    element.querySelector('[data-handout-share]').addEventListener('click', async () => {
      if (!isGM) return;
      try {
        const original = entries.get(id);
        if (!original) return;
        const shared = !original.shared;
        if (shared && !await confirmShare({ kind: original.quest ? 'Quest' : original.pages?.length ? 'Journal' : 'Handout', item: original, linked: getShareLinks(id) })) return;
        onChange(id, (current) => {
          if (!current || JSON.stringify(current) !== JSON.stringify(original)) throw new Error('This handout changed. Review its current content before sharing.');
          return { ...current, shared };
        });
        $('handouts-status').textContent = shared ? 'Handout shared.' : 'Handout is now GM only.';
      } catch (failure) {
        editHandout(id);
        showError(failure.message);
      }
    });

  }

  const filter = $('handout-filter');
  const clearFilter = $('handout-filter-clear');
  const questSection = $('quest-section');
  const questList = $('quest-list');
  let questWasOpen;

  function filterRows() {
    const query = filter.value.trim().toLocaleLowerCase();
    let matchingQuests = 0;
    for (const [rows, empty, item] of [[list, $('handouts-empty'), 'handouts'], [questList, $('quest-empty'), 'quests']]) {
      let matches = 0;
      for (const row of rows.children) {
        row.hidden = !row.querySelector('span').textContent.toLocaleLowerCase().includes(query);
        if (!row.hidden) matches++;
      }
      empty.hidden = matches > 0;
      empty.textContent = rows.children.length ? `No matching ${item}.` : `No ${item} yet.`;
      if (rows === questList) matchingQuests = matches;
    }
    clearFilter.disabled = !filter.value;
    if (query) {
      questWasOpen ??= questSection.open;
      if (matchingQuests) questSection.open = true;
    } else if (questWasOpen !== undefined) {
      questSection.open = questWasOpen;
      questWasOpen = undefined;
    }
  }

  filter.addEventListener('input', filterRows);
  clearFilter.addEventListener('click', () => {
    filter.value = '';
    filterRows();
    filter.focus();
  });

  function render(handouts) {
    const unchanged = handouts.length === entries.size && handouts.every((handout) => {
      const previous = entries.get(handout.id);
      return previous?.title === handout.title && previous.text === handout.text
        && previous.image === handout.image && previous.shared === handout.shared
        && previous.pdf === handout.pdf && previous.quest === handout.quest
        && JSON.stringify(previous.pages) === JSON.stringify(handout.pages);
    });
    if (unchanged) return;
    entries = new Map(handouts.map((handout) => [handout.id, handout]));
    for (const [id, element] of windows) {
      const handout = entries.get(id);
      if (handout) updateWindow(element, handout);
      else closeWindow(id);
    }
    const ordinary = handouts.filter((entry) => !entry.quest);
    const quests = handouts.filter((entry) => entry.quest);
    const focusedId = document.activeElement?.dataset.handoutId;
    const makeRow = (handout) => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      const title = document.createElement('span');
      button.type = 'button';
      button.className = 'button handout-row';
      button.dataset.handoutId = handout.id;
      button.draggable = true;
      title.textContent = handout.title;
      button.append(title);
      if (isGM || handout.quest) {
        const visibility = document.createElement('small');
        const status = handout.quest ? (handout.quest === 'completed' ? 'Completed' : 'Active') : '';
        visibility.textContent = [status, isGM && (handout.shared ? 'Shared' : 'GM only')].filter(Boolean).join(' · ');
        button.append(visibility);
      }
      button.addEventListener('click', () => openWindow(handout.id));
      button.addEventListener('dragstart', (event) => {
        event.dataTransfer.setData(dragType, handout.id);
        event.dataTransfer.effectAllowed = 'copy';
      });
      row.append(button);
      return row;
    };
    list.replaceChildren(...ordinary.map(makeRow));
    questList.replaceChildren(...quests.map(makeRow));
    filterRows();
    if (focusedId) ($('handouts-panel').querySelector(`li:not([hidden]) [data-handout-id="${focusedId}"]`) ?? $('handouts-tab')).focus({ preventScroll: true });
  }

  function showError(message = '') {
    error.textContent = message;
    error.hidden = !message;
  }

  function addPage(page = { title: '', text: '' }) {
    const pages = $('journal-pages');
    if (pages.children.length >= MAX_JOURNAL_PAGES) return;
    const row = document.createElement('fieldset');
    row.className = 'journal-page-editor';
    const titleLabel = document.createElement('label');
    const title = document.createElement('input');
    title.required = true;
    title.maxLength = 100;
    title.value = page.title;
    titleLabel.append('Page title', title);
    const textLabel = document.createElement('label');
    const text = document.createElement('textarea');
    text.maxLength = 12000;
    text.rows = 4;
    text.value = page.text;
    textLabel.append('Page text', text);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button compact';
    remove.textContent = 'Remove page';
    remove.onclick = () => { row.remove(); $('journal-add-page').disabled = false; $('journal-add-page').focus(); };
    row.append(titleLabel, textLabel, remove);
    pages.append(row);
    $('journal-add-page').disabled = pages.children.length >= MAX_JOURNAL_PAGES;
    return title;
  }

  function editHandout(id = null, newQuest = false) {
    if (!isGM) return;
    const entry = entries.get(id);
    editingId = id;
    editorSession += 1;
    form.reset();
    save.disabled = false;
    $('handout-editor-title').textContent = entry ? 'Edit handout' : newQuest ? 'New quest' : 'New handout';
    $('handout-title').value = entry?.title ?? '';
    $('handout-text').value = entry?.text ?? '';
    $('handout-remove-image-field').hidden = !entry?.image;
    $('handout-remove-pdf-field').hidden = !entry?.pdf;
    $('handout-quest-status').value = entry?.quest ?? (newQuest ? 'active' : '');
    $('journal-pages').replaceChildren();
    $('journal-add-page').disabled = false;
    for (const page of entry?.pages ?? []) addPage(page);
    fillArtworkOptions($('handout-asset'), getAssets());
    $('handout-delete').hidden = !entry;
    showError();
    if (!editor.open) editor.showModal();
  }

  $('handout-add').addEventListener('click', () => editHandout());
  $('quest-add').addEventListener('click', () => editHandout(null, true));
  $('journal-add-page').addEventListener('click', () => addPage()?.focus());
  $('handout-delete').addEventListener('click', () => {
    if (!isGM || !editingId || !entries.has(editingId)) return;
    if (!window.confirm('Delete this handout from the campaign?')) return;
    onChange(editingId, () => null);
    editor.close();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!isGM || save.disabled) return;
    const target = editingId;
    const original = entries.get(target);
    const id = target ?? crypto.randomUUID();
    const session = editorSession;
    const title = $('handout-title').value.trim();
    const text = $('handout-text').value.trim();
    const file = $('handout-image').files[0];
    const selectedAsset = getAssets().find(({ id }) => id === $('handout-asset').value);
    const pdfFile = $('handout-pdf').files[0];
    const quest = $('handout-quest-status').value;
    const pages = Array.from($('journal-pages').children, (row) => ({
      title: row.querySelector('input').value.trim(), text: row.querySelector('textarea').value.trim(),
    }));
    let image = $('handout-remove-image').checked ? null : original?.image ?? null;
    let pdf = $('handout-remove-pdf').checked ? null : original?.pdf ?? null;
    showError();
    save.disabled = true;
    try {
      if (file) image = await prepareImage(file);
      else if (selectedAsset) image = await prepareImage(await artworkFile(selectedAsset));
      if (pdfFile) pdf = await readPdf(pdfFile);
      if (!editor.open || editorSession !== session) return;
      const draft = { id, title, text, image, shared: original?.shared ?? false,
        ...(pages.length && { pages }), ...(pdf && { pdf }), ...(quest && { quest }) };
      if (draft.shared && !await confirmShare({ kind: quest ? 'Quest update' : pages.length ? 'Journal update' : 'Handout update', item: draft, linked: getShareLinks(id) })) return;
      if (!editor.open || editorSession !== session) return;
      onChange(id, (current) => {
        if (target && !current) throw new Error('This handout was removed.');
        if (current?.shared !== original?.shared) throw new Error('Sharing changed while editing. Reopen this handout and review its current visibility.');
        return draft;
      });
      editor.close();
      openWindow(id);
    } catch (failure) {
      if (editor.open && editorSession === session) showError(failure.message);
    } finally {
      if (editorSession === session) save.disabled = false;
    }
  });

  const viewport = $('viewport');
  viewport.addEventListener('dragover', (event) => {
    if (!event.dataTransfer.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  viewport.addEventListener('drop', (event) => {
    if (!event.dataTransfer.types.includes(dragType)) return;
    event.preventDefault();
    openWindow(event.dataTransfer.getData(dragType), { point: { x: event.clientX, y: event.clientY } });
  });

  return { render, openWindow };
}
