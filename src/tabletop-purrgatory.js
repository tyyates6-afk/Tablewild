import { purrgatoryCards } from '../supabase/functions/tablewild-tabletop/purrgatory-cards.js';

export const purrgatoryBook = {
  title: 'Purrgatory',
  setup: 'Seat two to five players. Each cat gets a private Lantern Ward and four other cards. The draw pile starts with one fewer Blacklace Rift than there are cats. Extra seats watch.',
  turn: 'Play any number of legal cards, then draw once to end your turn. Veil Step ends your turn without a draw. Whisker Mirror reveals the next three cards to you alone. Cemetery Gale shuffles the draw pile. Silk Snare steals one random card from a living rival.',
  controls: 'When you draw a Rift, choose Lantern Ward to save yourself or pass. Ghosts keep their hands and may ring a Grave Toll for the threatened cat or pass. You have 15 seconds. Your Ward wins first, then the closest ghost clockwise from you. Only the chosen card is discarded. The rescuer gets 25 seconds to secretly choose any deck slot, from next draw to bottom. A timeout buries the Rift in a random slot. The turn then passes clockwise to the next living cat.',
  example: 'If nobody rescues you, you become a ghost and that Rift stays bound to you. On a later turn, a living cat can play Moonwake, choose your ghost, and bring you back with your hand. They secretly bury your bound Rift and continue their turn.',
  win: 'Be the last living cat. When a Rift leaves only one living cat, the game ends immediately.',
  diagram: [['✷', 'Draw a Rift', '#82384b'], ['♢', 'Ghost rings', '#664a87'], ['☾', 'Bury in secret', '#31584c']],
};

function art(node, danger) {
  const moon = node('span', '', 'pur-moon');
  const window = node('div', '', 'pur-window');
  const cat = node('span', '', 'pur-cat');
  const title = node('div', '', danger ? 'pur-illustration pur-danger' : 'pur-illustration');
  title.setAttribute('aria-hidden', 'true');
  cat.append(node('span', '', 'pur-cat-ear pur-cat-ear-left'), node('span', '', 'pur-cat-ear pur-cat-ear-right'),
    node('span', '', 'pur-cat-eye pur-cat-eye-left'), node('span', '', 'pur-cat-eye pur-cat-eye-right'));
  window.append(moon, node('span', '·　✦　·', 'pur-stars'), node('span', '', 'pur-cloud'), cat);
  title.append(window);
  return title;
}

function eventLabel(m, name) {
  const event = m.event;
  if (!event) return '';
  const cat = name(event.id);
  switch (event.kind) {
    case 'rift': return cat + ' drew a Blacklace Rift.';
    case 'rescued': return event.card === 'ward' ? cat + ' lit a Lantern Ward.'
      : cat + ' rang a Grave Toll for ' + name(event.target) + '.';
    case 'ghosted': return cat + ' became a ghost.';
    case 'buried': return event.id ? cat + ' sealed the Rift back into the deck.' : 'The Rift returned to the deck.';
    case 'revived': return cat + ' brought ' + name(event.target) + ' back with Moonwake.';
    case 'drew': return cat + ' drew a card.';
    case 'played': return event.card === 'snare' ? cat + ' snared a card from ' + name(event.target) + '.'
      : cat + ' played ' + purrgatoryCards[event.card].name + '.';
    default: return '';
  }
}

function action(ui, label, command, emphasized = false) {
  const button = ui.node('button', label, emphasized ? 'pur-action pur-emphasis' : 'pur-action');
  button.type = 'button';
  button.onclick = () => ui.request(command);
  return button;
}

function seatList(m, me, name, node) {
  const seats = node('ul', '', 'pur-seats');
  seats.setAttribute('aria-label', 'Cats at the table');
  for (const id of m.order) {
    const ghost = m.ghosts.includes(id);
    const seat = node('li', '', ghost ? 'pur-seat pur-ghost' : 'pur-seat');
    const icon = node('span', ghost ? '☾' : '✦', 'pur-seat-mark');
    icon.setAttribute('aria-hidden', 'true');
    seat.classList.toggle('pur-acting', m.actor === id);
    seat.append(icon, node('b', name(id) + (id === me ? ' (you)' : '')),
      node('small', (ghost ? 'Ghost' : 'Living') + ' · ' + m.counts[id] + (m.counts[id] === 1 ? ' card' : ' cards')));
    seats.append(seat);
  }
  return seats;
}

function handCard({ card, kind, playable, targets, rescue }, ui, name) {
  const { node } = ui;
  const info = purrgatoryCards[kind];
  const item = node('li', '', 'pur-card');
  item.dataset.kind = kind;
  const mark = node('span', info.mark, 'pur-card-mark');
  mark.setAttribute('aria-hidden', 'true');
  item.append(mark, node('h4', info.name), node('p', info.text));
  item.classList.toggle('pur-card-rescue', rescue);
  if (playable && targets.length) {
    const select = node('select');
    select.setAttribute('aria-label', kind === 'wake' ? 'Ghost to revive' : 'Rival to snare');
    for (const target of targets) {
      const option = node('option', name(target));
      option.value = target;
      select.append(option);
    }
    const play = action(ui, kind === 'wake' ? 'Revive' : 'Snare', null);
    play.onclick = () => ui.request({ type: 'play-card', card, target: select.value });
    item.append(select, play);
  } else if (playable) {
    item.append(action(ui, 'Play ' + info.name, { type: 'play-card', card }));
  }
  return item;
}

function burialPicker(m, ui) {
  const { node } = ui;
  const panel = node('div', '', 'pur-prompt');
  const select = node('select');
  select.setAttribute('aria-label', 'Private Rift position');
  for (let depth = 0; depth < m.burial.slots; depth++) {
    const label = depth === 0 ? 'Top · drawn next' : depth === m.burial.slots - 1 ? 'Bottom · drawn last'
      : 'After ' + depth + (depth === 1 ? ' card' : ' cards');
    const option = node('option', label);
    option.value = depth;
    select.append(option);
  }
  select.selectedIndex = Math.floor(m.burial.slots / 2);
  const confirm = action(ui, 'Seal Rift', null, true);
  confirm.onclick = () => ui.request({ type: 'bury-rift', depth: Number(select.value) });
  panel.append(node('p', 'Choose where the Rift returns. The slot is private.'), select, confirm);
  return panel;
}

function countdown(m, node, now) {
  const length = m.phase === 'rift' ? 15000 : 25000;
  const remaining = Math.max(0, Math.min(length, m.advanceAt - now));
  const line = node('div', '', 'pur-countdown');
  line.setAttribute('aria-hidden', 'true');
  line.style.setProperty('--pur-time', remaining + 'ms');
  line.style.setProperty('--pur-remaining', String(remaining / length));
  return line;
}

export function purrgatory({ match: m, me }, ui) {
  const { $, node, player, now } = ui;
  const name = id => player(id)?.name ?? 'A cat';
  const board = node('section', '', 'pur-table');
  const scene = node('div', '', 'pur-scene');
  const riftOpen = m.phase === 'rift' || m.phase === 'bury';
  const rescue = m.hand.find(card => card.rescue);
  scene.append(art(node, riftOpen));
  const stage = node('div', '', 'pur-stage');
  let status;
  let heading;
  if (m.phase === 'finished') {
    heading = m.winners.length ? 'Last life standing' : 'The graveyard is quiet';
    status = m.winners.length ? name(m.winners[0]) + ' wins Purrgatory!' : 'No cats remain.';
  } else if (m.phase === 'rift') {
    heading = 'Blacklace Rift';
    if (m.reaction?.canRespond && rescue) status = m.threatened === me ? 'Save yourself with Lantern Ward, or pass.'
      : 'You may rescue ' + name(m.threatened) + ' with Grave Toll, or pass.';
    else if (m.reaction?.canRespond) status = m.threatened === me ? 'You have no Lantern Ward. A ghost can still save you.'
      : 'You have no Grave Toll for this rescue.';
    else status = m.reaction?.responded ? 'Response sealed. Waiting for the Rift to resolve.'
      : 'Waiting for rescues for ' + name(m.threatened) + '.';
  } else if (m.phase === 'bury') {
    heading = 'Seal the breach';
    status = m.burial ? 'Privately return the Rift to the draw pile.'
      : name(m.actor) + ' is choosing a secret slot.';
  } else {
    heading = m.actor === me ? 'Your turn' : name(m.actor) + '’s turn';
    status = m.actor === me ? 'Play cards, then draw to end your turn.'
      : m.ghosts.includes(me) ? 'You are a ghost. Keep your hand ready for the next Rift.'
      : 'Waiting for ' + name(m.actor) + '.';
  }
  const prompt = node('p', status, 'pur-status');
  prompt.setAttribute('role', 'status');
  stage.append(node('h2', heading), prompt);
  const event = eventLabel(m, name);
  if (event) stage.append(node('p', event, 'pur-event'));
  if (riftOpen) stage.append(countdown(m, node, now()));
  if (m.phase === 'play' && m.actor === me) stage.append(action(ui, 'Draw a card', { type: 'draw' }, true));
  if (m.reaction?.canRespond) {
    const buttons = node('div', '', 'pur-responses');
    if (rescue) buttons.append(action(ui, rescue.kind === 'ward' ? 'Light Lantern Ward' : 'Ring Grave Toll',
      { type: 'rescue-rift', card: rescue.card }, true));
    buttons.append(action(ui, 'Pass', { type: 'pass-rift' }));
    stage.append(buttons);
  }
  if (m.burial) stage.append(burialPicker(m, ui));
  scene.append(stage);
  const piles = node('div', '', 'pur-piles');
  const deck = node('div', '', 'pur-pile');
  const discards = node('div', '', 'pur-pile');
  deck.append(node('span', '✦', 'pur-pile-mark'), node('b', 'Draw pile'), node('small', m.drawCount + ' cards'));
  discards.append(node('span', m.discard ? purrgatoryCards[m.discard].mark : '–', 'pur-pile-mark'),
    node('b', 'Discard · ' + m.discardCount), node('small', m.discard ? purrgatoryCards[m.discard].name : 'Empty'));
  piles.append(deck, discards);
  board.append(scene, piles, seatList(m, me, name, node));
  if (m.omen.length) {
    const omen = node('section', '', 'pur-omen');
    const list = node('ol');
    for (const kind of m.omen) list.append(node('li', purrgatoryCards[kind].name));
    omen.append(node('h3', 'Whisker Mirror · Private'), list);
    board.append(omen);
  }
  if (m.order.includes(me)) {
    const hand = node('section', '', 'pur-hand');
    hand.append(node('h3', 'Your hand · Private'));
    const cards = node('ul', '', 'pur-hand-cards');
    for (const card of m.hand) cards.append(handCard(card, ui, name));
    hand.append(m.hand.length ? cards : node('p', 'Your hand is empty.'));
    board.append(hand);
  }
  $('center').append(board);
  $('status').textContent = '';
}
