import { chatReactions } from '../supabase/functions/tablewild-live/chat-data.js';

const audienceLabels = { public: 'Public', gm: 'GM and roller', blind: 'Blind', self: 'Private', whisper: 'Whisper' };

export function chatTranscript(entries) {
  return entries.map((entry) => {
    const time = Number.isFinite(entry.at) && Math.abs(entry.at) <= 8.64e15 ? new Date(entry.at).toISOString() : '';
    const author = entry.speakerName || entry.authorName;
    const start = `[${time}] [${audienceLabels[entry.audience]}] `;
    if (entry.hidden) return start + `${author} sent a blind roll to the GM.`;
    if (entry.kind === 'emote') return start + `${author} ${entry.text}`;
    if (entry.kind === 'text') return start + `${author} — ${entry.text}`;
    const { expression, total, detail } = entry.result;
    return start + `${author} — ${entry.label ? entry.label + ' · ' : ''}${expression} = ${total}\n${detail}`;
  }).join('\n\n') + '\n';
}

export function setupChat({ panel, onSend, onReact }) {
  const list = panel.querySelector('#chat-list');
  const form = panel.querySelector('#chat-form');
  const text = panel.querySelector('#chat-text');
  const recipient = panel.querySelector('#chat-recipient');
  const speaker = panel.querySelector('#chat-speaker');
  const speakerField = panel.querySelector('#chat-speaker-field');
  const style = panel.querySelector('#chat-style');
  const exportButton = panel.querySelector('#chat-export');
  const status = panel.querySelector('#chat-status');
  let previous = '';
  let previousRecipients = '';
  let previousSpeakers = '';
  let messages = [];
  let sending = false;
  const pendingReactions = new Set();

  function element(tag, content) {
    const element = document.createElement(tag);
    element.textContent = content;
    return element;
  }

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

  function message(entry, canReact, openDisclosures) {
    const row = document.createElement('li');
    row.dataset.entryId = entry.id;
    const header = document.createElement('header');
    const author = element('strong', entry.speakerName || entry.authorName);
    if (entry.speakerName) author.title = `Played by ${entry.authorName}`;
    header.append(author, element('span', audienceLabels[entry.audience]));
    row.append(header);
    if (entry.kind === 'text') row.append(element('p', entry.text));
    else if (entry.kind === 'emote') {
      const line = element('p', `${entry.speakerName || entry.authorName} ${entry.text}`);
      line.className = 'chat-emote';
      row.append(line);
    } else if (entry.hidden) row.append(element('p', 'A blind roll was sent to the GM.'));
    else {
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

  function render(entries, { canPost, recipients, speakers, roomStatus = '' }) {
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
    const signature = JSON.stringify([canPost, entries.map(({ id, reactions, hidden }) => [id, reactions, hidden])]);
    if (previous === signature && list.childElementCount) return;
    previous = signature;
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 36;
    const openDisclosures = new Set([...list.querySelectorAll('details[open]')].map((details) =>
      `${details.closest('[data-entry-id]').dataset.entryId}:${details.dataset.disclosure}`));
    const focused = document.activeElement;
    const focusEntry = focused?.closest('[data-entry-id]')?.dataset.entryId;
    const focusReaction = focused?.dataset.reaction;
    list.replaceChildren(...(entries.length ? entries.map((entry) => message(entry, canPost, openDisclosures)) : [element('li', 'No messages yet.')]));
    if (focusEntry && focusReaction) {
      list.querySelector(`[data-entry-id="${CSS.escape(focusEntry)}"] [data-reaction="${CSS.escape(focusReaction)}"]`)?.focus({ preventScroll: true });
    }
    if (atEnd) list.scrollTop = list.scrollHeight;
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
  return { render };
}
