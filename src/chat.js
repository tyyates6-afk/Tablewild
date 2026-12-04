const audienceLabels = { public: 'Public', gm: 'GM and roller', blind: 'Blind', self: 'Private', whisper: 'Whisper' };

export function setupChat({ panel, onSend }) {
  const list = panel.querySelector('#chat-list');
  const form = panel.querySelector('#chat-form');
  const text = panel.querySelector('#chat-text');
  const recipient = panel.querySelector('#chat-recipient');
  const status = panel.querySelector('#chat-status');
  let previous = '';
  let previousRecipients = '';
  let sending = false;

  function element(tag, content) {
    const element = document.createElement(tag);
    element.textContent = content;
    return element;
  }

  function message(entry) {
    const row = document.createElement('li');
    const header = document.createElement('header');
    header.append(element('strong', entry.authorName), element('span', audienceLabels[entry.audience]));
    row.append(header);
    if (entry.kind === 'text') row.append(element('p', entry.text));
    else if (entry.hidden) row.append(element('p', 'A blind roll was sent to the GM.'));
    else {
      const { expression, total, detail, mode } = entry.result;
      row.append(element('p', (entry.label ? entry.label + ' · ' : '') + `${expression} = ${total}`));
      const details = document.createElement('details');
      details.append(element('summary', mode === 'normal' ? 'Roll details' : mode), element('p', detail));
      row.append(details);
    }
    return row;
  }

  function render(entries, { canPost, recipients, roomStatus = '' }) {
    form.hidden = !canPost;
    if (!sending) status.textContent = roomStatus;
    const newChoices = JSON.stringify(recipients);
    if (newChoices !== previousRecipients) {
      previousRecipients = newChoices;
      const selected = recipient.value;
      recipient.replaceChildren(new Option('Everyone', ''), ...recipients.map(({ id, name }) => new Option('Whisper to ' + name, id)));
      if ([...recipient.options].some(({ value }) => value === selected)) recipient.value = selected;
    }
    const signature = entries.map(({ id }) => id).join(',');
    if (previous === signature && list.childElementCount) return;
    previous = signature;
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 36;
    list.replaceChildren(...(entries.length ? entries.map(message) : [element('li', 'No messages yet.')]));
    if (atEnd) list.scrollTop = list.scrollHeight;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending || !text.value.trim()) return;
    sending = true;
    status.textContent = '';
    const button = form.querySelector('button');
    button.disabled = true;
    const messageText = text.value;
    try {
      await onSend({ kind: 'text', text: messageText, audience: recipient.value ? 'whisper' : 'public', recipient: recipient.value });
      if (text.value === messageText) text.value = '';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      sending = false;
      button.disabled = false;
    }
  });
  return { render };
}
