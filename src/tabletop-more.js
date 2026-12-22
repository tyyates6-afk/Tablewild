function winners(ids, player) {
  return ids.map(id => player(id).name).join(' & ') + (ids.length > 1 ? ' tie for first!' : ' wins!');
}

function cardCount(n) {
  return n + (n === 1 ? ' card' : ' cards');
}

export function countdown(end, ui) {
  const badge = ui.node('strong', '', 'deadline');
  ui.$('status').append(' ', badge);
  function tick() {
    if (!badge.isConnected) return;
    const seconds = Math.max(0, Math.ceil((end - ui.now()) / 1000));
    badge.textContent = seconds ? seconds + 's' : 'Resolving…';
    if (seconds) setTimeout(tick, 500);
  }
  tick();
}

export function blackjack({ match: m, me }, { $, node, player, button, request, pokerCards }) {
  const active = m.phase === 'play';
  const center = $('center');
  center.append(node('h2', 'Dealer · ' + m.total + (active ? ' showing' : m.total > 21 ? ' · Bust' : '')),
    pokerCards(node, m.dealer, active ? 2 : m.dealer.length));
  const hands = node('div', '', 'twenty-one');
  for (const [i,h] of m.hand.entries()) {
    const selected = m.options && i === m.index;
    const section = node('section', '', selected ? 'current' : '');
    const title = m.hand.length > 1 ? 'Hand ' + (i+1) : 'Your hand';
    section.append(node('strong', title + ' · ' + h.total), pokerCards(node, h.cards, h.cards.length),
      node('small', h.result ? h.result + ' · ' + (h.net > 0 ? '+' : '') + h.net : 'Stake ' + h.bet));
    hands.append(section);
  }
  if (m.hand.length) center.append(hands);
  if (m.phase === 'finished') $('status').textContent = winners(m.winners, player);
  else if (!active) $('status').textContent = 'Hand settled · Dealing again shortly';
  else if (m.actor !== me) $('status').textContent = player(m.actor).name + ' is playing';
  else {
    $('status').textContent = 'Your turn · Dealer stands on 17';
    for (const [type, name] of [['hit','Hit'],['stand','Stand'],['double','Double down'],['split','Split']]) {
      if (m.options[type] === false) continue;
      $('answers').append(button(node, name, () => request({ type }), type === 'hit'));
    }
  }
}

export function lier({ match: m, me }, ui) {
  const { $, node, player, button, request, pokerCards } = ui;
  const center = $('center');
  const label = { A:'aces', J:'jacks', Q:'queens', K:'kings' }[m.rank] || m.rank + 's';
  if (m.verdict) {
    const v = m.verdict;
    center.append(node('p', player(v.challenger).name + ' called LIER on ' + player(v.id).name + ' · Claimed ' + v.rank),
      pokerCards(node, v.cards, v.cards.length),
      node('p', (v.bluff ? 'Bluff caught! ' : 'True claim! ') + player(v.loser).name + ' takes ' + cardCount(v.count) + '.'));
  }
  if (m.winner) {
    $('status').textContent = player(m.winner).name + ' wins!';
    return;
  }
  if (m.claim) {
    const { id, count } = m.claim;
    center.append(node('h2', player(id).name + ' claims ' + count + ' × ' + m.rank),
      node('div', count + ' × ' + m.rank, 'claim-back'), node('p', cardCount(m.pile) + ' in the pile'));
    $('status').textContent = m.canChallenge ? 'Believe the claim?' : 'Waiting for challenges';
    countdown(m.advanceAt, ui);
    if (m.canChallenge) {
      $('answers').append(button(node, 'Call LIER', () => request({ type: 'challenge' }), true),
        button(node, 'Pass', () => request({ type: 'pass' })));
    }
  } else {
    center.append(node('h2', 'Claim ' + label), node('p', cardCount(m.pile) + ' in the pile'));
    $('status').textContent = me === m.actor ? 'Your turn · Play 1–4 cards face down' : player(m.actor).name + ' is choosing cards';
  }
  if (!m.hand.length) return;
  $('hand').hidden = false;
  $('hint').textContent = me === m.actor ? 'You can bluff with any rank.' : 'Only you can see these cards';
  const selected = new Set();
  const submit = button(node, 'Claim ' + m.rank, () => request({ type: 'claim-rank', cards: [...selected] }), true);
  submit.disabled = true;
  submit.classList.add('claim-submit');
  if (me === m.actor) $('hand').querySelector('.hand-bar').append(submit);
  for (const card of m.hand) {
    const el = node('button', '', 'bluff-card');
    el.disabled = m.actor !== me;
    el.setAttribute('aria-pressed', 'false');
    el.setAttribute('aria-label', card.rank + ' ' + card.suit);
    el.append(pokerCards(node, [card], 1));
    el.onclick = () => {
      if (selected.has(card.card)) selected.delete(card.card);
      else if (selected.size < 4) selected.add(card.card);
      el.setAttribute('aria-pressed', selected.has(card.card));
      submit.disabled = !selected.size;
      submit.textContent = 'Claim ' + (selected.size || 0) + ' × ' + m.rank;
    };
    $('cards').append(el);
  }
}

const track = [[1,1],[1,2],[1,3],[1,4],[2,4],[3,4],[4,4],[4,3],[4,2],[4,1],[3,1],[2,1]];

function board(m, ui) {
  const { node, player } = ui;
  const grid = node('div', '', 'market-board');
  const hub = node('div', '', 'market-hub');
  hub.append(node('strong', m.phase === 'finished' ? 'Closing bell' : 'Round ' + m.round + ' / 8'),
    node('span', m.phase === 'finished' ? 'Final values' : player(m.actor).name),
    node('small', m.stage === 'route' ? '↻  +' + m.routes.join(' or +') : m.stage.toUpperCase()));
  grid.append(hub);
  m.lots.forEach((lot, i) => {
    const tile = node('div', '', 'lot ' + lot.district);
    tile.style.gridArea = track[i].join(' / ');
    if (m.actor && i === m.positions[m.actor]) tile.classList.add('occupied');
    if (m.stage === 'route' && m.routes.some(n => (m.positions[m.actor] + n) % 12 === i)) tile.classList.add('destination');
    const visitors = m.order.filter(id => m.positions[id] === i).map(id => m.order.indexOf(id) + 1);
    tile.append(node('small', lot.district), node('strong', lot.name),
      node('span', lot.owner ? '#' + (m.order.indexOf(lot.owner)+1) + ' · ' + lot.rent : 'Buy ' + lot.price),
      node('b', visitors.length ? '● ' + visitors.join(' ') : ''));
    tile.title = lot.owner ? player(lot.owner).name + ' · Value ' + lot.value + ' · Rent ' + lot.rent : 'Available';
    grid.append(tile);
  });
  return grid;
}

export function market({ match: m, me }, ui) {
  const { $, node, player, request, button } = ui;
  const status = $('status');
  const active = m.actor === me;
  const cash = player(me).score;
  const controls = $('answers');
  const lot = m.lots[m.positions[m.actor]];
  $('center').append(board(m, ui));
  const option = (name, type, data = {}, primary = false) =>
    controls.append(button(node, name, () => request({ type, ...data }), primary));
  function price(type, label, initial) {
    if (!cash) return;
    const input = node('input', '');
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = 1;
    input.max = cash;
    input.required = true;
    input.value = Math.min(initial, cash);
    input.setAttribute('aria-label', label + ' amount');
    controls.append(input, button(node, label, () => {
      if (input.reportValidity()) request({ type, amount: input.valueAsNumber });
    }, true));
  }
  if (m.phase === 'finished') {
    status.textContent = winners(m.winners, player);
    return;
  }
  status.textContent = player(m.actor).name + ' · ' + lot.name;
  if (m.stage === 'auction') {
    status.textContent = lot.name + ' · Sealed bids ' + m.submitted + '/' + m.order.length;
    countdown(m.advanceAt, ui);
    if (m.bid != null) controls.append(node('strong', m.bid ? 'Your bid · ' + m.bid : 'Passed'));
    else if (m.order.includes(me)) {
      price('bid', 'Bid', lot.price);
      option('Pass', 'bid', { amount: 0 });
    }
  } else if (m.stage === 'offer') {
    status.textContent = player(m.actor).name + ' offers ' + m.offer + ' for ' + lot.name;
    countdown(m.advanceAt, ui);
    if (lot.owner === me) {
      option('Accept', 'accept', {}, true);
      option('Decline', 'decline');
    }
  } else if (active) {
    if (m.stage === 'route') {
      status.textContent = 'Choose a route · Outlined lots are reachable';
      for (const steps of m.routes) {
        const target = m.lots[(m.positions[me] + steps) % 12];
        const cost = !target.owner ? 'Buy ' + target.price : target.owner === me ? 'Yours' : 'Rent ' + target.rent;
        option('+' + steps + ' ' + target.name + ' · ' + cost, 'travel', { steps });
      }
    } else if (m.stage === 'sale') {
      if (cash >= lot.price) option('Buy for ' + lot.price, 'buy', {}, true);
      option('Open auction', 'auction');
    } else {
      if (m.stage === 'develop' && cash >= 35 && lot.level < 2) option('Upgrade for 35', 'upgrade', {}, true);
      if (m.stage === 'visit') price('offer', 'Offer takeover', lot.value);
      option('End turn', 'end');
    }
  }
}
