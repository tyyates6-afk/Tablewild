import { games, capacity } from '../supabase/functions/tablewild-tabletop/catalog.js';
import { send } from './tabletop-api.js';
import { renderGame, seatDetails } from './tabletop-games.js';

const $ = id => document.getElementById(id);
const game = id => games.find(g => g.id === id);
const player = id => room.players.find(p => p.id === id);
const invite = new URLSearchParams(location.hash.slice(1)).get('table');
const activeKey = 'tablewild-active-table';
let room, timer, busy = false, joining = false, sequence = 0;
let selected = [];
let clockOffset = 0;

function node(tag, text, className = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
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
  $('game-fields').hidden = join;
  notice();
}

function describe() {
  const spec = game($('game').value);
  $('rules').textContent = spec.rules;
  $('limits').textContent = spec.min + '–' + capacity + ' players · ' + spec.format;
}

for (const { id, title } of games) {
  for (const select of ['game', 'change']) $(select).add(new Option(title, id));
}
$('game').onchange = describe;
describe();
$('join').onclick = () => mode(true);
$('create').onclick = () => mode(false);
$('lobby').onsubmit = event => {
  event.preventDefault();
  request({
    name: $('name').value, game: $('game').value,
    type: joining ? 'join' : 'create', code: $('code').value.toUpperCase().replace(/[\s-]/g, ''),
  });
};

function lobby() {
  room = null;
  selected = [];
  clearTimeout(timer);
  $('settings').close();
  $('play-card').close();
  $('entry').hidden = $('home').hidden = false;
  $('room').hidden = $('tools').hidden = true;
  for (const id of ['cards', 'answers', 'players', 'center', 'seats', 'status', 'hint']) $(id).replaceChildren();
  history.replaceState(null, '', location.pathname);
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
    notice();
  }
  let delay = 2200;
  try {
    const { serverTime, ...data } = await send({ code: room?.code, selection: room?.selection, turn: room?.match?.turn, ...action });
    if (seq !== sequence) return;
    if (serverTime) clockOffset = serverTime - Date.now();
    if (data.left) return lobby();
    if (!room) {
      history.replaceState(null, '', '#table=' + data.code);
      try { sessionStorage.setItem(activeKey, data.code); } catch {}
      $('entry').hidden = $('home').hidden = true;
      $('room').hidden = $('tools').hidden = false;
    }
    const newTurn = room?.match?.turn !== data.match?.turn;
    if (newTurn) $('play-card').close();
    const showTable = newTurn || data.match?.phase !== room?.match?.phase || action.type === 'play';
    if (newTurn || data.match?.played) selected = [];
    const changed = JSON.stringify(data) !== JSON.stringify(room);
    room = data;
    if (changed) {
      // Keep a bid in progress when another bidder submits.
      const price = !newTurn && $('answers').querySelector('input');
      const focused = price && document.activeElement === price;
      render();
      const replacement = price && $('answers').querySelector('input');
      if (replacement) {
        replacement.value = price.value;
        if (focused) replacement.focus({ preventScroll: true });
      }
    }
    if (showTable && $('center').getBoundingClientRect().top < 0) {
      $('center').scrollIntoView({ block: 'start' });
    }
    if ($('notice').textContent.startsWith('Reconnecting')) notice();
  } catch (error) {
    if (seq !== sequence) return;
    if ([401, 403, 404].includes(error.status) && room) lobby();
    delay = 5000;
    notice(poll && room ? 'Reconnecting… ' + error.message : error.message);
  } finally {
    if (seq === sequence) {
      busy = false;
      $('enter').disabled = false;
      if (room) timer = setTimeout(sync, document.hidden ? 15000 : delay);
    }
  }
}
function sync() { if (room) request({ type: 'sync' }, true); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

function render() {
  const { match, players, me, host } = room;
  const spec = game(room.game);
  const waiting = !match || match.phase === 'finished';
  const missing = spec.min - players.length;
  $('manage').hidden = me !== host;
  if (me !== host) $('settings').close();
  $('claim').hidden = !room.canClaim || me === host;
  $('title').textContent = spec.title;
  $('room').dataset.game = room.game;
  const unit = ['holdem','blackjack'].includes(room.game) ? 'Hand ' : room.game === 'lier' ? 'Turn ' : 'Round ';
  $('round').textContent = (match ? unit + match.round : 'Room lobby') + ' · ' + spec.format;
  $('room-code').textContent = room.code;
  $('players').replaceChildren(...players.map(p => {
    const item = node('li', p.name + (me === p.id ? ' (you)' : ''));
    if (host === p.id) item.append(node('small', 'Host'));
    if (match?.judge === p.id) item.append(node('small', 'Judge', 'gold'));
    if (match) seatDetails(room, p, item, node);
    return item;
  }));
  $('start').hidden = !waiting || me !== host;
  $('start').disabled = missing > 0;
  $('start').textContent = match ? 'Play again' : 'Start game';
  $('hand').hidden = true;
  $('hand').querySelector('.claim-submit')?.remove();
  $('submit').hidden = true;
  $('cards').replaceChildren();
  $('answers').replaceChildren();
  if (!match) {
    $('center').replaceChildren(node('div', '✦', 'stack'), node('h2', 'Invite your friends'), node('p', spec.rules));
    $('status').textContent = missing > 0 ? 'Waiting for ' + missing + ' more ' + (missing === 1 ? 'player' : 'players')
      : me === host ? 'Ready to deal' : 'Waiting for the host to start';
    return;
  }

  if (room.game !== 'blanks') return renderGame(room, { $, node, request, player, now: () => Date.now() + clockOffset });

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
$('start').onclick = () => request({ type: 'start' });
$('claim').onclick = () => request({ type: 'claim' });
$('leave').onclick = () => {
  if (confirm('Leave this table? An active round may be redealt.')) request({ type: 'leave' });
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
  $('change').onchange();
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
$('close').onclick = () => $('settings').close();
$('change').onchange = () => {
  const spec = game($('change').value);
  $('change-info').textContent = spec.min + '–' + capacity + ' players · ' + spec.rules;
  $('switch').textContent = room.game === $('change').value ? 'Return to lobby' : 'Change game';
  $('switch').disabled = room.game === $('change').value && !room.match;
};
$('switch').onclick = () => {
  if (!room.match || confirm('End this game and clear scores for everyone?')) {
    $('settings').close();
    request({ type: 'switch', game: $('change').value });
  }
};

if (invite) {
  mode(true);
  $('code').value = invite;
  try {
    if (sessionStorage.getItem(activeKey) === invite) request({ type: 'sync', code: invite });
  } catch {}
}
