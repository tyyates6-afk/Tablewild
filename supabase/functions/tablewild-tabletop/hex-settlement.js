import { shuffled } from './deck.js';
import { finish, publicTurn, seated } from './seats.js';
import { requireMove } from './validation.js';
import { rollPair } from './roll.js';
import {
  costs, createIsland, depotRate, fogLimit, goal, plans, requiredWaystones, supplyKeys, tradeLimit,
} from './hex-island.js';

const record = (order, init) => Object.fromEntries(order.map(id => [id, init()]));
const emptyStock = () => record(supplyKeys, () => 0);
const total = stock => Object.values(stock).reduce((sum, count) => sum + count, 0);
const affords = (stock, cost) => Object.entries(cost).every(([supply, count]) => stock[supply] >= count);
const otherEnd = (edge, vertex) => edge.a === vertex ? edge.b : edge.a;

function transfer(stock, bundle, direction = 1) {
  for (const [supply, count] of Object.entries(bundle)) stock[supply] += direction * count;
}

function readBundle(value, max, message) {
  requireMove(value && typeof value === 'object' && !Array.isArray(value), message);
  requireMove(Object.entries(value).every(([key, n]) => supplyKeys.includes(key)
    && Number.isSafeInteger(n) && n >= 0 && n <= max), message);
  const bundle = Object.fromEntries(supplyKeys.filter(key => Object.hasOwn(value, key) && value[key] > 0)
    .map(key => [key, value[key]]));
  requireMove(total(bundle) > 0 && total(bundle) <= max, message);
  return bundle;
}

function activity(m, kind, actor, details) {
  m.activity.push({ id: (m.activity.at(-1)?.id ?? 0) + 1, kind, actor, ...details });
  if (m.activity.length > 24) m.activity.shift();
}

function start(room) {
  requireMove(room.players.length >= 3, 'Invite at least three players to settle the island.');
  const m = seated(room, room.players.slice(0, 4));
  Object.assign(m, {
    actor: m.order[0], stage: 'setup-camp', setup: [...m.order, ...m.order.slice().reverse()],
    setupIndex: 0, setupCamp: null, island: createIsland(shuffled), buildings: {}, routes: {},
    resources: record(m.order, emptyStock), partners: record(m.order, () => []),
    archive: record(m.order, () => 0), network: record(m.order, () => false),
    planDeck: shuffled(Object.keys(plans).flatMap(kind =>
      Array.from({ length: kind === 'archive' ? 3 : 5 }, (_, index) => ({ kind, id: kind + index })))),
    turnNumber: 0, playedPlan: false, offer: null, offerNumber: 0,
    fog: null, returns: {}, lastRoll: null, rolls: [], activity: [],
  });
}

function campSites(m, id, setup = false) {
  const { vertices, edges } = m.island;
  return Object.values(vertices).filter(vertex =>
    !m.buildings[vertex.id] &&
    vertex.edges.every(edge => !m.buildings[otherEnd(edges[edge], vertex.id)]) &&
    vertex.edges.some(edge => setup ? !m.routes[edge] : m.routes[edge] === id)
  ).map(vertex => vertex.id);
}

function routeSites(m, id) {
  const { vertices, edges } = m.island;
  const connects = key => {
    const building = m.buildings[key];
    return building ? building.owner === id : vertices[key].edges.some(edge => m.routes[edge] === id);
  };
  return Object.values(edges).filter(edge => !m.routes[edge.id] && (connects(edge.a) || connects(edge.b)))
    .map(edge => edge.id);
}

function connectedWaystones(m, id) {
  const waystones = new Set(m.island.waystones);
  const seen = new Set();
  for (const anchor of waystones) {
    if (seen.has(anchor)) continue;
    const pending = [anchor];
    let reached = 0;
    while (pending.length) {
      const vertex = pending.pop();
      const owner = m.buildings[vertex]?.owner;
      if (seen.has(vertex) || (owner && owner !== id)) continue;
      seen.add(vertex);
      if (waystones.has(vertex) && ++reached >= requiredWaystones) return true;
      for (const key of m.island.vertices[vertex].edges) {
        if (m.routes[key] === id) pending.push(otherEnd(m.island.edges[key], vertex));
      }
    }
  }
  return false;
}

function updateScores(m) {
  for (const id of m.order) {
    const buildings = Object.values(m.buildings).filter(piece => piece.owner === id);
    m.network[id] ||= connectedWaystones(m, id);
    m.scores[id] = buildings.reduce((points, piece) => points + piece.level, 0)
      + (m.network[id] ? 2 : 0) + (m.partners[id].length >= 2 ? 1 : 0) + m.archive[id];
  }
  const winners = m.order.filter(id => m.scores[id] >= goal);
  if (winners.length) {
    m.stage = 'finished';
    finish(m, winners);
  }
}

function placeSetup(m, id, action) {
  if (m.stage === 'setup-camp') {
    requireMove(action.type === 'camp' && campSites(m, id, true).includes(action.vertex),
      'Place a camp at a highlighted corner.');
    m.buildings[action.vertex] = { owner: id, level: 1 };
    m.setupCamp = action.vertex;
    m.stage = 'setup-route';
    if (m.setupIndex >= m.order.length) {
      for (const tile of m.island.vertices[action.vertex].tiles) m.resources[id][m.island.tiles[tile].supply]++;
    }
    activity(m, 'camp', id);
    return;
  }
  const edges = m.island.vertices[m.setupCamp].edges;
  requireMove(action.type === 'route' && edges.includes(action.edge) && !m.routes[action.edge],
    'Place a route beside your new camp.');
  m.routes[action.edge] = id;
  activity(m, 'route', id);
  m.setupIndex++;
  m.setupCamp = null;
  if (m.setupIndex === m.setup.length) {
    m.actor = m.order[0];
    m.stage = 'roll';
    m.turnNumber = 1;
  } else {
    m.actor = m.setup[m.setupIndex];
    m.stage = 'setup-camp';
  }
}

function roll(m, id) {
  const dice = rollPair(m, id);
  const number = dice[0] + dice[1];
  m.lastRoll = number;
  if (number === 7) {
    // Returns are recorded independently and applied together before the fog moves.
    m.returns = Object.fromEntries(m.order.filter(seat => total(m.resources[seat]) > fogLimit)
      .map(seat => [seat, { count: total(m.resources[seat]) - fogLimit, bundle: null }]));
    m.stage = Object.keys(m.returns).length ? 'return' : 'fog';
    activity(m, 'weather', id, { number });
    return;
  }
  let personal = 0;
  for (const tile of Object.values(m.island.tiles)) {
    if (tile.number !== number || tile.id === m.fog) continue;
    for (const key of tile.vertices) {
      const building = m.buildings[key];
      if (!building) continue;
      m.resources[building.owner][tile.supply] += building.level;
      if (building.owner === id) personal += building.level;
    }
  }
  if (!personal) m.resources[id].reeds++;
  m.stage = 'action';
  activity(m, 'production', id, { number, stipend: !personal });
}

function returnSupplies(m, id, action) {
  const due = m.returns[id];
  requireMove(action.type === 'return' && due && !due.bundle, 'You have no supplies to return.');
  const bundle = readBundle(action.bundle, due.count, 'Choose the supplies to return.');
  requireMove(total(bundle) === due.count && affords(m.resources[id], bundle),
    'Return the requested number of supplies from your stock.');
  due.bundle = bundle;
  if (Object.values(m.returns).some(item => !item.bundle)) return false;
  for (const [seat, item] of Object.entries(m.returns)) transfer(m.resources[seat], item.bundle, -1);
  m.returns = {};
  m.stage = 'fog';
  return true;
}

function moveFog(m, id, action) {
  requireMove(action.type === 'fog' && typeof action.tile === 'string' &&
    Object.hasOwn(m.island.tiles, action.tile) && action.tile !== m.fog,
    'Move the fog to another district.');
  m.fog = action.tile;
  m.stage = 'action';
  activity(m, 'fog', id, { tile: action.tile });
}

function trade(m, id, action) {
  const offer = m.offer;
  if (!offer) {
    requireMove(m.actor === id && action.type === 'offer' && id !== action.target && m.order.includes(action.target),
      'Choose another player to trade with.');
    const message = 'Offer and request one to four different supplies per side.';
    const give = readBundle(action.give, tradeLimit, message);
    const want = readBundle(action.want, tradeLimit, message);
    requireMove(!Object.keys(give).some(key => want[key]) && affords(m.resources[id], give), message);
    m.offer = { id: ++m.offerNumber, from: id, to: action.target, give, want, accepted: false };
    activity(m, 'offer', id, { target: action.target });
    return;
  }
  requireMove(action.offer === offer.id && [offer.from, offer.to].includes(id), 'That offer is no longer available.');
  if (action.type === 'cancel-trade') {
    m.offer = null;
    activity(m, 'cancel', id);
    return;
  }
  if (action.type === 'accept-trade') {
    requireMove(id === offer.to && !offer.accepted, 'Only the recipient can accept an open offer.');
    requireMove(affords(m.resources[id], offer.want), 'You do not have the requested supplies.');
    offer.accepted = true;
    return;
  }
  requireMove(action.type === 'confirm-trade' && offer.accepted && offer.from === id,
    'The recipient must accept before the proposer can confirm.');
  const giving = m.resources[offer.from];
  const receiving = m.resources[offer.to];
  requireMove(affords(giving, offer.give) && affords(receiving, offer.want), 'The supplies are no longer available.');
  transfer(giving, offer.give, -1);
  transfer(receiving, offer.want, -1);
  transfer(giving, offer.want);
  transfer(receiving, offer.give);
  for (const [seat, partner] of [[offer.from, offer.to], [offer.to, offer.from]]) {
    if (!m.partners[seat].includes(partner)) m.partners[seat].push(partner);
  }
  activity(m, 'trade', id, { target: offer.to });
  m.offer = null;
}

function depot(m, id, { give, want }) {
  requireMove(supplyKeys.includes(give) && supplyKeys.includes(want) && give !== want &&
    m.resources[id][give] >= depotRate, 'Exchange three of a supply you hold for one different supply.');
  m.resources[id][give] -= depotRate;
  m.resources[id][want]++;
  activity(m, 'depot', id);
}

function build(m, id, action) {
  const { type, vertex, edge } = action;
  requireMove(affords(m.resources[id], costs[type]), 'You need more supplies for that construction.');
  if (type === 'route') {
    requireMove(routeSites(m, id).includes(edge), 'Choose an open route connected to your network.');
    m.routes[edge] = id;
  } else if (type === 'camp') {
    requireMove(campSites(m, id).includes(vertex), 'Choose a connected corner with no occupied adjacent corner.');
    m.buildings[vertex] = { owner: id, level: 1 };
  } else {
    const building = m.buildings[vertex];
    requireMove(typeof vertex === 'string' && building?.owner === id && building.level === 1,
      'Choose one of your camps to upgrade.');
    building.level = 2;
  }
  transfer(m.resources[id], costs[type], -1);
  activity(m, type, id);
}

function playPlan(m, id, action) {
  const plan = m.hands[id].find(item => item.id === action.plan);
  requireMove(plan && plan.bought < m.turnNumber && !m.playedPlan, 'Use one plan acquired on an earlier turn.');
  if (plan.kind === 'survey') {
    requireMove(routeSites(m, id).includes(action.edge), 'Choose a connected route for your survey.');
    m.routes[action.edge] = id;
  } else if (plan.kind === 'stores') {
    requireMove(supplyKeys.includes(action.supply), 'Choose which supply to take from the cache.');
    m.resources[id][action.supply] += 2;
  } else m.archive[id]++;
  m.hands[id] = m.hands[id].filter(item => item !== plan);
  m.playedPlan = true;
  activity(m, 'plan-used', id, { plan: plan.kind });
}

function takeAction(m, id, action) {
  switch (action.type) {
    case 'route':
    case 'camp':
    case 'lodge': return build(m, id, action);
    case 'depot': return depot(m, id, action);
    case 'play-plan': return playPlan(m, id, action);
    case 'buy-plan':
      requireMove(m.planDeck.length && affords(m.resources[id], costs.plan), 'A plan needs brine, reeds and stone.');
      transfer(m.resources[id], costs.plan, -1);
      m.hands[id].push({ ...m.planDeck.pop(), bought: m.turnNumber });
      activity(m, 'plan-bought', id);
      return;
    case 'end': {
      const next = (m.order.indexOf(id) + 1) % m.order.length;
      m.actor = m.order[next];
      if (!next) m.round++;
      m.turnNumber++;
      m.playedPlan = false;
      m.lastRoll = null;
      m.stage = 'roll';
      return;
    }
    default: requireMove(false, 'Choose a settlement action.');
  }
}

function move(m, id, action) {
  requireMove(m.phase === 'play' && m.order.includes(id), 'Only seated players can act in this game.');
  if (m.stage === 'return') {
    if (!returnSupplies(m, id, action)) return;
  } else if (m.stage === 'action' && (m.offer || action.type === 'offer')) {
    trade(m, id, action);
  } else {
    requireMove(m.actor === id, 'Wait for your turn.');
    switch (m.stage) {
      case 'setup-camp':
      case 'setup-route': placeSetup(m, id, action); break;
      case 'roll':
        requireMove(action.type === 'roll', 'Roll for production first.');
        roll(m, id);
        break;
      case 'fog': moveFog(m, id, action); break;
      case 'action': takeAction(m, id, action); break;
      default: requireMove(false, 'Choose a settlement action.');
    }
  }
  m.turn = crypto.randomUUID();
  updateScores(m);
}

function legalMoves(m, id) {
  if (m.actor !== id || m.offer || m.phase !== 'play') return {};
  const stock = m.resources[id];
  switch (m.stage) {
    case 'setup-camp': return { camp: campSites(m, id, true) };
    case 'setup-route': return { route: m.island.vertices[m.setupCamp].edges.filter(edge => !m.routes[edge]) };
    case 'fog': return { fog: Object.keys(m.island.tiles).filter(key => key !== m.fog) };
    case 'roll': return { roll: true };
    case 'action': {
      const locations = routeSites(m, id);
      const hand = m.hands[id];
      return {
        route: affords(stock, costs.route) ? locations : [],
        camp: affords(stock, costs.camp) ? campSites(m, id) : [],
        lodge: affords(stock, costs.lodge) ? Object.keys(m.buildings)
          .filter(v => m.buildings[v].owner === id && m.buildings[v].level === 1) : [],
        plan: m.planDeck.length > 0 && affords(stock, costs.plan),
        usePlans: m.playedPlan ? [] : hand.filter(plan => plan.bought < m.turnNumber &&
          (plan.kind !== 'survey' || locations.length)).map(plan => plan.id),
        survey: locations, end: true,
      };
    }
    default: return {};
  }
}

function view(m, id) {
  const seatedHere = m.order.includes(id);
  const involved = m.offer && [m.offer.from, m.offer.to].includes(id);
  const offer = m.offer && (involved ? m.offer : {
    id: m.offer.id, from: m.offer.from, to: m.offer.to, accepted: m.offer.accepted,
  });
  return {
    ...publicTurn(m), stage: m.stage, island: m.island, buildings: m.buildings, routes: m.routes,
    scores: m.scores, network: m.network, archive: m.archive,
    stock: seatedHere ? m.resources[id] : null, hand: seatedHere ? m.hands[id] : [],
    players: Object.fromEntries(m.order.map(seat => [seat, {
      supplies: total(m.resources[seat]), plans: m.hands[seat].length, partners: m.partners[seat].length,
    }])),
    returnNeed: m.returns[id]?.bundle ? 0 : m.returns[id]?.count ?? 0,
    returning: Object.keys(m.returns).filter(seat => !m.returns[seat].bundle),
    planCount: m.planDeck.length, turnNumber: m.turnNumber, setupIndex: m.setupIndex,
    lastRoll: m.lastRoll, rolls: m.rolls, fog: m.fog, offer,
    legal: seatedHere ? legalMoves(m, id) : {}, activity: m.activity, winners: m.winners,
  };
}

export const hexSettlement = { start, move, view, simultaneous: true };
