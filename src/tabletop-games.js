import { colors } from '../supabase/functions/tablewild-tabletop/catalog.js';
import { blackjack, lier, market } from './tabletop-more.js';

export function seatDetails({ match: m, game }, p, item, node) {
  if (m.actor === p.id) item.classList.add('acting');
  if (p.waiting) {
    item.append(node('small', p.out ? 'Out' : ['market','lier'].includes(game) ? 'Next game' : 'Next deal'));
    return;
  }
  if (game === 'lier') return item.append(node('b', m.counts[p.id] + (m.counts[p.id] === 1 ? ' card' : ' cards')));
  if (game === 'blackjack') {
    item.append(node('b', p.score + ' chips'));
    const net = m.results[p.id];
    if (net != null) item.append(node('small', net > 0 ? '+' + net : String(net), 'gold'));
    return;
  }
  if (game === 'market') {
    item.prepend(node('b', '#' + (m.order.indexOf(p.id) + 1)));
    item.append(node('small', p.score + ' cash'), node('b', m.wealth[p.id] + ' total'));
    return;
  }
  if (game === 'holdem') {
    if (m.dealer === p.id) item.append(node('small', 'Dealer', 'gold'));
    if (m.small === p.id) item.append(node('small', 'SB'));
    if (m.big === p.id) item.append(node('small', 'BB'));
    if (m.folded.includes(p.id)) item.append(node('small', 'Folded'));
    else if (m.phase === 'play') {
      if (!p.score) item.append(node('small', 'All-in', 'gold'));
      if (m.bets[p.id]) item.append(node('small', 'In ' + m.bets[p.id]));
    }
    item.append(node('b', p.score + ' chips'));
  } else {
    if (game === 'relay') item.append(node('small', m.counts[p.id] + ' cards'));
    item.append(node('b', p.score + ' pt'));
  }
}

function button(node, label, click, primary = false) {
  const el = node('button', label, primary ? 'primary' : '');
  el.onclick = click;
  return el;
}

function relayFace(node, card, tag = 'div') {
  const el = node(tag, '', 'prism ' + (card.color || 'wild'));
  el.append(node('small', card.color || 'Any color'), node('strong', card.rank));
  return el;
}

function relay({ match: m, me }, { $, node, request, player }) {
  const piles = node('div', '', 'piles');
  for (const [i, pile] of m.piles.entries()) {
    const face = relayFace(node, pile);
    face.append(node('small', 'Pile ' + (i + 1)));
    piles.append(face);
  }
  $('center').append(node('p', m.direction === 1 ? '↻ Clockwise' : '↺ Counterclockwise'), piles);
  if (m.phase !== 'play') {
    $('status').textContent = !m.winner ? 'Blocked round. Dealing again…' :
      player(m.winner).name + (m.phase === 'finished' ? ' wins the game!' : ' wins the round! Dealing again…');
    return;
  }
  $('status').textContent = me === m.actor
    ? m.canDraw ? 'No matches. Draw to end your turn.' : 'Your turn · Pick a matching card'
    : player(m.actor).name + ' is playing';
  if (m.canDraw) $('answers').append(button(node, 'Draw one', () => request({ type: 'draw' }), true));
  if (!m.hand.length) return;
  $('hand').hidden = false;
  $('hint').textContent = 'Flip reverses · Leap skips · Surge adds two';
  for (const card of m.hand) {
    const el = relayFace(node, card, 'button');
    el.disabled = m.actor !== me || !card.targets.length;
    el.onclick = () => {
      const dialog = $('play-card');
      dialog.replaceChildren(node('h2', 'Play ' + (card.color || '') + ' ' + card.rank));
      let color = card.color;
      if (!color) {
        const picker = node('div', '', 'palette');
        dialog.append(node('p', 'Choose the next color'), picker);
        for (const hue of colors) {
          const option = button(node, hue, () => {
            color = hue;
            for (const other of picker.children) other.setAttribute('aria-pressed', other === option);
            for (const target of dialog.querySelectorAll('.target')) target.disabled = false;
          });
          option.className = hue;
          picker.append(option);
        }
      }
      for (const pile of card.targets) {
        const top = m.piles[pile];
        const target = button(node, 'Pile ' + (pile + 1) + ' · ' + top.color + ' ' + top.rank, () => {
          dialog.close();
          request({ type: 'play', card: card.card, pile, color });
        }, true);
        target.classList.add('target');
        target.disabled = !color;
        dialog.append(target);
      }
      dialog.append(button(node, 'Cancel', () => dialog.close()));
      dialog.showModal();
    };
    $('cards').append(el);
  }
}

function pokerCards(node, cards, count) {
  const row = node('div', '', 'poker-row');
  for (let i = 0; i < count; i++) {
    const face = cards[i];
    const card = node('div', '', 'poker-card');
    if (face) {
      if ('♦♥'.includes(face.suit)) card.classList.add('red');
      card.append(node('b', face.rank), node('span', face.suit));
    } else card.classList.add('empty');
    row.append(card);
  }
  return row;
}

function holdem({ match: m, me }, { $, node, request, player }) {
  const center = $('center');
  center.append(node('h2', (m.street || 'Table') + ' · Pot ' + m.pot), pokerCards(node, m.board, 5));
  const showdown = Object.entries(m.reveals);
  if (showdown.length) {
    const results = node('div', '', 'showdown');
    for (const [id, reveal] of showdown) {
      const row = node('div', player(id).name);
      row.append(pokerCards(node, reveal.cards, 2), node('b', reveal.name));
      results.append(row);
    }
    center.append(results);
  }
  if (m.hand.length && (!showdown.length || m.folded.includes(me))) {
    center.append(node('p', m.folded.includes(me) ? 'Your cards · Folded' : 'Your cards · Private'), pokerCards(node, m.hand, 2));
  }
  if (m.phase !== 'play') {
    const paid = Object.entries(m.payouts).map(([id, chips]) => player(id).name + ' takes ' + chips);
    paid.push(m.champion ? player(m.champion).name + ' wins the game!' : 'Next hand shortly…');
    $('status').textContent = paid.join(' · ');
    return;
  }
  $('status').textContent = (m.actor === me ? 'Your turn' : player(m.actor).name + ' to act') + ' · Current bet ' + m.price;
  const o = m.options;
  if (!o) return;
  const controls = node('div', '', 'bets');
  const call = !o.call ? 'Check' : o.call === player(me).score ? 'Call all-in ' + o.call : 'Call ' + o.call;
  controls.append(button(node, 'Fold', () => request({ type: 'fold' })),
    button(node, call, () => request({ type: 'call' }), true));
  if (o.raise) {
    const input = node('input', '');
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = input.value = o.min;
    input.max = o.max;
    input.required = true;
    input.setAttribute('aria-label', 'Bet total from ' + o.min + ' to ' + o.max);
    const raise = button(node, m.price ? 'Raise to' : 'Bet', () => {
      if (input.reportValidity()) request({ type: 'raise', to: input.valueAsNumber });
    });
    const allIn = button(node, 'All-in ' + o.max, () => {
      if (confirm('Go all-in for ' + o.max + ' chips total?')) request({ type: 'raise', to: o.max });
    });
    controls.append(raise, input, allIn);
  }
  $('answers').append(controls);
}

const renderers = { relay, holdem, blackjack, lier, market };
export function renderGame(room, ui) {
  const { $, node, player } = ui;
  const { last } = room.match;
  $('center').replaceChildren();
  renderers[room.game](room, { ...ui, pokerCards, button });
  if (last) $('center').append(node('p', player(last.id).name + ' ' + last.text, 'last'));
  if (player(room.me).waiting) {
    const out = player(room.me).out;
    $('center').append(node('p', out ? 'Out of chips · Watching'
      : ['market','lier'].includes(room.game) ? 'Watching until the next game' : 'Watching until the next deal'));
  }
}
