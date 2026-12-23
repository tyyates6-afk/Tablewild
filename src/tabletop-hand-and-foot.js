export { handAndFootBook } from './tabletop-rules.js';

const drafts = new WeakMap();

function estimateStack(center, m, { node, button, request }) {
  let draft = drafts.get(center);
  if (draft?.turn !== m.turn) {
    draft = { turn: m.turn, cut: 300 };
    drafts.set(center, draft);
  }
  const area = node('section', '', 'hf-estimate');
  area.append(node('h2', 'Estimate 22 cards from the top'));
  const visual = node('div', '', 'hf-stack-row');
  const stack = node('div', '', 'hf-stack');
  stack.style.height = m.estimate.height + 'px';
  const line = button(node, 'Cut line', null);
  line.type = 'button';
  line.className = 'hf-cut-line';
  const setCut = value => {
    draft.cut = Math.round(Math.max(0, Math.min(1000, value)));
    line.style.top = draft.cut / 10 + '%';
  };
  setCut(draft.cut);
  function point(event) {
    const bounds = stack.getBoundingClientRect();
    setCut(1000 * (event.clientY - bounds.top) / bounds.height);
  }
  stack.onpointerdown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    stack.setPointerCapture(event.pointerId);
    line.focus({ preventScroll: true });
    point(event);
  };
  stack.onpointermove = event => {
    if (stack.hasPointerCapture(event.pointerId)) point(event);
  };
  line.onkeydown = event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    setCut(draft.cut + (event.key === 'ArrowDown' ? 10 : -10));
  };
  stack.append(line);
  const reference = node('div', '', 'hf-reference');
  reference.append(node('div', '', 'hf-sample'), node('small', '11-card reference'));
  visual.append(stack, reference);
  const submit = button(node, 'Confirm cut', async () => {
    submit.disabled = true;
    await request({ type: 'hand-foot-cut', turn: m.turn, cut: draft.cut });
    submit.disabled = false;
  }, true);
  area.append(visual, submit);
  return area;
}

const cardText = card => card.rank + (card.suit ?? '');
const playDrafts = new WeakMap();

function handControls(center, m, me, team, active, ui) {
  const { node, button, request } = ui;
  const panel = node('section', '', 'hf-board');
  const cards = node('div', '', 'hf-hand-cards');
  const controls = node('div', '', 'hf-controls');
  let draft = playDrafts.get(center);
  if (draft?.turn !== m.turn) {
    draft = { turn: m.turn, selected: new Set(), groups: [], meld: '' };
    playDrafts.set(center, draft);
  }
  const choosing = active && (m.step === 'meld' || m.canPickup);
  for (const card of m.hand) {
    const control = button(node, cardText(card), () => {
      if (draft.selected.has(card.id)) draft.selected.delete(card.id);
      else draft.selected.add(card.id);
      refresh();
    });
    control.dataset.card = card.id;
    cards.append(control);
  }
  const target = node('select', '');
  target.setAttribute('aria-label', 'Meld destination');
  target.add(new Option('New meld', ''));
  m.melds[team]?.forEach((meld, index) => {
    if (meld.cards.length < 7) target.add(new Option('Add to ' + meld.rank + ' meld ' + (index + 1), index));
  });
  target.value = draft.meld;
  target.onchange = () => { draft.meld = target.value; };
  const group = () => ({
    cards: [...draft.selected],
    ...(target.value === '' ? {} : { meld: Number(target.value) }),
  });
  const send = action => request({ ...action, turn: m.turn });
  const queued = node('small', '');
  const queue = button(node, 'Queue meld', () => {
    draft.groups.push(group());
    draft.selected.clear();
    refresh();
  });
  const clear = button(node, 'Clear queued melds', () => {
    draft.groups = [];
    draft.selected.clear();
    refresh();
  });
  const meld = button(node, 'Play melds', () => send({
    type: 'hand-foot-meld', groups: draft.selected.size ? [...draft.groups, group()] : draft.groups,
  }), true);
  const discard = button(node, 'Discard selected', () =>
    send({ type: 'hand-foot-discard', card: [...draft.selected][0] }));
  const pickup = button(node, 'Pick up five and meld top', () => {
    const next = group();
    next.cards.unshift(m.discard.id);
    send({ type: 'hand-foot-pickup', group: next });
  }, true);
  function refresh() {
    const reserved = new Set(draft.groups.flatMap(item => item.cards));
    for (const control of cards.children) {
      const id = Number(control.dataset.card);
      control.disabled = !choosing || reserved.has(id);
      control.setAttribute('aria-pressed', draft.selected.has(id) || reserved.has(id));
    }
    queued.textContent = draft.groups.length ? draft.groups.length + ' meld(s) queued' : '';
    queue.disabled = !draft.selected.size;
    meld.disabled = !draft.selected.size && !draft.groups.length;
    clear.disabled = !draft.groups.length;
    discard.disabled = draft.selected.size !== 1 || Boolean(draft.groups.length);
  }
  if (choosing) {
    controls.append(target);
    if (m.step === 'meld') controls.append(queue, clear, meld, discard, queued);
    else controls.append(pickup);
  }
  panel.append(node('h2', m.onFoot ? 'Your foot' : 'Your hand'), cards);
  if (!m.onFoot) panel.append(node('p', 'Foot · ' + m.counts[me].foot + ' face-down cards'));
  panel.append(controls);
  refresh();
  return panel;
}

export function handAndFoot({ match: m, me, host }, ui) {
  const { $, node, player, button, request, pokerCards } = ui;
  const center = $('center');
  const myTeam = m.teams.findIndex(team => team.includes(me));
  const teams = node('div', '', 'hf-teams');
  m.teams.forEach((team, index) => {
    const teamBox = node('section', '', 'hf-team');
    const names = team.map(id => player(id)?.name ?? 'Player').join(', ');
    teamBox.append(node('strong', 'Team ' + (index + 1) + ' · ' + m.teamScores[index] + ' points'), node('p', names),
      node('p', ('Opening ' + m.openingMinimums[index] + (m.opened[index] ? ' met' : ' required'))
        + ' · ' + m.books[index].clean + ' clean · ' + m.books[index].dirty + ' dirty'),
      node('small', 'Round cut bonus · ' + m.bonuses[index]));
    const melds = node('div', '', 'hf-melds');
    m.melds[index].forEach((meld, i) => {
      melds.append(node('span', (i + 1) + '. ' + meld.cards.map(cardText).join(' '), 'hf-meld'));
    });
    teamBox.append(melds);
    teams.append(teamBox);
  });
  center.append(teams);
  center.append(node('small', m.deckCount + ' decks · ' + (m.negativeScores ? 'Negative scores enabled' : 'Scores floor at zero')));
  if (m.estimate) center.append(estimateStack(center, m, ui));
  if (m.cut) center.append(node('p', 'Your cut was ' + m.cut.count + ' cards. Team bonus: ' + m.cut.bonus + ' points.'));
  if (m.phase === 'setup' && m.hand.length) {
    const cards = pokerCards(node, m.hand, m.hand.length);
    cards.classList.add('hf-private-cards');
    center.append(node('h2', 'Your hand'), cards, node('p', 'Your foot · 11 face-down cards'));
  }
  const status = $('status');
  if (m.phase === 'setup') {
    const dealt = m.order.filter(id => m.counts[id].hand > 0).length;
    status.textContent = dealt + ' of ' + m.order.length + ' players dealt';
    return;
  }
  if (m.result) {
    const { scores, out, winner, tie } = m.result;
    scores.forEach((score, index) => center.append(node('p', 'Team ' + (index + 1) + ' · Melds ' + score.meldPoints
      + ' · Books ' + score.bookPoints + ' · Cut bonus ' + score.bonus + ' · Unplayed −' + score.penalty
      + ' · Total ' + score.total)));
    status.textContent = tie ? 'Match tied' : winner !== null ? 'Team ' + (winner + 1) + ' wins'
      : out ? (player(out)?.name ?? 'Player') + ' went out' : 'Round blocked';
    if (m.phase === 'result' && me === host) $('answers').append(button(node, 'Deal next round',
      () => request({ type: 'hand-foot-next', turn: m.turn }), true));
    return;
  }
  const active = m.actor === me;
  const stocks = node('div', '', 'hf-stocks');
  m.stocks.forEach((count, index) => {
    const draw = button(node, 'Stock ' + (index + 1) + ' · ' + count,
      () => request({ type: 'hand-foot-stock', stock: index, turn: m.turn }));
    draw.disabled = !active || m.step !== 'draw' || count < 2;
    stocks.append(draw);
  });
  stocks.append(node('p', 'Middle · ' + m.discardCount + (m.discard ? ' · ' + cardText(m.discard) : '')));
  center.append(stocks);
  if (active && m.step === 'draw') {
    center.append(node('small', m.canPickup ? 'Middle pickup available'
      : m.discard?.rank === '3' ? 'A three blocks middle pickup'
        : !m.opened[myTeam] ? 'Open your team’s melds to pick up from the middle'
          : 'Middle pickup requires five cards and an immediate meld of the top card'));
  }
  if (m.hand.length) center.append(handControls(center, m, me, myTeam, active, ui));
  else if (myTeam >= 0 && m.counts[me].foot) center.append(node('p', 'Your foot will open on your next turn.'));
  status.textContent = (active ? 'Your turn' : (player(m.actor)?.name ?? 'Player') + ' to play')
    + (m.step === 'draw' ? ' · Draw' : ' · Meld or discard');
}
