import { shuffled } from './deck.js';
import { finish, publicTurn, seated } from './seats.js';
import { requireMove } from './validation.js';
import { rollPair } from './roll.js';
import {
  costs, createIsland, depotRate, fogLimit, goal, planCounts, pieceLimits, supplyKeys, tradeLimit,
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
    resources: record(m.order, emptyStock), bank: record(supplyKeys, () => 19),
    knights: record(m.order, () => 0), lengths: record(m.order, () => 0), longest: null, largest: null,
    planDeck: shuffled(Object.entries(planCounts).flatMap(([kind,count]) => Array.from({length:count},(_,i)=>({kind,id:kind+i})))),
    turnNumber: 0, playedPlan: false, offer: null, offerNumber: 0,
    fog: null, returns: {}, lastRoll: null, rolls: [], activity: [], resume: null, freeRoads: 0, victims: [],
  });
  m.fog = Object.values(m.island.tiles).find(t=>t.supply==='desert').id;
}

function camps(m,id,level){return Object.values(m.buildings).filter(b=>b.owner===id&&b.level===level).length;}
function roads(m,id){return Object.values(m.routes).filter(owner=>owner===id).length;}
function campSites(m, id, setup = false) {
  if(camps(m,id,1)>=pieceLimits.camp)return [];
  const { vertices, edges } = m.island;
  return Object.values(vertices).filter(vertex =>
    !m.buildings[vertex.id] &&
    vertex.edges.every(edge => !m.buildings[otherEnd(edges[edge], vertex.id)]) &&
    vertex.edges.some(edge => setup ? !m.routes[edge] : m.routes[edge] === id)
  ).map(vertex => vertex.id);
}

function routeSites(m, id) {
  if(roads(m,id)>=pieceLimits.route)return [];
  const { vertices, edges } = m.island;
  const connects = key => {
    const building = m.buildings[key];
    return building ? building.owner === id : vertices[key].edges.some(edge => m.routes[edge] === id);
  };
  return Object.values(edges).filter(edge => !m.routes[edge.id] && (connects(edge.a) || connects(edge.b)))
    .map(edge => edge.id);
}

function longestRoad(m,id) {
  const edges=m.island.edges, vertices=m.island.vertices;
  function walk(v,used){
    if(used.size&&m.buildings[v]&&m.buildings[v].owner!==id)return 0;
    let best=0;
    for(const edge of vertices[v].edges)if(m.routes[edge]===id&&!used.has(edge)){
      used.add(edge);best=Math.max(best,1+walk(otherEnd(edges[edge],v),used));used.delete(edge);
    }
    return best;
  }
  return Math.max(0,...Object.keys(vertices).map(v=>walk(v,new Set())));
}
function bonusHolder(previous,counts,minimum){
  const best=Math.max(...Object.values(counts));if(best<minimum)return null;
  const tied=Object.keys(counts).filter(id=>counts[id]===best);
  return tied.includes(previous)?previous:tied.length===1?tied[0]:null;
}
function updateScores(m){
  for(const id of m.order)m.lengths[id]=longestRoad(m,id);
  m.longest=bonusHolder(m.longest,m.lengths,5);
  m.largest=bonusHolder(m.largest,m.knights,3);
  for(const id of m.order)m.scores[id]=Object.values(m.buildings).filter(b=>b.owner===id).reduce((n,b)=>n+b.level,0)+(m.longest===id?2:0)+(m.largest===id?2:0);
  const actor=m.actor;
  if(m.stage!=='setup-camp'&&m.stage!=='setup-route'&&actor&&m.scores[actor]+m.hands[actor].filter(x=>x.kind==='archive').length>=goal){
    m.scores[actor]+=m.hands[actor].filter(x=>x.kind==='archive').length;
    m.stage='finished';finish(m,[actor]);
  }
}
function bankTake(m,id,key,count){
  const n=Math.min(count,m.bank[key]);m.bank[key]-=n;m.resources[id][key]+=n;return n;
}
function pay(m,id,cost){transfer(m.resources[id],cost,-1);transfer(m.bank,cost,1);}
function exchangeRate(m,id,key){
  const ports=Object.entries(m.island.ports).filter(([v])=>m.buildings[v]?.owner===id).map(([,p])=>p);
  return ports.includes(key)?2:ports.includes('generic')?3:depotRate;
}

function placeSetup(m, id, action) {
  if (m.stage === 'setup-camp') {
    requireMove(action.type === 'camp' && campSites(m, id, true).includes(action.vertex),
      'Place a camp at a highlighted corner.');
    m.buildings[action.vertex] = { owner: id, level: 1 };
    m.setupCamp = action.vertex;
    m.stage = 'setup-route';
    if (m.setupIndex >= m.order.length) {
      for(const tile of m.island.vertices[action.vertex].tiles){const key=m.island.tiles[tile].supply;if(key!=='desert')bankTake(m,id,key,1);}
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
      .map(seat => [seat, { count: Math.floor(total(m.resources[seat])/2), bundle: null }]));
    m.resume='action';m.stage=Object.keys(m.returns).length?'return':'fog';
    activity(m, 'weather', id, { number });
    return;
  }
  const demands=record(supplyKeys,()=>record(m.order,()=>0));
  for(const tile of Object.values(m.island.tiles)){
    if(tile.number!==number||tile.id===m.fog)continue;
    for(const v of tile.vertices){const b=m.buildings[v];if(b)demands[tile.supply][b.owner]+=b.level;}
  }
  for(const key of supplyKeys){
    const counts=demands[key], recipients=m.order.filter(id=>counts[id]);
    if(recipients.length>1&&recipients.reduce((n,id)=>n+counts[id],0)>m.bank[key])continue;
    for(const id of recipients)bankTake(m,id,key,counts[id]);
  }
  m.stage='action';activity(m,'production',id,{number});
}

function returnSupplies(m, id, action) {
  const due = m.returns[id];
  requireMove(action.type === 'return' && due && !due.bundle, 'You have no supplies to return.');
  const bundle = readBundle(action.bundle, due.count, 'Choose the supplies to return.');
  requireMove(total(bundle) === due.count && affords(m.resources[id], bundle),
    'Return the requested number of supplies from your stock.');
  due.bundle = bundle;
  if (Object.values(m.returns).some(item => !item.bundle)) return false;
  for (const [seat, item] of Object.entries(m.returns)) pay(m,seat,item.bundle);
  m.returns = {};
  m.stage = 'fog';
  return true;
}

function moveFog(m,id,action){
  requireMove(action.type==='fog'&&Object.hasOwn(m.island.tiles,action.tile)&&action.tile!==m.fog,'Move the robber to another district.');
  m.fog=action.tile;
  m.victims=[...new Set(m.island.tiles[action.tile].vertices.map(v=>m.buildings[v]?.owner).filter(owner=>owner&&owner!==id&&total(m.resources[owner])>0))];
  m.stage=m.victims.length?'steal':m.resume;m.resume=m.victims.length?m.resume:null;
  activity(m,'fog',id,{tile:action.tile});
}
function steal(m,id,action){
  requireMove(action.type==='steal'&&m.victims.includes(action.target),'Choose an eligible opponent.');
  const bag=supplyKeys.flatMap(key=>Array(m.resources[action.target][key]).fill(key));
  const key=shuffled(bag)[0];if(key){m.resources[action.target][key]--;m.resources[id][key]++;}
  m.victims=[];m.stage=m.resume;m.resume=null;
  activity(m,'steal',id,{target:action.target});
}

function trade(m, id, action) {
  const offer = m.offer;
  if (!offer) {
    requireMove(m.actor === id && action.type === 'offer' && id !== action.target && m.order.includes(action.target),
      'Choose another player to trade with.');
    const message = 'Offer and request available resources.';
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


  activity(m, 'trade', id, { target: offer.to });
  m.offer = null;
}

function depot(m,id,{give,want}){
  const rate=exchangeRate(m,id,give);
  requireMove(supplyKeys.includes(give)&&supplyKeys.includes(want)&&give!==want&&m.resources[id][give]>=rate&&m.bank[want]>0,'Choose an affordable trade with an available bank resource.');
  pay(m,id,{[give]:rate});bankTake(m,id,want,1);activity(m,'depot',id);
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
    requireMove(typeof vertex === 'string' && building?.owner === id && building.level === 1 && camps(m,id,2)<pieceLimits.lodge,
      'Choose one of your camps to upgrade.');
    building.level = 2;
  }
  pay(m,id,costs[type]);
  activity(m, type, id);
}

function playPlan(m,id,action){
  const plan=m.hands[id].find(item=>item.id===action.plan);
  requireMove(plan&&plan.kind!=='archive'&&plan.bought<m.turnNumber&&!m.playedPlan,'Use one development card acquired on a previous turn.');
  if(plan.kind==='knight'){
    m.knights[id]++;m.resume=m.stage;m.stage='fog';
  }else if(plan.kind==='survey'){
    m.freeRoads=Math.min(2,pieceLimits.route-roads(m,id));m.resume=m.stage;
    if(m.freeRoads&&routeSites(m,id).length)m.stage='free-roads';else{m.freeRoads=0;m.resume=null;}
  }else if(plan.kind==='stores'){
    const picked=action.supplies;
    requireMove(Array.isArray(picked)&&picked.length===Math.min(2,total(m.bank))&&picked.every(k=>supplyKeys.includes(k)),'Choose two available resources.');
    const wanted=emptyStock();picked.forEach(k=>wanted[k]++);
    requireMove(affords(m.bank,wanted),'The bank does not have those resources.');
    picked.forEach(k=>bankTake(m,id,k,1));
  }else if(plan.kind==='monopoly'){
    const k=action.supply;requireMove(supplyKeys.includes(k),'Choose a resource.');
    for(const opponent of m.order.filter(p=>p!==id)){m.resources[id][k]+=m.resources[opponent][k];m.resources[opponent][k]=0;}
  }
  m.hands[id]=m.hands[id].filter(item=>item!==plan);m.playedPlan=true;activity(m,'plan-used',id,{plan:plan.kind});
}
function freeRoad(m,id,action){
  requireMove(action.type==='free-route'&&m.freeRoads>0&&routeSites(m,id).includes(action.edge),'Choose a connected road.');
  m.routes[action.edge]=id;m.freeRoads--;activity(m,'route',id);
  if(!m.freeRoads||!routeSites(m,id).length){m.freeRoads=0;m.stage=m.resume;m.resume=null;}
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
      pay(m,id,costs.plan);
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
        if(action.type==='play-plan') playPlan(m,id,action);else{requireMove(action.type === 'roll', 'Roll for production first.');roll(m,id);}
        break;
      case 'fog': moveFog(m, id, action); break;
      case 'steal': steal(m,id,action);break;
      case 'free-roads': freeRoad(m,id,action);break;
      case 'action': takeAction(m, id, action); break;
      default: requireMove(false, 'Choose a settlement action.');
    }
  }
  m.turn = crypto.randomUUID();
  updateScores(m);
}

function availablePlans(m,id){return m.playedPlan?[]:m.hands[id].filter(p=>p.kind!=='archive'&&p.bought<m.turnNumber&&(p.kind!=='survey'||routeSites(m,id).length)&&(p.kind!=='stores'||total(m.bank)>0)).map(p=>p.id);}
function legalMoves(m, id) {
  if (m.actor !== id || m.offer || m.phase !== 'play') return {};
  const stock = m.resources[id];
  switch (m.stage) {
    case 'setup-camp': return { camp: campSites(m, id, true) };
    case 'setup-route': return { route: m.island.vertices[m.setupCamp].edges.filter(edge => !m.routes[edge]) };
    case 'fog': return { fog: Object.keys(m.island.tiles).filter(key => key !== m.fog) };
    case 'roll': return {roll:true,usePlans:availablePlans(m,id)};
    case 'steal': return {steal:m.victims};
    case 'free-roads': return {freeRoute:routeSites(m,id)};
    case 'action': {
      const locations = routeSites(m, id);
      const hand = m.hands[id];
      return {
        route: affords(stock, costs.route) ? locations : [],
        camp: affords(stock, costs.camp) ? campSites(m, id) : [],
        lodge: affords(stock, costs.lodge)&&camps(m,id,2)<pieceLimits.lodge ? Object.keys(m.buildings)
          .filter(v => m.buildings[v].owner === id && m.buildings[v].level === 1) : [],
        plan: m.planDeck.length > 0 && affords(stock, costs.plan),
        usePlans:availablePlans(m,id),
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
    scores: {...m.scores,...(seatedHere&&m.phase!=='finished'?{[id]:m.scores[id]+m.hands[id].filter(p=>p.kind==='archive').length}:{})}, longest:m.longest, largest:m.largest, lengths:m.lengths, knights:m.knights, bank:m.bank, rates: seatedHere?Object.fromEntries(supplyKeys.map(key=>[key,exchangeRate(m,id,key)])):{},
    stock: seatedHere ? m.resources[id] : null, hand: seatedHere ? m.hands[id] : [],
    players: Object.fromEntries(m.order.map(seat => [seat, {
      supplies:total(m.resources[seat]), plans:m.hands[seat].length,
    }])),
    returnNeed: m.returns[id]?.bundle ? 0 : m.returns[id]?.count ?? 0,
    returning: Object.keys(m.returns).filter(seat => !m.returns[seat].bundle),
    planCount: m.planDeck.length, turnNumber: m.turnNumber, setupIndex: m.setupIndex,
    lastRoll: m.lastRoll, rolls: m.rolls, fog: m.fog, offer,
    legal: seatedHere ? legalMoves(m, id) : {}, activity: m.activity, winners: m.winners,
  };
}

export const hexSettlement = { start, move, view, simultaneous: true };
