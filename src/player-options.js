// Personal settings and visit summaries never mutate the shared table.
const defaults = Object.freeze({ portraitMode: 'original', muteJukebox: false, muteAmbient: false, tokenModes: {}, mutedTracks: [], mutedEmitters: [] });
export function personalScopeKey(scope) {
  return scope?.roomId && scope?.playerId
    ? `tablewild-personal-v1:${encodeURIComponent(scope.roomId)}:${encodeURIComponent(scope.playerId)}` : null;
}
function read(key, fallback) {
  try { return key ? JSON.parse(localStorage.getItem(key)) ?? fallback : fallback; } catch { return fallback; }
}
function write(key, value) { try { if (key) localStorage.setItem(key, JSON.stringify(value)); } catch {} }
function fingerprint(value) {
  // Keep content out of persistent storage, including names and sheet fields.
  let hash = 2166136261;
  for (const c of JSON.stringify(value)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}
export function authorizedCatchupItems(projection, playerId) {
  if (!playerId) return [];
  const handouts = (projection.handouts ?? []).filter((entry) => entry.shared === true).map((entry) => ({
    key: `handout:${entry.id}`, title: entry.title,
    kind: entry.quest ? 'Quest' : entry.pages?.length ? 'Journal' : 'Shared clue', fingerprint: fingerprint(entry),
  }));
  const sheets = (projection.characters ?? []).filter((entry) => entry.ownerId === playerId).map((entry) => ({
    key: `sheet:${entry.id}`, title: entry.fields?.name || 'Your character sheet', kind: 'Your sheet', fingerprint: fingerprint(entry),
  }));
  return [...handouts, ...sheets, ...(projection.mapName ? [{ key: 'scene', title: projection.mapName, kind: 'Scene',
    fingerprint: fingerprint([projection.sceneId ?? null, projection.mapName]) }] : [])];
}
export function catchupChanges(items, baseline) {
  if (!baseline) return [];
  return items.filter((item) => baseline[item.key] !== item.fingerprint).map((item) => ({ ...item, change: baseline[item.key] ? 'Updated' : 'New' }));
}
function node(tag, text, attrs = {}) {
  const element = document.createElement(tag); Object.assign(element, attrs);
  if (text !== undefined) element.textContent = text;
  return element;
}

export async function confirmPublicShare({ kind = 'Handout', item, linked = [], audience = [] }) {
  if (!item) return false;
  const dialog = node('dialog', undefined, { className: 'dialog player-share-preview' });
  const heading = node('h2', 'Check before sharing');
  heading.id = `share-check-${crypto.randomUUID()}`;
  dialog.setAttribute('aria-labelledby', heading.id);
  dialog.append(heading, node('p', `${kind}: ${item.title || item.label || 'Untitled'}`),
    node('p', 'Public sharing includes every named player and spectators, including people who join later.'));
  if (audience.length) dialog.append(node('p', 'Current audience: ' + audience.map((entry) => `${entry.name || 'Unnamed viewer'}${entry.role === 'spectator' ? ' (spectator)' : ''}`).join(', ')));
  dialog.append(node('p', 'Review the complete content below for spoilers. Sharing does not detect secrets automatically.'));
  const content = node('div', undefined, { className: 'dialog-content' });
  content.append(node('h3', item.title || item.label || 'Public content'));
  for (const text of [item.text, item.description].filter(Boolean)) content.append(node('p', text));
  if (item.quest) content.append(node('p', `Quest: ${item.quest}`));
  for (const page of item.pages ?? []) content.append(node('h3', page.title), node('p', page.text));
  if (item.image) content.append(node('img', undefined, { src: item.image, alt: 'Artwork that will be shared', width: 240 }));
  if (item.pdf) {
    content.append(node('p', 'The entire PDF attachment will also be public. Review every page before sharing.'));
    const attachment = node('a', 'Download the complete PDF to review', { href: item.pdf, download: 'handout-review.pdf', className: 'button compact' });
    content.append(attachment);
  }
  for (const link of linked) content.append(node('p', link.description || (link.visible
    ? `Linked content is already public: ${link.title || 'Handout'}.`
    : kind === 'Map pin'
      ? 'The linked handout is GM only. This pin stays invisible to players until its handout is shared. Sharing a pin does not share the handout.'
      : 'Linked content is GM only and will remain unavailable to players. Sharing this item does not share its linked handout.')));
  dialog.append(content);
  const cancel = node('button', 'Cancel', { type: 'button', className: 'button' });
  const share = node('button', 'Share with players and spectators', { type: 'button', className: 'button' });
  dialog.append(cancel, share);
  document.body.append(dialog);
  return new Promise((resolve) => {
    let accepted = false;
    cancel.onclick = () => dialog.close();
    share.onclick = () => { accepted = true; dialog.close(); };
    dialog.addEventListener('close', () => { dialog.remove(); resolve(accepted); }, { once: true });
    dialog.showModal(); cancel.focus();
  });
}

export function setupPlayerOptions({ root, isGM, getScope = () => null, getAudience = () => [], onChange = () => {} }) {
  const panel = node('section', undefined, { className: 'player-options-panel' });
  panel.append(node('h3', 'Your table preferences'), node('p', 'These settings affect only your view and sound on this device.'));
  const portrait = node('select');
  for (const [value, text] of [['original', 'Original token art'], ['initials', 'Token initials'], ['neutral', 'Neutral token shapes']]) portrait.append(node('option', text, { value }));
  const portraitLabel = node('label', 'Token portraits '); portraitLabel.append(portrait); panel.append(portraitLabel);
  const toggles = {};
  for (const [key, label] of [['muteJukebox', 'Mute jukebox for me'], ['muteAmbient', 'Mute ambient audio for me']]) {
    const input = node('input', undefined, { type: 'checkbox' });
    const wrapper = node('label', label + ' '); wrapper.append(input); panel.append(wrapper); toggles[key] = input;
    input.onchange = () => save({ [key]: input.checked });
  }
  portrait.onchange = () => save({ portraitMode: portrait.value });
  const individual = node('details'); individual.append(node('summary', 'Individual portraits and sounds'));
  const individuals = node('div'); individual.append(individuals); panel.append(individual);
  const catchup = node('section'); catchup.append(node('h3', 'Since your last visit'));
  const status = node('p'); const list = node('ul');
  const seen = node('button', 'Mark caught up', { type: 'button', className: 'button compact' });
  catchup.append(status, list, seen); panel.append(catchup); root?.append(panel);
  let scopeKey, prefs = { ...defaults }, baseline = null, latest = {}, latestItems = [];
  function syncScope() {
    const next = personalScopeKey(getScope());
    if (next === scopeKey) return;
    scopeKey = next;
    const saved = read(scopeKey && scopeKey + ':preferences', {});
    prefs = { portraitMode: ['original', 'initials', 'neutral'].includes(saved.portraitMode) ? saved.portraitMode : 'original', muteJukebox: saved.muteJukebox === true, muteAmbient: saved.muteAmbient === true,
      tokenModes: saved.tokenModes && typeof saved.tokenModes === 'object' && !Array.isArray(saved.tokenModes) ? saved.tokenModes : {},
      mutedTracks: Array.isArray(saved.mutedTracks) ? saved.mutedTracks.filter((id) => typeof id === 'string') : [],
      mutedEmitters: Array.isArray(saved.mutedEmitters) ? saved.mutedEmitters.filter((id) => typeof id === 'string') : [] };
    baseline = read(scopeKey && scopeKey + ':visit', null);
    latest = {}; latestItems = [];
    portrait.value = prefs.portraitMode;
    for (const key of Object.keys(toggles)) toggles[key].checked = prefs[key];
  }
  function save(change) { syncScope(); prefs = { ...prefs, ...change }; write(scopeKey && scopeKey + ':preferences', prefs); onChange({ ...prefs }); }
  function render(projection = {}) {
    syncScope();
    panel.hidden = !scopeKey;
    catchup.hidden = isGM || !scopeKey;
    if (!scopeKey) { individuals.replaceChildren(); list.replaceChildren(); return; }
    renderIndividuals(projection);
    if (isGM) return;
    latestItems = authorizedCatchupItems(projection, getScope()?.playerId);
    latest = Object.fromEntries(latestItems.map((entry) => [entry.key, entry.fingerprint]));
    const changes = catchupChanges(latestItems, baseline);
    // Only resolve titles against the current authorized projection; removed items never appear.
    list.replaceChildren(...changes.map((entry) => node('li', `${entry.change} ${entry.kind.toLowerCase()}: ${entry.title}`)));
    status.textContent = baseline ? changes.length ? `${changes.length} change${changes.length === 1 ? '' : 's'} available to you.` : 'You are caught up.' : 'Your next visit will show changes from this visit.';
    seen.hidden = !changes.length;
    write(scopeKey + ':visit', latest);
  }
  function renderIndividuals(projection) {
    const signature = JSON.stringify([(projection.tokens ?? []).map(({ id, name }) => [id, name]), (projection.jukebox?.tracks ?? []).map(({ id, title }) => [id, title]), (projection.regions?.regions ?? []).filter((entry) => entry.kind === 'audio' && (isGM || entry.visibility !== 'gm')).map(({ id, label }) => [id, label]), prefs]);
    if (individuals.dataset.signature === signature) return;
    individuals.dataset.signature = signature;
    const rows = [];
    for (const token of projection.tokens ?? []) {
      const wrapper = node('label', `${token.name || 'Token'} portrait `);
      const select = node('select');
      for (const [value, text] of [['default', 'Use default'], ['original', 'Original art'], ['initials', 'Initial'], ['neutral', 'Neutral shape']]) select.append(node('option', text, { value }));
      select.value = prefs.tokenModes[token.id] || 'default';
      select.onchange = () => {
        const tokenModes = { ...prefs.tokenModes };
        if (select.value === 'default') delete tokenModes[token.id]; else tokenModes[token.id] = select.value;
        save({ tokenModes });
      };
      wrapper.append(select); rows.push(wrapper);
    }
    for (const [key, sounds] of [['mutedTracks', projection.jukebox?.tracks ?? []], ['mutedEmitters', (projection.regions?.regions ?? []).filter((entry) => entry.kind === 'audio' && (isGM || entry.visibility !== 'gm'))]]) {
      for (const sound of sounds) {
        const wrapper = node('label', `Mute ${key === 'mutedTracks' ? 'track' : 'ambient source'}: ${sound.title || sound.label || 'Audio'} `);
        const input = node('input', undefined, { type: 'checkbox', checked: prefs[key].includes(sound.id) });
        input.onchange = () => save({ [key]: input.checked ? [...new Set([...prefs[key], sound.id])] : prefs[key].filter((id) => id !== sound.id) });
        wrapper.append(input); rows.push(wrapper);
      }
    }
    individuals.replaceChildren(...rows);
  }
  seen.onclick = () => { baseline = { ...latest }; list.replaceChildren(); seen.hidden = true; status.textContent = 'You are caught up.'; write(scopeKey + ':visit', latest); };
  syncScope();
  return {
    render,
    preferences() { syncScope(); return { ...prefs }; },
    tokenAppearance(token) {
      syncScope(); const mode = prefs.tokenModes[token.id] || prefs.portraitMode;
      return mode === 'initials' || mode === 'neutral' ? { ...token, image: null, personalPortraitMode: mode } : token;
    },
    confirmShare(options) { return confirmPublicShare({ ...options, audience: getAudience() }); },
    destroy() { panel.remove(); },
  };
}
