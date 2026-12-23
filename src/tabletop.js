import { setupDiceTray } from './dice-tray.js';
import { mountRulebook } from './tabletop-rules.js';
import { capturePlay } from './tabletop-card-flight.js';
import { games, capacity, colorRules } from '../supabase/functions/tablewild-tabletop/catalog.js';
import { send } from './tabletop-api.js';
import { setupTableCall } from './table-call.js';
import { setupFriends } from './friends.js';
import { accountApi } from './account-api.js';
import { loadGame, renderGame } from './tabletop-games.js';
import { mountSeats } from './tabletop-seats.js';
import { guestAppearance, mountWildlingEditor } from './wildling-editor.js';
import { wildling } from './wildling.js';
import { emotes, wildlingColor } from '../supabase/functions/tablewild-tabletop/wildling-data.js';

const $ = id => document.getElementById(id);
const game = id => games.find(g => g.id === id);
const player = id => room.players.find(p => p.id === id);
const invite = new URLSearchParams(location.hash.slice(1)).get('table');
const activeKey = 'tablewild-active-table';
const locationBase = location.pathname + location.search;
let room, timer, busy = false, joining = false, sequence = 0;
let selected = [];
let clockOffset = 0;
let lastMessage;
let realtimeInput;
let realtimeResync = false;
let lastLatency = null;

function node(tag, text, className = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

const dice = setupDiceTray($('dice-tray'), document.querySelector('#table-stage .felt'));
let closeBook;
const seating = mountSeats($('table-stage'), $('players'), node);
const tableCall = setupTableCall($('call-panel'), {
  api: {
    call: (code, session) => send({ type: 'call-read', code, session }),
    updateCall: (code, session, action) => send({ type: 'call-update', code, session, ...action }),
  },
  async saveDiscordVoice(url) {
    const code = room?.code;
    if (!code) throw new Error('Join the table to edit its Discord link.');
    try {
      await send({ type: 'discord-voice', code, url });
    } finally {
      if (room?.code === code) sync();
    }
  },
});
mountWildlingEditor({ getSeat: () => room && player(room.me), refresh: () => sync() });
setupFriends({
  dialog: $('friends-dialog'), openButton: $('friends-open'), api: accountApi,
  onSessionChange: () => { if (room) sync(); },
  roomInvites: {
    direct: true,
    newTab: true,
    list: () => send({ type: 'friend-invitations' }),
    link: code => locationBase + '#table=' + encodeURIComponent(code),
    room: () => room && room.host === room.me ? { id: room.code } : null,
    send: (code, friendId) => send({ type: 'invite-friend', code, friendId }),
  },
});

const previewLooks = [
  { body:'honey', hat:'none', clothing:'scarf', clothingColor:'wine', hair:'swept', glasses:'goggles', accessory:'satchel' },
  { body:'aqua', hat:'wizard' },
  { body:'lime', hat:'top', clothing:'suit', glasses:'monocle', accessory:'none' },
  { body:'violet', hat:'none', clothing:'armor', accessory:'gem' },
];
for (const look of previewLooks) {
  const figure = node('div', '', 'lobby-wildling');
  figure.append(wildling(look));
  $('lobby-table').append(figure);
}
for (const [emote, label] of Object.entries(emotes)) {
  const button = node('button', label);
  button.type = 'button';
  button.onclick = () => request({ type: 'emote', emote });
  $('emote-buttons').append(button);
}

function gameplayView({ players, gestures, chat, discordVoiceUrl, discordVoiceEditor, ...data }) {
  return { ...data, players: players.map(({ appearance, ...seat }) =>
    data.game === 'carpetball' ? { ...seat, color: wildlingColor({ ...seat, appearance }) } : seat) };
}

function drawChat(messages = []) {
  const latest = messages.at(-1)?.id;
  if (latest === lastMessage) return;
  lastMessage = latest;
  const list = $('table-messages');
  list.replaceChildren(...messages.map(({ name, text }) => {
    const row = node('li', '');
    row.append(node('strong', name), document.createTextNode(' ' + text));
    return row;
  }));
  list.scrollTop = list.scrollHeight;
}

function notice(message = '') {
  $('notice').hidden = !message;
  $('notice').textContent = message;
}

function mode(join) {
  joining = join;
  $('join').setAttribute('aria-pressed', join);
  $('create').setAttribute('aria-pressed', !join);
  $('enter').textContent = join ? 'Join room' : 'Create room';
  $('code-label').hidden = !join;
  $('code').required = join;
  $('name').required = !join;
  $('name').placeholder = join ? 'Optional display name' : 'Your name at the table';
  $('game-fields').hidden = join;
  notice();
}

function warning(id, spec) {
  $(id).hidden = !spec.warning;
  $(id).textContent = spec.warning || '';
}

const rulesFor = (spec, colorMode) => spec.id === 'eights' && colorMode ? colorRules : spec.rules;
const playerLimit = spec => {
  const roomCapacity = spec.roomCapacity ?? capacity;
  const max = spec.max ?? (spec.id === 'chess' ? 2 : roomCapacity);
  const players = (spec.min === max ? max : spec.min + '–' + max) + ' players';
  return max === roomCapacity ? players : players + ' · Up to ' + (roomCapacity - spec.min) + ' spectators';
};
function describe() {
  const spec = game($('game').value);
  $('power').parentElement.hidden = spec.id !== 'eights';
  $('conquest-format-label').hidden = spec.id !== 'conquest';
  $('rules').textContent = rulesFor(spec, $('power').checked);
  warning('warning', spec);
  $('limits').textContent = playerLimit(spec) + (spec.id === 'chess' ? '' : ' · ' + spec.format);
}

for (const { id, title } of games) {
  for (const select of ['game', 'change']) $(select).add(new Option(title, id));
}
$('game').onchange = describe;
$('power').onchange = describe;
describe();
$('join').onclick = () => mode(true);
$('create').onclick = () => mode(false);
$('lobby').onsubmit = event => {
  event.preventDefault();
  request({
    name: $('name').value, game: $('game').value, powerups: $('power').checked,
    conquestMode: $('conquest-format').value,
    type: joining ? 'join' : 'create', code: $('code').value.toUpperCase().replace(/[\s-]/g, ''),
  });
};

function lobby() {
  closeBook?.();
  dice.hide();
  room = null;
  tableCall.setRoom(null, false);
  tableCall.setDiscordVoice(null, false);
  $('call-panel').open = false;
  seating.clear();
  $('emote-status').textContent = '';
  selected = [];
  realtimeInput = null;
  realtimeResync = false;
  lastLatency = null;
  clearTimeout(timer);
  $('settings').close();
  $('play-card').close();
  $('entry').hidden = $('home').hidden = false;
  $('room').hidden = $('tools').hidden = true;
  for (const id of ['cards', 'answers', 'players', 'center', 'seats', 'status', 'hint']) $(id).replaceChildren();
  history.replaceState(null, '', locationBase);
  drawChat();
  $('table-message').value = '';
  try { sessionStorage.removeItem(activeKey); } catch {}
  mode(false);
}

async function request(action, poll = false) {
  if (busy) return;
  clearTimeout(timer);
  const seq = ++sequence;
  if (!poll) {
    busy = true;
    $('enter').disabled = true;
    $('manage').disabled = true;
    notice();
  }
  let delay = 2200;
  let retrySeat = false;
  try {
    const fly = capturePlay(room, action);
    const sentAt = performance.now();
    const { serverTime, ...data } = await send({
      code: room?.code, selection: room?.selection, turn: room?.match?.turn,
      appearance: guestAppearance(), ...action,
    });
    if (seq !== sequence) return;
    lastLatency = Math.round(performance.now() - sentAt);
    if (serverTime) clockOffset = serverTime - Date.now();
    if (data.left) return lobby();
    // Keep the lobby lightweight and load only the game whose match arrived.
    if (data.match) await loadGame(data.game);
    if (seq !== sequence) return;
    if (!room) {
      history.replaceState(null, '', locationBase + '#table=' + data.code);
      try { sessionStorage.setItem(activeKey, data.code); } catch {}
      $('entry').hidden = $('home').hidden = true;
      $('room').hidden = $('tools').hidden = false;
    }
    const newTurn = room?.match?.turn !== data.match?.turn;
    if (newTurn) $('play-card').close();
    const showTable = newTurn || data.match?.phase !== room?.match?.phase || action.type === 'play';
    if (newTurn || data.match?.played) selected = [];
    const changed = !room || JSON.stringify(gameplayView(data)) !== JSON.stringify(gameplayView(room));
    const fresh = room?.selection !== data.selection;
    if (!room || room.game !== data.game || room.powerups !== data.powerups) {
      closeBook?.();
      closeBook = mountRulebook({ gameId: data.game, anchor: $('title').parentElement, powerups: data.powerups });
      if (['conquest', 'market', 'hex-settlement'].includes(data.game)) dice.warm();
    }
    if (fresh) {
      dice.hide();
      realtimeInput = null;
      realtimeResync = false;
    }
    // A seated observer can receive the start and first throw in one poll.
    const lastRoll = !room ? Infinity : fresh ? 0 : room.match?.rolls?.at(-1)?.id ?? 0;
    room = data;
    tableCall.setRoom(room.code, true);
    tableCall.setDiscordVoice(room.discordVoiceUrl ?? null, room.me === room.host || room.me === room.discordVoiceEditor);
    drawChat(room.chat);
    if (action.type === 'table-chat' && $('table-message').value.trim() === action.text) $('table-message').value = '';
    seating.draw(room);
    seating.animate(room, Date.now() + clockOffset);
    $('table-stage').classList.toggle('holding-private', !!room.match?.hand?.length
      && ['blanks', 'eights', 'holdem', 'lier', 'spoons', 'blackjack'].includes(room.game));
    if (room.match && ['sketch','spoons'].includes(room.game)) delay = room.game === 'sketch' ? 850 : 600;
    if (room.match?.phase === 'play' && ['conquest', 'hex-settlement'].includes(room.game)) delay = 1000;
    if (room.match?.phase === 'play' && ['carpetball', 'pool'].includes(room.game)) delay = 550;
    if (room.match && room.match.phase !== 'finished' && room.game === 'air-hockey') {
      delay = room.match.order.includes(room.me) ? 65 : 130;
    }
    if (changed) {
      // Keep a bid in progress when another bidder submits.
      const price = !newTurn && $('answers').querySelector('input');
      const focused = price && document.activeElement === price;
      const scroll = $('cards').scrollLeft;
      render();
      const cards = [...$('cards').children];
      cards.forEach((card,i) => {
        const t = (2*i-cards.length+1)/Math.max(1,cards.length-1);
        card.style.setProperty('--tilt',t*10+'deg');
        card.style.setProperty('--drop',t*t*12+'px');
      });
      $('cards').scrollLeft = scroll;
      const replacement = price && $('answers').querySelector('input');
      if (replacement) {
        replacement.value = price.value;
        if (focused) replacement.focus({ preventScroll: true });
      }
    }
    const turnPanel = room.game === 'conquest' && room.match ? $('status') : $('center');
    if (showTable && turnPanel.getBoundingClientRect().top < 0) turnPanel.scrollIntoView({ block: 'start' });
    fly?.();
    for (const event of room.match?.rolls ?? []) {
      if (event.id <= lastRoll) continue;
      if (event.attack) {
        for (const [role, side] of [['Attack', event.attack], ['Defense', event.defense]]) {
          dice.play({
            dice: side.dice.map(value => ({ sides: 6, value })),
            color: side.color, total: side.dice.join(', '),
          }, role + ' · ' + side.name);
        }
      } else {
        const seat = player(event.player);
        const [a,b] = event.dice;
        dice.play({
          dice: event.dice.map(value => ({ sides: 6, value })),
          color: event.color ?? (seat && wildlingColor(seat)),
          total: ['market', 'hex-settlement'].includes(room.game) ? a + ' + ' + b + ' = ' + (a+b) : a + ' vs ' + b,
        }, event.name ?? seat?.name);
      }
    }
    if ($('notice').textContent.startsWith('Reconnecting')) notice();
  } catch (error) {
    if (seq !== sequence) return;
    if ([401, 403, 404].includes(error.status) && room) lobby();
    if (poll && room?.game === 'air-hockey' && action.type !== 'sync' && [400, 409].includes(error.status)) {
      realtimeResync = true;
      delay = 90;
      return;
    }
    delay = 5000;
    retrySeat = !room && action.type === 'sync' && Boolean(action.code)
      && (!error.status || error.status === 429 || error.status >= 500);
    notice((poll && room) || retrySeat ? 'Reconnecting… ' + error.message : error.message);
  } finally {
    if (seq === sequence) {
      busy = false;
      $('enter').disabled = false;
      $('manage').disabled = false;
      if (room) timer = setTimeout(sync, document.hidden ? 15000 : delay);
      else if (retrySeat) timer = setTimeout(() => request(action, true), delay);
    }
  }
}
function sync() {
  if (!room || busy) return;
  const input = !document.hidden && !realtimeResync && realtimeInput?.();
  realtimeResync = false;
  request(input || { type: 'sync' }, true);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

function render() {
  const { match, players, me, host } = room;
  const spec = game(room.game);
  const waiting = !match || match.phase === 'finished';
  const missing = spec.min - players.length;
  const uneven = spec.evenSeats && players.length % 2 !== 0;
  const handFoot = room.game === 'hand-and-foot';
  $('manage').hidden = me !== host;
  if (me !== host) $('settings').close();
  $('claim').hidden = !room.canClaim || me === host;
  $('title').textContent = spec.title;
  warning('room-warning', match ? {} : spec);
  $('room').dataset.game = room.game;
  const unit = ['holdem','blackjack'].includes(room.game) ? 'Hand ' : room.game === 'lier' ? 'Turn ' : 'Round ';
  const format = room.game === 'conquest'
    ? ((match?.mode ?? room.conquestMode) === 'quick' ? 'Quick Conquest' : 'Classic Conquest')
    : room.powerups ? match && !match.colorDeck ? 'Power-ups on' : 'Color Clash' : spec.format;
  $('round').textContent = (match ? unit + match.round : 'Room lobby') + ' · ' + format;
  $('room-code').textContent = room.code;
  $('start').hidden = !waiting || me !== host || (Boolean(match) && Boolean(spec.rematchInGame));
  $('start').disabled = missing > 0 || uneven;
  $('start').textContent = match ? 'Play again' : 'Start game';
  $('hand-foot-settings').hidden = !handFoot || !waiting || me !== host;
  $('hand').hidden = true;
  $('hand').querySelector('.claim-submit')?.remove();
  $('submit').hidden = true;
  $('cards').replaceChildren();
  $('answers').replaceChildren();
  const isConquest = room.game === 'conquest' && Boolean(match);
  $('answers').classList.toggle('conquest-controls', isConquest);
  if (isConquest && $('center').previousElementSibling !== $('answers')) {
    $('center').before($('status'), $('answers'));
  } else if (!isConquest && $('center').nextElementSibling !== $('status')) {
    $('center').after($('status'), $('answers'));
  }
  if (!match) {
    $('center').replaceChildren(node('div', '✦', 'stack'), node('h2', 'Invite your friends'), node('p', rulesFor(spec, room.powerups)));
    $('status').textContent = missing > 0 ? 'Waiting for ' + missing + ' more ' + (missing === 1 ? 'player' : 'players')
      : uneven ? 'Hand and Foot needs an even number of players.'
        : me === host ? 'Ready to deal' : 'Waiting for the host to start';
    return;
  }

  if (room.game !== 'blanks') return renderGame(room, {
    $, node, request, player, now: () => Date.now() + clockOffset,
    setRealtimeInput: read => { realtimeInput = read; },
    latency: () => lastLatency,
  });

  const judging = match.judge === me;
  const canPick = match.phase === 'judge' && judging;
  const prompt = node('div', match.prompt, 'prompt');
  prompt.append(node('small', 'Pick ' + match.pick));
  $('center').replaceChildren(prompt);
  if (match.winner) {
    $('status').textContent = player(match.winner).name + (waiting ? ' wins the game!' : ' wins the round! Next deal in a moment…');
  } else if (player(me).waiting) {
    $('status').textContent = 'You’re seated. Your cards arrive next round.';
  } else if (match.phase === 'judge') {
    $('status').textContent = canPick ? 'You’re the judge. Pick the winning answer.' : player(match.judge).name + ' is choosing a winner…';
  } else {
    const instruction = judging ? 'You’re the judge' : match.played ? 'Answer locked in' : 'Choose ' + match.pick + (match.pick === 1 ? ' card' : ' cards in order');
    $('status').textContent = instruction + ' · ' + match.submitted + '/' + match.needed + ' answers in';
  }
  for (const item of match.table) {
    const group = node(canPick ? 'button' : 'div', '', 'answer' + (item.won ? ' winner' : ''));
    if (item.won) group.append(node('small', '★ Winner'));
    for (const text of item.answers) group.append(node('span', text));
    if (canPick) group.onclick = () => {
      if (confirm('Award the point to “' + item.answers.join(' / ') + '”?')) request({ type: 'pick', key: item.key });
    };
    $('answers').append(group);
  }
  if (!waiting && !player(me).waiting) renderHand();
}

function renderHand() {
  const { match, me } = room;
  const playable = match.phase === 'play' && match.judge !== me && !match.played;
  $('hand').hidden = false;
  $('submit').hidden = !playable;
  $('hint').textContent = match.played ? 'Played · ' + match.played.join(' / ') : 'Only you can see these cards';
  $('cards').replaceChildren(...match.hand.map(({ text, card }) => {
    const button = node('button', text, 'card');
    button.disabled = !playable;
    button.onclick = () => {
      if (busy) return;
      if (selected.includes(card)) selected = selected.filter(id => id !== card);
      else if (selected.length < match.pick) selected.push(card);
      else selected[match.pick - 1] = card;
      markCards();
    };
    return button;
  }));
  markCards();
}

function markCards() {
  const { hand, pick } = room.match;
  [...$('cards').children].forEach((button, i) => {
    const order = selected.indexOf(hand[i].card) + 1;
    button.setAttribute('aria-pressed', !!order);
    button.dataset.order = order || '';
  });
  $('submit').disabled = selected.length !== pick;
  $('submit').textContent = 'Submit ' + selected.length + '/' + pick;
}

$('submit').onclick = () => request({ type: 'play', cards: [...selected] });
$('table-chat-form').onsubmit = event => {
  event.preventDefault();
  const text = $('table-message').value.trim();
  if (text) request({ type: 'table-chat', text });
};
$('hand-foot-settings').onsubmit = event => {
  event.preventDefault();
  $('start').click();
};
$('start').onclick = () => {
  if (room.game !== 'hand-and-foot') return request({ type: 'start' });
  request({ type: 'start', settings: {
    estimate: $('hand-foot-estimate').checked,
    negativeScores: $('hand-foot-negative').checked,
  } });
};
$('claim').onclick = () => request({ type: 'claim' });
$('leave').onclick = () => {
  if (confirm('Leave this table? An active round may be redealt.')) {
    tableCall.disconnect();
    request({ type: 'leave' });
  }
};
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $('copy').textContent = 'Copied!';
    setTimeout(() => { $('copy').textContent = 'Copy invite'; }, 2000);
  } catch { prompt('Copy the room invite', location.href); }
};
$('manage').onclick = () => {
  $('change').value = room.game;
  $('change-power').checked = room.powerups;
  $('change-conquest-format').value = room.conquestMode ?? 'classic';
  $('change').onchange();
  const discordEditor = $('discord-voice-editor');
  discordEditor.replaceChildren(new Option('Host only', ''), ...room.players
    .filter(p => p.id !== room.me).map(p => new Option(p.name, p.id)));
  discordEditor.value = room.discordVoiceEditor ?? '';
  $('seats').replaceChildren(...room.players.filter(p => p.id !== room.me).map(p => {
    const row = node('div', p.name);
    const remove = node('button', 'Remove');
    remove.onclick = () => {
      if (confirm('Remove ' + p.name + '? An active round may be redealt.')) {
        $('settings').close();
        request({ type: 'remove', id: p.id });
      }
    };
    row.append(remove);
    return row;
  }));
  $('settings').showModal();
};
$('discord-voice-editor').onchange = ({ target }) => {
  $('settings').close();
  request({ type: 'discord-voice-editor', playerId: target.value || null });
};
$('close').onclick = () => $('settings').close();
$('change').onchange = () => {
  const spec = game($('change').value);
  $('change-power').parentElement.hidden = spec.id !== 'eights';
  $('change-conquest-format-label').hidden = spec.id !== 'conquest';
  warning('change-warning',spec);
  $('change-info').textContent = playerLimit(spec) + ' · ' + rulesFor(spec, $('change-power').checked);
  const applying = (spec.id === 'eights' && $('change-power').checked !== room.powerups)
    || (spec.id === 'conquest' && $('change-conquest-format').value !== (room.conquestMode ?? 'classic'));
  $('switch').textContent = room.game !== spec.id ? 'Change game' : applying ? 'Apply rules' : 'Return to lobby';
  $('switch').disabled = room.game === spec.id && !room.match && !applying;
};
$('change-power').onchange = () => $('change').onchange();
$('change-conquest-format').onchange = () => $('change').onchange();
$('switch').onclick = () => {
  if (!room.match || confirm('End this game and clear scores for everyone?')) {
    $('settings').close();
    request({ type: 'switch', game: $('change').value, powerups: $('change-power').checked,
      conquestMode: $('change-conquest-format').value });
  }
};

if (invite) {
  mode(true);
  $('code').value = invite;
  try {
    if (sessionStorage.getItem(activeKey) === invite) request({ type: 'sync', code: invite });
  } catch {}
}
