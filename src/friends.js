const HANDLE_RE = /^[a-zA-Z0-9_]{3,24}$/;

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function setupFriends({ dialog, openButton, api, beforeDiscordRedirect, onSessionChange, roomInvites }) {
  if (!dialog || !openButton || !api) throw new TypeError('Friends need a dialog, open button, and API.');
  const doc = dialog.ownerDocument;
  const form = element(doc, 'div', 'dialog-content friends-content');
  const header = element(doc, 'div', 'section-heading first friends-header');
  const title = element(doc, 'h2', '', 'Tablewild account'); title.id = 'friends-dialog-title';
  const close = element(doc, 'button', 'icon-button', 'Close'); close.type = 'button'; close.setAttribute('aria-label', 'Close account dialog');
  header.append(title, close);
  const status = element(doc, 'p', 'friends-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const error = element(doc, 'p', 'input-error friends-error'); error.setAttribute('role', 'alert'); error.hidden = true;
  const content = element(doc, 'div', 'friends-content-body');
  const policies = element(doc, 'nav', 'policy-links friends-policy-links');
  policies.setAttribute('aria-label', 'Tablewild policies');
  for (const [title, url] of [['Terms of Service', './terms.html'], ['Privacy Policy', './privacy.html']]) {
    const link = element(doc, 'a', '', title);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    policies.append(link);
  }
  form.append(header, status, error, content, policies); dialog.replaceChildren(form);
  dialog.setAttribute('aria-labelledby', title.id);
  let busy = false;
  let generation = 0;

  function setError(message = '') { error.textContent = message; error.hidden = !message; }
  function setBusy(value) {
    busy = value;
    form.setAttribute('aria-busy', String(value));
    content.querySelectorAll('button,input,select').forEach(control => { control.disabled = value; });
  }
  function button(text, callback, cls = 'button compact') {
    const node = element(doc, 'button', cls, text); node.type = 'button'; node.addEventListener('click', callback); return node;
  }
  function field(labelText, type, name, { autocomplete = '', maxLength } = {}) {
    const label = element(doc, 'label', '', labelText);
    const input = doc.createElement('input'); input.type = type; input.name = name; input.required = true;
    if (autocomplete) input.autocomplete = autocomplete;
    if (maxLength) input.maxLength = maxLength;
    label.append(input); return { label, input };
  }
  async function action(fn, success = '') {
    if (busy) return;
    const requestGeneration = generation;
    setError(''); setBusy(true); status.textContent = '';
    try {
      const result = await fn();
      if (requestGeneration !== generation || !dialog.open) return;
      await load({ success: typeof success === 'function' ? success(result) : success });
    }
    catch (failure) {
      if (requestGeneration === generation && dialog.open) setError(failure?.message || 'That request could not be completed.');
    } finally {
      setBusy(false);
      if (requestGeneration !== generation && dialog.open) void refresh();
    }
  }
  async function openDiscord(start) {
    if (busy) return;
    const requestGeneration = generation;
    setError(''); setBusy(true); status.textContent = 'Opening Discord…';
    try {
      await beforeDiscordRedirect?.();
      if (requestGeneration === generation && dialog.open) await start();
    } catch (failure) {
      if (requestGeneration === generation && dialog.open) setError(failure?.message || 'Could not open Discord.');
    } finally {
      status.textContent = '';
      setBusy(false);
      if (requestGeneration !== generation && dialog.open) void refresh();
    }
  }
  function signedOut() {
    content.replaceChildren();
    const tabs = element(doc, 'div', 'friends-auth-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Account access');
    const signIn = button('Sign in', () => renderAuth('signin'), 'button friends-tab'); signIn.setAttribute('role', 'tab'); signIn.setAttribute('aria-selected', 'true');
    const register = button('Create account', () => renderAuth('register'), 'button friends-tab'); register.setAttribute('role', 'tab'); register.setAttribute('aria-selected', 'false');
    tabs.append(signIn, register); content.append(tabs); renderAuth('signin');
  }
  function renderAuth(mode) {
    const tabs = content.querySelector('.friends-auth-tabs');
    if (tabs) Array.from(tabs.children).forEach((tab, index) => tab.setAttribute('aria-selected', String((mode === 'signin' ? 0 : 1) === index)));
    content.querySelector('.friends-auth-form')?.remove();
    const auth = element(doc, 'form', 'friends-auth-form');
    const email = field('Email', 'email', 'email', { autocomplete: 'email', maxLength: 254 });
    const password = field('Password', 'password', 'password', { autocomplete: mode === 'signin' ? 'current-password' : 'new-password', maxLength: 128 });
    const registering = mode === 'register';
    const submit = element(doc, 'button', 'button primary', registering ? 'Create account' : 'Sign in'); submit.type = 'submit';
    auth.append(email.label, password.label);
    let agree;
    if (registering) {
      password.input.minLength = 8;
      const help = element(doc, 'p', 'field-help', 'Use at least eight characters. Check your inbox if your account requires email confirmation.');
      const consent = element(doc, 'div', 'friends-consent');
      const label = element(doc, 'label', 'friends-consent-label');
      agree = element(doc, 'input');
      agree.type = 'checkbox';
      agree.name = 'terms';
      agree.required = true;
      label.append(agree, element(doc, 'span', '', 'I agree to the Tablewild Terms of Service.'));
      consent.append(policies, label);
      auth.append(help, consent);
    } else {
      form.append(policies);
    }
    auth.append(submit); auth.addEventListener('submit', event => {
      event.preventDefault(); if (busy) return;
      const address = email.input.value.trim();
      const secret = password.input.value;
      if (registering && !agree.checked) return;
      void action(async () => {
        const session = registering ? await api.signUp(address, secret, agree.checked) : await api.signIn(address, secret);
        if (session) onSessionChange?.();
        return session;
      }, (session) => registering && !session ? 'Check your email for a confirmation link.' : 'Signed in.');
    });
    content.append(auth);
    if (!registering) {
      const discord = button('Sign in with Discord', () => void openDiscord(api.signInWithDiscord), 'button');
      const consent = element(doc, 'p', 'field-help', 'By signing in with Discord, you agree to the Tablewild Terms of Service.');
      consent.id = 'friends-discord-terms';
      discord.setAttribute('aria-describedby', consent.id);
      auth.append(discord, consent);
    }
  }
  function openRoomInvite(row, friend) {
    const room = roomInvites.room();
    if (!room) return setError('Start a live room to invite a friend.');
    setError();
    content.querySelector('.friends-room-send')?.remove();
    const inviteForm = element(doc, 'form', 'friends-room-send');
    const label = element(doc, 'label', '', 'Player slot');
    const select = element(doc, 'select');
    select.append(new Option(`New player slot for @${friend.handle}`, ''),
      ...room.players.map(({ id, name }) => new Option(name, id)));
    label.append(select);
    const controls = element(doc, 'div', 'friends-room-actions');
    const submit = element(doc, 'button', 'button compact primary', 'Send invite');
    submit.type = 'submit';
    controls.append(submit, button('Cancel', () => {
      inviteForm.remove();
      row.querySelector('.friends-room-open')?.focus();
    }));
    inviteForm.append(label, controls);
    inviteForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const playerId = select.value;
      void action(() => roomInvites.send(room.id, friend.id, playerId), () => `Room invite sent to @${friend.handle}.`);
    });
    row.append(inviteForm);
    select.focus();
  }
  function roomInvitationList() {
    const section = element(doc, 'section', 'friends-group');
    const heading = element(doc, 'h3', '', 'Room invitations');
    const list = element(doc, 'ul', 'friends-list');
    list.setAttribute('aria-live', 'polite');
    let loading = false;
    async function loadInvites() {
      if (loading) return;
      loading = true;
      refreshButton.disabled = true;
      list.replaceChildren(element(doc, 'li', 'friends-empty', 'Loading room invitations…'));
      try {
        const { invitations } = await roomInvites.list();
        if (!section.isConnected || !dialog.open) return;
        list.replaceChildren(...invitations.map(({ id, name, inviter, playerName }) => {
          const row = element(doc, 'li', 'friends-row');
          const detail = element(doc, 'div', 'friends-handle');
          detail.append(element(doc, 'strong', '', name),
            element(doc, 'div', 'friends-empty', `From @${inviter}` + (playerName ? ` · Join as ${playerName}` : '')));
          const join = element(doc, 'a', 'button compact primary', 'Join room');
          join.href = roomInvites.link(id);
          if (roomInvites.newTab) {
            join.target = '_blank';
            join.rel = 'noopener noreferrer';
          }
          join.addEventListener('click', () => dialog.close());
          row.append(detail, join);
          return row;
        }));
        if (!invitations.length) list.append(element(doc, 'li', 'friends-empty', 'No room invitations.'));
      } catch {
        list.replaceChildren(element(doc, 'li', 'friends-empty', 'Room invitations are unavailable. Try refreshing.'));
      } finally {
        loading = false;
        refreshButton.disabled = false;
      }
    }
    const refreshButton = button('Refresh invites', () => void loadInvites());
    const header = element(doc, 'div', 'friends-row');
    heading.classList.add('friends-handle');
    header.append(heading, refreshButton);
    section.append(header, list);
    content.append(section);
    void loadInvites();
  }
  function renderAccount(data) {
    content.replaceChildren();
    form.append(policies);
    const identity = element(doc, 'div', 'friends-account-summary');
    identity.append(element(doc, 'p', 'field-label', 'Signed in as'), element(doc, 'strong', '', data.email || 'Tablewild account'));
    content.append(identity);
    if (data.discordLinked) identity.append(element(doc, 'p', 'field-help', 'Discord connected'));
    else content.append(button('Connect Discord', () => void openDiscord(api.connectDiscord)));
    if (roomInvites) roomInvitationList();
    const signOut = button('Sign out', () => void action(async () => {
      await api.signOut();
      onSessionChange?.();
    }, 'Signed out.'), 'button friends-signout');
    if (!data.profile?.handle) {
      const setup = element(doc, 'form', 'friends-handle-form');
      setup.append(element(doc, 'h3', '', 'Choose your handle'), element(doc, 'p', 'field-help', 'Friends can find you using this exact handle. Use 3–24 letters, numbers, or underscores.'));
      const handle = field('Handle', 'text', 'handle', { autocomplete: 'username', maxLength: 24 }); handle.input.pattern = '[A-Za-z0-9_]{3,24}'; handle.input.minLength = 3; setup.append(handle.label);
      const submit = element(doc, 'button', 'button primary', 'Save handle'); submit.type = 'submit'; setup.append(submit);
      setup.addEventListener('submit', event => { event.preventDefault(); const value = handle.input.value.trim(); if (!HANDLE_RE.test(value)) { setError('Use 3–24 letters, numbers, or underscores.'); return; } void action(() => api.setHandle(value), 'Handle saved.'); });
      content.append(setup, signOut); return;
    }
    content.append(element(doc, 'p', 'friends-handle-display', '@' + data.profile.handle));
    const addForm = element(doc, 'form', 'friends-add-form');
    const handle = field('Add a friend by exact handle', 'text', 'friend-handle', { autocomplete: 'off', maxLength: 24 }); handle.input.pattern = '[A-Za-z0-9_]{3,24}'; handle.input.minLength = 3;
    const submit = element(doc, 'button', 'button primary', 'Send request'); submit.type = 'submit'; addForm.append(handle.label, submit);
    addForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = handle.input.value.trim();
      if (!HANDLE_RE.test(value)) { setError('Enter an exact handle using 3–24 letters, numbers, or underscores.'); return; }
      void action(() => api.requestFriend(value), (result) => {
        if (result?.status === 'accepted') return 'You’re already friends.';
        if (result?.existing && result.direction === 'incoming') return 'They already sent you a request.';
        return result?.existing ? 'Your request is already pending.' : 'Friend request sent.';
      });
    });
    content.append(addForm);
    const groups = [
      ['Incoming requests', (data.friends || []).filter(friend => friend.status === 'pending' && friend.direction === 'incoming')],
      ['Sent requests', (data.friends || []).filter(friend => friend.status === 'pending' && friend.direction === 'outgoing')],
      ['Friends', (data.friends || []).filter(friend => friend.status === 'accepted')],
    ];
    for (const [heading, friends] of groups) {
      const section = element(doc, 'section', 'friends-group'); section.append(element(doc, 'h3', '', heading));
      const list = element(doc, 'ul', 'friends-list');
      if (!friends.length) list.append(element(doc, 'li', 'friends-empty', 'None yet.'));
      for (const friend of friends) {
        const row = element(doc, 'li', 'friends-row'); row.append(element(doc, 'span', 'friends-handle', '@' + String(friend.handle || 'Unknown')));
        if (friend.status === 'pending' && friend.direction === 'incoming') {
          row.append(button('Accept', () => void action(() => api.respondFriend(friend.id, 'accept'), 'Friend request accepted.'), 'button compact primary'));
          row.append(button('Decline', () => void action(() => api.respondFriend(friend.id, 'remove'), 'Request declined.')));
        } else if (friend.status === 'pending') row.append(button('Cancel', () => void action(() => api.respondFriend(friend.id, 'remove'), 'Request canceled.')));
        else {
          if (roomInvites?.room()) {
            row.append(button('Invite to room', () => {
              if (!roomInvites.direct) return openRoomInvite(row, friend);
              const room = roomInvites.room();
              if (room) void action(() => roomInvites.send(room.id, friend.id), `Room invite sent to @${friend.handle}.`);
            }, 'button compact friends-room-open'));
          }
          row.append(button('Remove', () => void action(() => api.respondFriend(friend.id, 'remove'), 'Friend removed.')));
        }
        list.append(row);
      }
      section.append(list); content.append(section);
    }
    content.append(signOut);
  }
  async function load({ success = '' } = {}) {
    const requestGeneration = generation;
    status.textContent = success || 'Loading account…';
    try {
      const session = await api.session();
      if (requestGeneration !== generation || !dialog.open) return;
      if (!session) { signedOut(); status.textContent = success; return; }
      const data = await api.friends();
      if (requestGeneration !== generation || !dialog.open) return;
      renderAccount({ ...data, email: session.email, discordLinked: session.discordLinked }); status.textContent = success;
    } catch (failure) {
      if (requestGeneration !== generation || !dialog.open) return;
      setError(failure?.message || 'Could not load account details.');
    }
  }
  async function refresh({ success = '', error: returnError = '' } = {}) {
    if (busy) return;
    const requestGeneration = generation;
    setError(''); setBusy(true);
    try {
      await load({ success });
      if (returnError && requestGeneration === generation && dialog.open) setError(returnError);
    }
    finally {
      setBusy(false);
      if (requestGeneration !== generation && dialog.open) void refresh();
    }
  }
  function open(result) {
    if (!dialog.open) dialog.showModal();
    generation++;
    return refresh(result);
  }
  close.addEventListener('click', () => dialog.close());
  openButton.addEventListener('click', () => void open());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { generation++; setError(''); status.textContent = ''; });
  return { refresh, open, close: () => dialog.close() };
}
