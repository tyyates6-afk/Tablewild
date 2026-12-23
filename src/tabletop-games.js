import { games } from '../supabase/functions/tablewild-tabletop/catalog.js';
import { chess, fleet, conquest } from './tabletop-boards.js';
import { mafia, spoons, eights } from './tabletop-party.js';
import { sketch } from './tabletop-ink.js';
import { blackjack, lier, market } from './tabletop-more.js';
import { war } from './tabletop-war.js';
import { chickenFoot } from './tabletop-chicken-foot.js';
import { purrgatory } from './tabletop-purrgatory.js';
import { handAndFoot } from './tabletop-hand-and-foot.js';
import { carpetball } from './tabletop-carpetball.js';
import { hexSettlement } from './tabletop-hex-settlement.js';
import { pool } from './tabletop-pool.js';
import { airHockey } from './tabletop-air-hockey.js';

export function seatDetails({ match: m, game }, p, item, node) {
  if (m.actor === p.id) item.classList.add('acting');
  if (p.waiting) {
    item.append(node('small', p.out ? 'Out' : games.find(g => g.id === game).fixed || ['market','lier'].includes(game) ? 'Watching' : 'Next deal'));
    return;
  }
  if (game === 'chess') return item.append(node('b', m.order[0] === p.id ? 'White' : 'Black'));
  if (game === 'war') return item.append(node('b', m.counts[p.id] + ' cards'));
  if (game === 'chicken-foot') return item.append(node('b', m.counts[p.id] + ' tiles'), node('small', p.score + ' pips'));
  if (game === 'purrgatory') return item.append(node('b', m.ghosts.includes(p.id) ? 'Ghost' : 'Alive'),
    node('small', m.counts[p.id] + ' cards'));
  if (game === 'hand-and-foot') {
    const { hand, foot } = m.counts[p.id];
    return item.append(node('b', m.phase === 'setup' ? hand ? 'Dealt' : 'Estimating' : hand + foot + ' cards'));
  }
  if (game === 'carpetball') return item.append(node('b', m.counts[p.id] + ' balls'));
  if (game === 'hex-settlement') return item.append(node('b', p.score + ' renown'));
  if (game === 'air-hockey') return item.append(node('b', p.score + ' goals'));
  if (game === 'pool') {
    const group = m.groups[p.id];
    return item.append(node('b', group ? group + ' · ' + m.counts[group] + ' left' : 'Open table'));
  }
  if (game === 'mafia') {
    const label = m.alive.includes(p.id) ? (m.winningSide ? m.reveals[p.id] : 'Alive') : 'Out · ' + m.reveals[p.id];
    return item.append(node('b',label));
  }
  if (game === 'fleet') return item.append(node('b', m.phase === 'setup' ? (m.ready.includes(p.id) ? 'Ready' : 'Placing') : m.waters[p.id].remaining + ' HP'));
  if (game === 'conquest') {
    const n = m.order.indexOf(p.id)+1;
    item.classList.add('faction-'+n);
    return item.append(node('b', '#' + n + ' · ' + p.score + ' lands'
      + (m.setupReserves?.[p.id] && ['draft', 'setup'].includes(m.stage) ? ' · ' + m.setupReserves[p.id] + ' in reserve'
        : !p.score && ['reinforce', 'attack', 'defend', 'capture', 'fortify'].includes(m.stage) ? ' · Out' : '')));
  }
  if (game === 'spoons') return item.append(node('b', !m.active.includes(p.id) ? 'Out' : m.grabbed.includes(p.id) ? 'Safe' : 'Playing'));
  if (game === 'eights') return item.append(node('b', m.counts[p.id] + ' left'));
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
    item.append(node('b', p.score + ' pt'));
  }
}

function button(node, label, click, primary = false) {
  const el = node('button', label, primary ? 'primary' : '');
  el.onclick = click;
  return el;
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
    const hand = pokerCards(node, m.hand, 2);
    hand.classList.add('pocket');
    center.append(node('p', m.folded.includes(me) ? 'Your cards · Folded' : 'Your cards · Private'), hand);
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

const renderers = { chess, fleet, conquest, mafia, spoons, eights, sketch, holdem, blackjack, lier, market,
  war, 'chicken-foot': chickenFoot, purrgatory, carpetball, pool, 'air-hockey': airHockey, 'hex-settlement': hexSettlement,
  'hand-and-foot': handAndFoot };
export function renderGame(room, ui) {
  const { $, node, player } = ui;
  const { last } = room.match;
  const persistent = room.game === 'sketch' || room.game === 'air-hockey';
  if (!persistent) $('center').replaceChildren();
  renderers[room.game](room, { ...ui, pokerCards, button });
  const { match, me, game } = room;
  if (['chess', 'carpetball'].includes(game) && match.phase === 'play' && match.order.includes(me) && match.stage !== 'settling') {
    const offer = match.drawOffer;
    const submit = type => ui.request({ type, offer: offer?.id });
    if (!offer) $('answers').append(button(node, game === 'carpetball' ? 'Offer handshake draw' : 'Offer draw', () => submit('draw-offer')));
    else if (offer.by === me) $('answers').append(node('span', 'Draw offered. Waiting for your opponent.'));
    else $('answers').append(node('span', player(offer.by).name + ' offered a draw.'),
      button(node, 'Accept draw', () => submit('draw-accept')),
      button(node, 'Decline draw', () => submit('draw-decline')));
  }
  if (last && room.game !== 'conquest') $('center').append(node('p', player(last.id).name + ' ' + last.text, 'last'));
  if (player(room.me).waiting && !persistent) {
    const out = player(room.me).out;
    $('center').append(node('p', out ? 'Out of chips · Watching'
      : games.find(g => g.id === room.game).fixed || ['market','lier'].includes(room.game) ? 'Watching until the next game' : 'Watching until the next deal'));
  }
}
