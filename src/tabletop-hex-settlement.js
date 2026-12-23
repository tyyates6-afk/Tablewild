import {
  costs, depotRate, fogLimit, goal, plans, supplies, supplyKeys, tradeLimit,
} from '../supabase/functions/tablewild-tabletop/hex-island.js';
import { wildlingColor } from '../supabase/functions/tablewild-tabletop/wildling-data.js';



const state = {};
const colors = ['#ffc278', '#65e6d4', '#ed90b0', '#c0acff'];
const names = { camp: 'Camp', route: 'Route', lodge: 'Lodge', fog: 'Robber', freeRoute: 'Free road' };
const season = { 'setup-camp': 'Place a camp', 'setup-route': 'Place a route', roll: 'Roll for production', return: 'Discard resources', fog: 'Move the robber', steal:'Choose opponent to rob', 'free-roads':'Build free roads', action: 'Build and barter', finished: 'Voyage complete' };
const xUnit = 43.3;
const yUnit = 25;
const mapPoint = ({ x, y }) => ({ x: x * xUnit, y: y * yUnit });

function mark(el, point) {
  el.style.setProperty('--x', point.x + 'px');
  el.style.setProperty('--y', point.y + 'px');
}

function camera(view, plane, readout, tiles) {
  const spots = Object.values(tiles).map(mapPoint);
  const bounds = {
    left: Math.min(...spots.map(p => p.x)) - 73, right: Math.max(...spots.map(p => p.x)) + 73,
    top: Math.min(...spots.map(p => p.y)) - 75, bottom: Math.max(...spots.map(p => p.y)) + 75,
  };
  const pointers = new Map();
  function paint() {
    plane.style.transform = 'translate(' + state.x + 'px, ' + state.y + 'px) scale(' + state.scale + ')';
    readout.value = Math.round(state.scale * 100) + '%';
  }
  function fit() {
    if (!view.clientWidth) return;
    state.scale = Math.min(1.24, view.clientWidth / (bounds.right - bounds.left),
      view.clientHeight / (bounds.bottom - bounds.top));
    state.x = -(bounds.left + bounds.right) * state.scale / 2;
    state.y = -(bounds.top + bounds.bottom) * state.scale / 2;
    state.fitted = true;
    paint();
  }
  function zoom(factor, x = 0, y = 0) {
    const scale = Math.max(.15, Math.min(2.6, state.scale * factor));
    state.x = x + (state.x - x) * scale / state.scale;
    state.y = y + (state.y - y) * scale / state.scale;
    state.scale = scale;
    state.fitted = false;
    paint();
  }
  function pan(x, y) {
    state.x += x;
    state.y += y;
    state.fitted = false;
    paint();
  }
  function relative(x, y) {
    const box = view.getBoundingClientRect();
    return [x - box.left - box.width / 2, y - box.top - box.height / 2];
  }
  view.addEventListener('wheel', event => {
    event.preventDefault();
    zoom(Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * .004), ...relative(event.clientX, event.clientY));
  }, { passive: false });
  view.onpointerdown = event => {
    if (event.button > 0 || (event.target.closest('button') && !pointers.size)) return;
    view.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    view.classList.add('dragging');
  };
  view.onpointermove = event => {
    const before = pointers.get(event.pointerId);
    if (!before) return;
    const { clientX: x, clientY: y } = event;
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const d = Math.hypot(before.x - other.x, before.y - other.y);
      if (d > 0) zoom(Math.hypot(x - other.x, y - other.y) / d,
        ...relative((before.x + other.x) / 2, (before.y + other.y) / 2));
      pan((x - before.x) / 2, (y - before.y) / 2);
    } else pan(x - before.x, y - before.y);
    pointers.set(event.pointerId, { x, y });
  };
  view.onlostpointercapture = event => {
    pointers.delete(event.pointerId);
    view.classList.toggle('dragging', pointers.size > 0);
  };
  view.onkeydown = event => {
    if (event.target !== view) return;
    const direction = { ArrowUp: [0, 40], ArrowDown: [0, -40], ArrowLeft: [40, 0], ArrowRight: [-40, 0] }[event.key];
    if (direction) {
      event.preventDefault();
      pan(...direction);
    } else if (['+', '=', '-'].includes(event.key)) {
      event.preventDefault();
      zoom(event.key === '-' ? .8 : 1.25);
    } else if (event.key === 'Home') {
      event.preventDefault();
      fit();
    }
  };
  if (state.fitted) fit();
  else paint();
  if (!view.clientWidth) window.requestAnimationFrame(() => { if (view.isConnected && state.fitted) fit(); });
  return { fit, zoom };
}

function createMap(m, ui, run, selectedPlan, seatColors) {
  const { node, button } = ui;
  const { tiles, vertices, edges, ports } = m.island;
  const map = node('div', '', 'hs-map');
  const viewport = node('div', '', 'hs-viewport');
  const plane = node('div', '', 'hs-plane');
  const toolbar = node('div', '', 'hs-toolbar');
  const hint = node('span', '');
  const readout = node('output', '');
  const zoomTools = node('div', '', 'hs-zoom');
  const out = button(node, '−', () => mounted.zoom(.8));
  const plus = button(node, '+', () => mounted.zoom(1.25));
  out.setAttribute('aria-label', 'Zoom out');
  plus.setAttribute('aria-label', 'Zoom in');
  zoomTools.append(out, readout, plus, button(node, 'Fit', () => mounted.fit()));
  toolbar.append(hint, zoomTools);
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', 'Island map. Arrow keys pan, plus and minus zoom, Home fits the board.');
  viewport.tabIndex = 0;
  viewport.append(plane);
  map.append(toolbar, viewport);
  const tileButtons = new Map();
  const edgeButtons = new Map();
  const cornerButtons = new Map();

  for (const tile of Object.values(tiles)) {
    const tileLabel = supplies[tile.supply].terrain + ' · ' + tile.number;
    const land = node('div', '', 'hs-tile hs-' + tile.supply);
    const ground = node('span', '', 'hs-ground');
    const icon = node('span', supplies[tile.supply].icon, 'hs-land-icon');
    const badge = node('strong', tile.number==null?'':String(tile.number), 'hs-roll-token');
    if ([6, 8].includes(tile.number)) badge.classList.add('frequent');
    const probability = node('span', tile.number==null?'':'•'.repeat(6 - Math.abs(7 - tile.number)), 'hs-probability');
    probability.setAttribute('aria-hidden', 'true');
    land.append(ground, icon, badge, probability);
    land.title = tileLabel;
    land.setAttribute('role', 'img');
    land.setAttribute('aria-label', tileLabel + (m.fog === tile.id ? ', blocked by robber' : ''));
    if (m.fog === tile.id) land.classList.add('fogged');
    if (tile.number != null && m.lastRoll === tile.number && m.fog !== tile.id) land.classList.add('yielding');
    const target = button(node, '', () => run({ type: 'fog', tile: tile.id }));
    target.className = 'hs-tile-button';
    target.setAttribute('aria-label', 'Move robber to ' + tileLabel + ' district ' + tile.id.slice(1));
    land.append(target);
    tileButtons.set(tile.id, target);
    mark(land, mapPoint(tile));
    plane.append(land);
  }

  for (const edge of Object.values(edges)) {
    const a = mapPoint(vertices[edge.a]);
    const b = mapPoint(vertices[edge.b]);
    const link = node('div', '', 'hs-edge');
    mark(link, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    link.style.setProperty('--rotate', Math.atan2(b.y - a.y, b.x - a.x) + 'rad');
    const owner = m.routes[edge.id];
    if (owner) {
      link.classList.add('claimed');
      link.style.setProperty('--seat', seatColors[owner]);
      link.style.setProperty('--stripe', (4 + m.order.indexOf(owner) * 2) + 'px');
      link.title = ui.player(owner)?.name + ' route';
    }
    const target = button(node, '', () => run(state.mode === 'freeRoute'
      ? { type: 'free-route', edge: edge.id } : { type: 'route', edge: edge.id }));
    target.className = 'hs-edge-button';
    target.setAttribute('aria-label', 'Build route beside ' + edge.tiles.map(id => supplies[tiles[id].supply].terrain).join(' and ')
      + ' at coordinates ' + edge.a + ' to ' + edge.b);
    link.append(target);
    edgeButtons.set(edge.id, target);
    plane.append(link);
  }

  for (const vertex of Object.values(vertices)) {
    const corner = node('div', '', 'hs-corner');
    mark(corner, mapPoint(vertex));
    const building = m.buildings[vertex.id];
    if (ports[vertex.id]) {
      const port = ports[vertex.id];
      const flag = node('span', port==='generic'?'3:1':'2:1 '+supplies[port].icon, 'hs-waystone');
      flag.title=port==='generic'?'Generic 3:1 harbour':supplies[port].label+' 2:1 harbour';
      corner.append(flag);
    }
    if (building) {
      const piece = node('span', String(m.order.indexOf(building.owner) + 1),
        'hs-building' + (building.level === 2 ? ' lodge' : ''));
      piece.style.setProperty('--seat', seatColors[building.owner]);
      const label = (ui.player(building.owner)?.name ?? 'Player') + ' ' + (building.level === 2 ? 'lodge' : 'camp');
      piece.title = label;
      piece.setAttribute('role', 'img');
      piece.setAttribute('aria-label', label);
      corner.append(piece);
    }
    const target = button(node, '', () => run({ type: state.mode, vertex: vertex.id }));
    target.className = 'hs-corner-button';
    const location = vertex.tiles.map(id => supplies[tiles[id].supply].terrain + ' ' + tiles[id].number).join(', ');
    cornerButtons.set(vertex.id, { target, label: location });
    corner.append(target);
    plane.append(corner);
  }

  function refresh() {
    const mode = state.mode;
    const accepted = new Set(m.legal[mode] ?? []);
    for (const [id, target] of tileButtons) target.hidden = !(mode === 'fog' && accepted.has(id));
    for (const [id, target] of edgeButtons) target.hidden = !(['route', 'freeRoute'].includes(mode) && accepted.has(id));
    for (const [id, { target, label }] of cornerButtons) {
      target.hidden = !(['camp', 'lodge'].includes(mode) && accepted.has(id));
      target.setAttribute('aria-label', (mode === 'lodge' ? 'Upgrade camp at ' : 'Build camp at ') + label + ', corner ' + id);
    }
    hint.textContent = mode ? names[mode] + ' · Choose a highlighted location' : 'Coastal harbours · 3:1 or 2:1';
  }

  let mounted;
  return { map, mount: () => { mounted = camera(viewport, plane, readout, tiles); refresh(); }, refresh };
}

const amount = bundle => Object.values(bundle).reduce((a, b) => a + b, 0);
const bundleText = bundle => Object.entries(bundle).map(([key, n]) => n + ' ' + supplies[key].label).join(' · ');

function selectField(node, label, entries) {
  const field = node('label', label, 'hs-field');
  const control = node('select', '');
  for (const [value, text] of entries) {
    const option = node('option', text);
    option.value = value;
    control.append(option);
  }
  field.append(control);
  return { field, control };
}

function bundleField(node, label, max, changed, initial = {}) {
  const field = node('fieldset', '', 'hs-bundle');
  const controls = {};
  field.append(node('legend', label));
  for (const key of supplyKeys) {
    const line = node('label', supplies[key].label, 'hs-field');
    const input = node('input', '');
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = 0;
    input.max = max[key];
    input.step = 1;
    input.value = initial[key] || '0';
    input.onfocus = () => input.select();
    input.oninput = changed;
    controls[key] = input;
    line.append(input);
    field.append(line);
  }
  const value = () => Object.fromEntries(supplyKeys.map(key => [key, Number(controls[key].value)]));
  return { field, value };
}

function supplyReturn(m, ui, run) {
  const { node, button, player } = ui;
  const form = node('section', '', 'hs-trade');
  if (!m.returnNeed) {
    form.append(node('p', 'Waiting for ' + m.returning.map(id => player(id)?.name).join(', ') + ' to return supplies.'));
    return form;
  }
  const send = button(node, 'Return supplies', () => run({ type: 'return', bundle: items.value() }), true);
  const update = () => {
    state.returnDraft = items.value();
    send.disabled = amount(state.returnDraft) !== m.returnNeed || supplyKeys.some(key => {
      const n = state.returnDraft[key];
      return !Number.isInteger(n) || n < 0 || n > m.stock[key];
    });
  };
  const items = bundleField(node, 'Choose ' + m.returnNeed + ' to return', m.stock, update, state.returnDraft);
  form.append(items.field, send);
  update();
  return form;
}

function tradeOffer(m, me, ui, run) {
  const { node, button, player } = ui;
  const offer = m.offer;
  const form = node('section', '', 'hs-trade');
  const from = player(offer.from)?.name;
  const to = player(offer.to)?.name;
  form.append(node('h3', from + ' → ' + to));
  if (!offer.give) {
    form.append(node('p', offer.accepted ? 'Trade accepted. Awaiting confirmation.' : 'Waiting for a response to the offer.'));
    return form;
  }
  form.append(node('p', from + ' offers ' + bundleText(offer.give) + ' for ' + bundleText(offer.want) + '.'));
  const send = type => run({ type, offer: offer.id });
  const actions = node('div', '', 'hs-actions');
  if (offer.to === me && !offer.accepted) {
    const accept = button(node, 'Accept offer', () => send('accept-trade'), true);
    accept.disabled = Object.entries(offer.want).some(([key, n]) => m.stock[key] < n);
    actions.append(accept);
  }
  if (offer.from === me && offer.accepted) actions.append(button(node, 'Confirm trade', () => send('confirm-trade'), true));
  actions.append(button(node, offer.to === me && !offer.accepted ? 'Decline offer' : 'Withdraw trade', () => send('cancel-trade')));
  form.append(actions);
  return form;
}

function tradeTools(m, me, ui, run) {
  const { node, button, player } = ui;
  const trade = node('details', '', 'hs-trade');
  const headline = node('summary', 'Trading post');
  const bank = node('section', '', 'hs-trade-lane');
  const give=selectField(node,'Give',supplyKeys.filter(key=>m.stock[key]>=m.rates[key]).map(key=>[key,m.rates[key]+' '+supplies[key].label]));
  const want = selectField(node, 'Take 1', supplyKeys.map(key => [key, supplies[key].label]));
  const exchange = button(node, 'Exchange with depot', () => run({
    type: 'depot', give: give.control.value, want: want.control.value,
  }));
  function depotOptions() {
    for (const option of want.control.options) option.disabled=option.value===give.control.value||m.bank[option.value]===0;
    if(want.control.value===give.control.value||m.bank[want.control.value]===0){
      want.control.value=supplyKeys.find(key=>key!==give.control.value&&m.bank[key]>0)||'';
    }
    exchange.disabled=!give.control.value||!want.control.value||m.bank[want.control.value]===0;
  }
  give.control.onchange = depotOptions;
  depotOptions();
  bank.append(give.field, want.field, exchange);
  const offer = node('section', '', 'hs-trade-lane');
  const playerOptions = m.order.filter(id => id !== me).map(id => [id, player(id)?.name]);
  const target = selectField(node, 'Offer to', playerOptions);
  const send = button(node, 'Send offer', () => run({
    type: 'offer', target: target.control.value, give: offerGive.value(), want: offerWant.value(),
  }), true);
  function validate() {
    const offered = offerGive.value();
    const requested = offerWant.value();
    send.disabled = ![offered, requested].every(bundle => amount(bundle) > 0 && amount(bundle) <= tradeLimit) ||
      supplyKeys.some(key => !Number.isInteger(offered[key]) || !Number.isInteger(requested[key]) ||
        offered[key] < 0 || requested[key] < 0 || offered[key] > m.stock[key] || (offered[key] && requested[key]));
  }
  const offerGive = bundleField(node, 'You give', Object.fromEntries(supplyKeys.map(key => [key, Math.min(m.stock[key], tradeLimit)])), validate);
  const offerWant = bundleField(node, 'You request', Object.fromEntries(supplyKeys.map(key => [key, tradeLimit])), validate);
  offer.append(target.field, offerGive.field, offerWant.field, send);
  validate();
  trade.open = !!state.tradeOpen;
  trade.ontoggle = () => { if (trade.isConnected) state.tradeOpen = trade.open; };
  trade.append(headline, bank, offer);
  return trade;
}

function activity(m, ui) {
  const { node, player } = ui;
  const history = node('details', '', 'hs-history');
  history.open = !!state.historyOpen;
  history.ontoggle = () => { if (history.isConnected) state.historyOpen = history.open; };
  const list = node('ol', '');
  for (const event of m.activity.slice().reverse()) {
    const actor = player(event.actor)?.name ?? 'Player';
    const target = player(event.target)?.name ?? 'another player';
    const lines = {
      camp: 'built a camp',
      route: 'laid a route',
      lodge: 'upgraded a lodge',
      weather: 'rolled 7', steal:'stole a resource from '+target,
      production: 'rolled ' + event.number + (event.stipend ? '' : ''),
      fog: 'moved the robber' + (event.tile ? ' to ' + supplies[m.island.tiles[event.tile].supply].terrain : ''),
      offer: 'offered a trade to ' + target,
      cancel: 'closed a trade offer',
      trade: 'completed a trade with ' + target,
      depot: 'exchanged supplies at the depot',
      'plan-bought': 'bought a plan',
      'plan-used': 'used ' + (plans[event.plan]?.name ?? 'a plan'),
    };
    list.append(node('li', actor + ' ' + lines[event.kind] + '.'));
  }
  history.append(node('summary', 'Island activity'), list);
  return history;
}

export function hexSettlement({ match: m, me, selection }, ui) {
  const { $, node, player, button, request } = ui;
  if (state.key !== selection) Object.assign(state, {
    key: selection, turn: null, fitted: true, x: 0, y: 0, scale: 1, tradeOpen: false, historyOpen: false,
  });
  if (state.turn !== m.turn) {
    state.turn = m.turn;
    state.mode = m.actor === me ? { 'setup-camp': 'camp', 'setup-route': 'route', fog: 'fog', 'free-roads':'freeRoute' }[m.stage] : null;
    state.selectedPlan = null;
    state.returnDraft = {};
  }
  let submitting = false;
  async function run(action) {
    if (submitting) return;
    submitting = true;
    try { await request(action); } finally { submitting = false; }
  }

  const panel = node('section', '', 'hs-panel');
  const requested = m.order.map(id => wildlingColor(player(id) ?? { id }));
  const used = new Set();
  const seatColors = {};
  m.order.forEach((id, index) => {
    const preferred = requested[index];
    const color = used.has(preferred) ? colors.find(value => !used.has(value) && !requested.includes(value)) : preferred;
    seatColors[id] = color;
    used.add(color);
  });
  const header = node('header', '', 'hs-header');
  const title = node('div', '', 'hs-title');
  title.append(node('h2', 'Brackenwake Island'), node('span', m.turnNumber ? 'Turn ' + m.turnNumber : 'Founding draft'));
  const phase = node('div', '', 'hs-phase');
  phase.append(node('b', season[m.stage]), node('span', m.lastRoll == null ? '' : 'Rolled ' + m.lastRoll));
  header.append(title, phase);
  const ledger = node('section', '', 'hs-ledger');
  m.order.forEach((id, index) => {
    const row = node('div', '', 'hs-score');
    const caption = node('div', '', 'hs-score-head');
    caption.append(node('strong', (index + 1) + ' · ' + (player(id)?.name ?? 'Player')), node('b', m.scores[id] + '/' + goal));
    row.style.setProperty('--seat', seatColors[id]);
    row.classList.toggle('acting', id === m.actor);
    const info = m.players[id];
    row.append(caption, node('small', info.supplies + ' supplies · ' + info.plans + ' plans'));
    const bonus=[m.longest===id&&'Longest Road +2',m.largest===id&&'Largest Army +2','Road length '+m.lengths[id],'Knights '+m.knights[id]].filter(Boolean);
    if (bonus.length) row.append(node('small', bonus.join(' · '), 'hs-bonus'));
    ledger.append(row);
  });

  const map = createMap(m, ui, run, () => state.selectedPlan, seatColors);
  const controls = node('section', '', 'hs-controls');
  const footer = node('div', '', 'hs-footer');
  const actions = node('div', '', 'hs-actions');
  const selectors = new Map();
  function choose(mode, plan = null) {
    state.mode = state.mode === mode && state.selectedPlan === plan ? null : mode;
    state.selectedPlan = plan;
    for (const [id, el] of selectors) el.setAttribute('aria-pressed', String(state.mode === id));
    map.refresh();
  }

  if(m.legal.steal?.length){for(const target of m.legal.steal)actions.append(button(node,'Rob '+(player(target)?.name??'Player'),()=>run({type:'steal',target})));}
  if (m.legal.roll) actions.append(button(node, 'Roll dice', () => run({ type: 'roll' }), true));
  if (m.legal.end) {
    for (const name of ['route', 'camp', 'lodge']) {
      const control = button(node, names[name] + ' · ' + bundleText(costs[name]), () => choose(name));
      control.disabled = !m.legal[name].length;
      control.setAttribute('aria-pressed', String(state.mode === name));
      selectors.set(name, control);
      actions.append(control);
    }
    const buy = button(node, 'Buy plan · ' + bundleText(costs.plan), () => run({ type: 'buy-plan' }));
    buy.disabled = !m.legal.plan;
    actions.append(buy, button(node, 'End turn', () => run({ type: 'end' }), true));
  }

  if (m.stock) {
    const stock = node('div', '', 'hs-stock');
    for (const key of supplyKeys) {
      const card = node('div', '', 'hs-supply hs-' + key);
      card.append(node('b', String(m.stock[key])), node('span', supplies[key].label));
      stock.append(card);
    }
    controls.append(node('h3', 'Your supplies'), stock);
  }
  if (actions.childElementCount) controls.append(actions);
  if (m.offer) controls.append(tradeOffer(m, me, ui, run));
  else if (m.legal.end) controls.append(tradeTools(m, me, ui, run));
  if (m.stage === 'return') controls.append(supplyReturn(m, ui, run));

  if (m.hand.length) {
    const plansPanel = node('section', '', 'hs-plans');
    plansPanel.append(node('h3', 'Your plans'));
    for (const plan of m.hand) {
      const entry = node('div', '', 'hs-plan');
      entry.append(node('strong', plans[plan.kind].name), node('span', plans[plan.kind].effect));
      const legal = m.legal.usePlans?.includes(plan.id);
      if(legal&&plan.kind==='stores'){
        const options=supplyKeys.filter(k=>m.bank[k]>0).map(k=>[k,supplies[k].label]);
        const a=selectField(node,'First resource',options),b=selectField(node,'Second resource',options);
        const needed=Math.min(2,Object.values(m.bank).reduce((x,y)=>x+y,0));
        entry.append(a.field);if(needed===2)entry.append(b.field);
        entry.append(button(node,'Take resources',()=>run({type:'play-plan',plan:plan.id,supplies:needed===1?[a.control.value]:[a.control.value,b.control.value]})));
      }else if(legal&&plan.kind==='monopoly'){
        const supply=selectField(node,'Choose resource',supplyKeys.map(k=>[k,supplies[k].label]));
        entry.append(supply.field,button(node,'Play Monopoly',()=>run({type:'play-plan',plan:plan.id,supply:supply.control.value})));
      }else if(legal)entry.append(button(node,'Play '+plans[plan.kind].name,()=>run({type:'play-plan',plan:plan.id})));
      else if(plan.kind==='archive')entry.append(node('small','Hidden victory point'));
      else if(plan.bought===m.turnNumber)entry.append(node('small','Ready on your next turn'));

      plansPanel.append(entry);
    }
    controls.append(plansPanel);
  }

  const legend = node('div', '', 'hs-legend');
  for (const key of supplyKeys) {
    const item = node('span', '', 'hs-' + key);
    item.append(node('i', supplies[key].icon), node('span', supplies[key].label));
    legend.append(item);
  }
  footer.append(legend, activity(m, ui));
  panel.append(header, ledger, map.map);
  if (controls.childElementCount) panel.append(controls);
  panel.append(footer);
  $('center').append(panel);
  map.mount();

  const actor = m.actor === me ? 'Your turn' : (player(m.actor)?.name ?? 'Player') + '’s turn';
  $('status').textContent = m.phase === 'finished'
    ? m.winners.map(id => player(id)?.name).join(' and ') + (m.winners.length > 1 ? ' share the win' : ' wins')
    : m.stage === 'return' ? (m.returnNeed ? 'Choose supplies to return' : 'Waiting for supply returns')
      : actor + ' · ' + season[m.stage];
}
