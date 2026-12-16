import { chatReactions } from '../supabase/functions/tablewild-live/chat-data.js';
import { explainAction } from '../supabase/functions/tablewild-live/sheet-actions.js';

const audienceLabels = { public: 'Public', gm: 'GM and roller', blind: 'Blind', self: 'Private', whisper: 'Whisper' };
const normalizedSearch = (text) => text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '');
const unavailableHandout = 'Handout unavailable.';

export function chatTranscript(entries) {
  return entries.map((entry) => {
    const time = Number.isFinite(entry.at) && Math.abs(entry.at) <= 8.64e15 ? new Date(entry.at).toISOString() : '';
    const author = entry.speakerName || entry.authorName;
    const start = `[${time}] [${audienceLabels[entry.audience]}] `;
    if (entry.hidden) return start + `${author} sent a blind roll to the GM.`;
    if (entry.action) return start + `${author} — ${[entry.label, explainAction(entry.action), entry.action.text,
      (entry.action.ruling || entry.action.rulingTitle) && `${entry.action.rulingTitle ? `${entry.action.rulingTitle}${entry.action.ruling ? ': ' : ''}` : 'House ruling: '}${entry.action.ruling ?? ''}${entry.action.rulingDate ? ` (${entry.action.rulingDate})` : ''}`].filter(Boolean).join(' · ')}`;
    if (entry.kind === 'emote') return start + `${author} ${entry.text}`;
    if (entry.kind === 'text') return start + `${author} — ${entry.text}`;
    if (entry.kind === 'handout') return start + `${author} — ${entry.handoutTitle ? `Handout: ${entry.handoutTitle}` : unavailableHandout}`;
    const { expression, total, detail } = entry.result;
    return start + `${author} — ${entry.label ? entry.label + ' · ' : ''}${expression} = ${total}\n${detail}`;
  }).join('\n\n') + '\n';
}

export function setupChat({ panel, tab, onSend, onReact, onApplyAction, onActionSave, onOpenHandout }) {
  const list = panel.querySelector('#chat-list');
  const form = panel.querySelector('#chat-form');
  const text = panel.querySelector('#chat-text');
  const recipient = panel.querySelector('#chat-recipient');
  const speaker = panel.querySelector('#chat-speaker');
  const speakerField = panel.querySelector('#chat-speaker-field');
  const style = panel.querySelector('#chat-style');
  const exportButton = panel.querySelector('#chat-export');
  const status = panel.querySelector('#chat-status');
  const latest = panel.querySelector('#chat-latest');
  const searchToggle = panel.querySelector('#chat-search-toggle');
  const searchBar = panel.querySelector('#chat-search-bar');
  const searchQuery = panel.querySelector('#chat-search-query');
  const searchClear = panel.querySelector('#chat-search-clear');
  const searchStatus = panel.querySelector('#chat-search-status');
  let previous = '';
  let previousRecipients = '';
  let previousSpeakers = '';
  let messages = [];
  let scope = null;
  let initialized = false;
  let following = true;
  let position = null;
  let searchTerms = [];
  const unread = new Set();
  let sending = false;
  const pendingReactions = new Set();
  const pendingActions = new Set();

  function element(tag, content) {
    const element = document.createElement(tag);
    element.textContent = content;
    return element;
  }

  function isVisible() {
    return !panel.hidden && list.clientHeight > 0 && getComputedStyle(panel).visibility === 'visible';
  }

  function updateNavigation() {
    latest.hidden = !searchTerms.length && following && unread.size === 0;
    latest.textContent = unread.size ? `${unread.size} new ${unread.size === 1 ? 'message' : 'messages'} · Jump to latest` : 'Jump to latest';
    if (unread.size) {
      tab.dataset.unread = 'true';
      tab.setAttribute('aria-label', `Chat, ${unread.size} unread`);
    } else {
      delete tab.dataset.unread;
      tab.removeAttribute('aria-label');
    }
  }

  function rememberPosition() {
    const top = list.getBoundingClientRect().top;
    const row = [...list.children].find((entry) => entry.getBoundingClientRect().bottom > top);
    position = { id: row?.dataset.entryId, offset: (row?.getBoundingClientRect().top ?? top) - top, scroll: list.scrollTop };
  }

  function syncViewport() {
    if (searchTerms.length || !isVisible()) return;
    if (following) {
      unread.clear();
      updateNavigation();
      list.scrollTop = list.scrollHeight;
    } else if (position) {
      list.scrollTop = position.scroll;
      const row = position.id && list.querySelector(`[data-entry-id="${CSS.escape(position.id)}"]`);
      if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - position.offset;
    }
  }

  list.addEventListener('scroll', () => {
    if (searchTerms.length || !isVisible()) return;
    following = list.scrollHeight - list.scrollTop - list.clientHeight < 36;
    if (following) unread.clear();
    else rememberPosition();
    updateNavigation();
  });
  latest.addEventListener('click', () => {
    following = true;
    if (!searchBar.hidden) closeSearch();
    else syncViewport();
    list.focus({ preventScroll: true });
  });

  function applySearch() {
    let count = 0;
    for (const [index, row] of Array.from(list.children).entries()) {
      const entry = messages[index];
      let matches = !searchTerms.length;
      if (!matches && entry) {
        const transcript = normalizedSearch(chatTranscript([entry]));
        matches = searchTerms.every((term) => transcript.includes(term));
      }
      row.hidden = !matches;
      if (matches && entry) count++;
    }
    searchClear.disabled = !searchQuery.value;
    searchStatus.hidden = !searchTerms.length;
    searchStatus.textContent = count ? `${count} ${count === 1 ? 'match' : 'matches'}` : 'No messages match.';
  }

  function updateSearch() {
    const terms = normalizedSearch(searchQuery.value).trim().split(/\s+/u).filter(Boolean);
    if (!searchTerms.length && terms.length && isVisible() && !following) rememberPosition();
    searchTerms = terms;
    applySearch();
    updateNavigation();
    if (terms.length) list.scrollTop = 0;
    else syncViewport();
  }

  function closeSearch() {
    searchBar.hidden = true;
    searchToggle.setAttribute('aria-expanded', 'false');
    searchQuery.value = '';
    updateSearch();
  }

  searchToggle.addEventListener('click', () => {
    if (!searchBar.hidden) {
      closeSearch();
      return;
    }
    searchBar.hidden = false;
    searchToggle.setAttribute('aria-expanded', 'true');
    syncViewport();
    searchQuery.focus({ preventScroll: true });
  });
  searchQuery.addEventListener('input', updateSearch);
  searchQuery.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    closeSearch();
    searchToggle.focus({ preventScroll: true });
  });
  searchClear.addEventListener('click', () => {
    searchQuery.value = '';
    updateSearch();
    searchQuery.focus({ preventScroll: true });
  });

  function reactionControls(entry, canReact) {
    const badges = Object.entries(chatReactions).flatMap(([name, [symbol]]) =>
      entry.reactions?.[name]?.count ? [`${symbol} ${entry.reactions[name].count}`] : []);
    if (!canReact) return badges.length ? element('div', badges.join(' · ')) : null;
    const reactions = document.createElement('details');
    reactions.className = 'chat-reactions';
    reactions.dataset.disclosure = 'reactions';
    reactions.append(element('summary', badges.length ? `React · ${badges.join(' · ')}` : 'React'));
    const choices = document.createElement('div');
    for (const [name, [symbol, label]] of Object.entries(chatReactions)) {
      const current = entry.reactions?.[name];
      const button = element('button', `${symbol}${current?.count ? ' ' + current.count : ''}`);
      button.type = 'button';
      button.className = 'button compact';
      button.dataset.reaction = name;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(current?.active === true));
      button.addEventListener('click', async () => {
        if (pendingReactions.has(entry.id)) return;
        pendingReactions.add(entry.id);
        button.disabled = true;
        try { await onReact({ entryId: entry.id, reaction: name, active: current?.active !== true }); }
        catch (error) { status.textContent = error.message; }
        finally { pendingReactions.delete(entry.id); button.disabled = false; }
      });
      choices.append(button);
    }
    reactions.append(choices);
    return reactions;
  }

  function actionCard(row, entry, target, saveCharacter) {
    const { action } = entry;
    row.append(element('strong', entry.label));
    const summary = explainAction(action);
    if (summary) row.append(element('p', summary));
    if (action.text) row.append(element('p', action.text));
    if (action.ruling || action.rulingTitle) row.append(element('p', `${action.rulingTitle ? `${action.rulingTitle}${action.ruling ? ': ' : ''}` : 'House ruling: '}${action.ruling ?? ''}${action.rulingDate ? ` (${action.rulingDate})` : ''}`));
    const rolls = [action.initiative, action.attack, action.amount].filter(Boolean);
    if (rolls.length) {
      const details = document.createElement('details');
      details.dataset.disclosure = 'roll';
      details.append(element('summary', 'Roll details'), ...rolls.map((roll) => element('p', roll.detail)));
      row.append(details);
    }
    if (saveCharacter && action.save?.key) {
      const save = element('button', `Roll ${action.save.ability} save`);
      save.type = 'button';
      save.className = 'button compact';
      save.title = saveCharacter.name;
      save.addEventListener('click', async () => {
        save.disabled = true;
        try { await onActionSave(saveCharacter.id, action.save, entry.label); }
        catch (error) { status.textContent = error.message; }
        finally { save.disabled = false; }
      });
      row.append(save);
    }
    if (!onApplyAction || !(action.amount || action.condition)) return;
    if (target && action.applied?.includes(target.id)) {
      row.append(element('small', `Applied to ${target.name}`));
      return;
    }
    const controls = element('div', '');
    controls.className = 'sheet-action-buttons';
    const choices = [['full', target ? `Apply to ${target.name}` : 'Select a token to apply']];
    if (action.save && action.amount && action.outcome === 'damage') choices.push(['half', 'Apply half damage']);
    if (action.amount && action.condition) choices.push(['condition', 'Apply condition only']);
    for (const [portion, label] of choices) {
      const button = element('button', label);
      button.type = 'button';
      button.className = 'button compact';
      button.dataset.applyAction = portion;
      button.disabled = !target || pendingActions.has(entry.id);
      button.addEventListener('click', async () => {
        if (pendingActions.has(entry.id)) return;
        pendingActions.add(entry.id);
        for (const item of controls.children) item.disabled = true;
        try { await onApplyAction(entry.id, target.id, portion); }
        catch (error) { status.textContent = error.message; }
        finally {
          pendingActions.delete(entry.id);
          for (const item of controls.children) item.disabled = false;
        }
      });
      controls.append(button);
    }
    row.append(controls);
  }

  function message(entry, canReact, openDisclosures, target, saveCharacter) {
    const row = document.createElement('li');
    row.dataset.entryId = entry.id;
    row.dataset.kind = entry.action ? 'action' : entry.kind;
    row.dataset.audience = entry.audience;
    const header = document.createElement('header');
    const author = element('strong', entry.speakerName || entry.authorName);
    if (entry.speakerName) author.title = `Played by ${entry.authorName}`;
    header.append(author, element('span', audienceLabels[entry.audience]));
    row.append(header);
    if (entry.hidden) row.append(element('p', 'A blind roll was sent to the GM.'));
    else if (entry.action) actionCard(row, entry, target, saveCharacter);
    else if (entry.kind === 'text') row.append(element('p', entry.text));
    else if (entry.kind === 'handout') {
      const { handoutId, handoutTitle } = entry;
      const line = element('p', handoutTitle || unavailableHandout);
      if (handoutTitle && handoutId && onOpenHandout) {
        const open = element('button', handoutTitle);
        open.type = 'button';
        open.className = 'button compact';
        open.dataset.openHandout = '';
        open.setAttribute('aria-label', `Open handout ${handoutTitle}`);
        open.addEventListener('click', () => onOpenHandout(handoutId));
        line.replaceChildren(open);
      }
      row.append(line);
    } else if (entry.kind === 'emote') {
      const line = element('p', `${entry.speakerName || entry.authorName} ${entry.text}`);
      line.className = 'chat-emote';
      row.append(line);
    } else {
      const { expression, total, detail, mode } = entry.result;
      row.append(element('p', (entry.label ? entry.label + ' · ' : '') + `${expression} = ${total}`));
      const details = document.createElement('details');
      details.dataset.disclosure = 'roll';
      details.append(element('summary', mode === 'normal' ? 'Roll details' : mode), element('p', detail));
      row.append(details);
    }
    const reactions = !entry.hidden && reactionControls(entry, canReact);
    if (reactions) row.append(reactions);
    for (const details of row.querySelectorAll('details')) details.open = openDisclosures.has(`${entry.id}:${details.dataset.disclosure}`);
    return row;
  }

  function render(entries, { canPost, recipients, speakers, target, saveCharacter,
    roomStatus = '', chatScope = null, viewer = null, historyReady = true }) {
    if (scope !== chatScope) {
      scope = chatScope;
      previous = '';
      messages = [];
      initialized = false;
      following = true;
      position = null;
      searchTerms = [];
      searchQuery.value = '';
      unread.clear();
    }
    if (initialized && (!isVisible() || !following || searchTerms.length)) {
      const previousIds = new Set(messages.map(({ id }) => id));
      for (const entry of entries) {
        if (!entry.hidden && entry.authorId !== viewer && !previousIds.has(entry.id)) unread.add(entry.id);
      }
    }
    const present = new Set(entries.map(({ id }) => id));
    for (const id of unread) if (!present.has(id)) unread.delete(id);
    initialized ||= historyReady;
    messages = entries;
    exportButton.disabled = !entries.length;
    form.hidden = !canPost;
    if (!sending) status.textContent = roomStatus;
    const newChoices = JSON.stringify(recipients);
    if (newChoices !== previousRecipients) {
      previousRecipients = newChoices;
      const selected = recipient.value;
      recipient.replaceChildren(new Option('Everyone', ''), ...recipients.map(({ id, name }) => new Option('Whisper to ' + name, id)));
      if ([...recipient.options].some(({ value }) => value === selected)) recipient.value = selected;
    }
    speakerField.hidden = !speakers.length;
    const speakerChoices = JSON.stringify(speakers);
    if (speakerChoices !== previousSpeakers) {
      previousSpeakers = speakerChoices;
      const selected = speaker.value;
      speaker.replaceChildren(new Option('Your table name', ''), ...speakers.map(({ id, name }) => new Option(name, id)));
      if ([...speaker.options].some(({ value }) => value === selected)) speaker.value = selected;
    }
    const signature = JSON.stringify([canPost, target?.id, target?.name, saveCharacter?.id, saveCharacter?.name,
      entries.map(({ id, reactions, hidden, action, handoutId, handoutTitle }) => [id, reactions, hidden, action?.applied, handoutId, handoutTitle])]);
    if (previous === signature && list.childElementCount) return;
    previous = signature;
    if (isVisible() && !following && !searchTerms.length) rememberPosition();
    const searchScroll = searchTerms.length ? list.scrollTop : null;
    const openDisclosures = new Set([...list.querySelectorAll('details[open]')].map((details) =>
      `${details.closest('[data-entry-id]').dataset.entryId}:${details.dataset.disclosure}`));
    const focused = document.activeElement;
    const focusEntry = focused?.closest('[data-entry-id]')?.dataset.entryId;
    const focusReaction = focused?.dataset.reaction;
    const focusHandout = focused?.hasAttribute('data-open-handout');
    if (entries.length) {
      list.replaceChildren(...entries.map((entry) => message(entry, canPost, openDisclosures, target, saveCharacter)));
    } else {
      const empty = element('li', 'No messages yet.');
      empty.className = 'chat-empty';
      list.replaceChildren(empty);
    }
    applySearch();
    if (focusEntry && focusReaction) {
      list.querySelector(`[data-entry-id="${CSS.escape(focusEntry)}"] [data-reaction="${CSS.escape(focusReaction)}"]`)?.focus({ preventScroll: true });
    } else if (focusEntry && focusHandout) {
      const row = list.querySelector(`[data-entry-id="${CSS.escape(focusEntry)}"]:not([hidden])`);
      (row?.querySelector('[data-open-handout]') ?? list).focus({ preventScroll: true });
    }
    updateNavigation();
    if (searchScroll !== null) list.scrollTop = searchScroll;
    else syncViewport();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending || !text.value.trim()) return;
    sending = true;
    status.textContent = '';
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    const messageText = text.value;
    try {
      await onSend({ kind: style.value, speaker: speaker.value, text: messageText,
        audience: recipient.value ? 'whisper' : 'public', recipient: recipient.value });
      if (text.value === messageText) text.value = '';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      sending = false;
      button.disabled = false;
    }
  });
  exportButton.addEventListener('click', () => {
    if (!messages.length) return;
    const url = URL.createObjectURL(new Blob([chatTranscript(messages)], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tablewild-chat.txt';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  return { render, syncViewport };
}
