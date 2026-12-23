import assert from 'node:assert/strict';
import test from 'node:test';
import { shuffled } from '../supabase/functions/tablewild-tabletop/deck.js';
import { hexSettlement as engine } from '../supabase/functions/tablewild-tabletop/hex-settlement.js';
import { costs, createIsland, goal, supplyKeys, planCounts, pieceLimits } from '../supabase/functions/tablewild-tabletop/hex-island.js';
const ids=['a','b','c','d','spectator'];
function make(n=3){
  const room={players:ids.slice(0,n).map(id=>({id}))};engine.start(room);return room.match;
}
const view=(m,id=m.actor)=>engine.view(m,id);
const move=(m,type,data={},id=m.actor)=>engine.move(m,id,{type,...data});
function setup(m){
  for(const id of m.setup){
    assert.equal(m.actor,id);
    const vertex=view(m).legal.camp[0];
    move(m,'camp',{vertex});move(m,'route',{edge:view(m).legal.route[0]});
  }
  assert.equal(m.stage,'roll');return m;
}
function add(m,id,bundle){
  for(const [k,n] of Object.entries(bundle)){assert.ok(m.bank[k]>=n);m.bank[k]-=n;m.resources[id][k]+=n;}
}
function conserved(m){
  for(const k of supplyKeys)assert.equal(m.bank[k]+m.order.reduce((n,id)=>n+m.resources[id][k],0),19);
}
function fixed(t,a,b){
  const fn=crypto.getRandomValues.bind(crypto);
  t.mock.method(crypto,'getRandomValues',buf=>buf.length===2? (buf.set([a,b].map(n=>Math.floor((n-.5)*2**32/6))),buf):fn(buf));
}
test('standard board: 19 hexes, 18 tokens, nine harbours, nonadjacent red numbers',()=>{
 for(let i=0;i<80;i++){
  const {tiles,edges,ports}=createIsland(shuffled), lands=Object.values(tiles);
  assert.equal(lands.length,19);
  assert.equal(lands.filter(x=>x.supply==='desert'&&x.number===null).length,1);
  assert.deepEqual(lands.filter(x=>x.number!=null).map(x=>x.number).sort((a,b)=>a-b),[2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12]);
  for(const [k,n] of Object.entries({timber:4,brick:3,wool:4,grain:4,stone:3}))assert.equal(lands.filter(x=>x.supply===k).length,n);
  assert.equal(Object.keys(ports).length,18);
  assert.equal(Object.values(ports).filter(x=>x==='generic').length,8);
  for(const edge of Object.values(edges))assert.ok(edge.tiles.length!==2||!edge.tiles.every(id=>[6,8].includes(tiles[id].number)));
 }
});
test('setup, hidden information, standard cards and finite bank',()=>{
 assert.throws(()=>make(2),/three/);
 const m=make(5);assert.deepEqual(m.order,ids.slice(0,4));assert.equal(m.planDeck.length,25);
 for(const [k,n] of Object.entries(planCounts))assert.equal(m.planDeck.filter(x=>x.kind===k).length,n);
 const v=view(m).legal.camp[0];move(m,'camp',{vertex:v});
 assert.throws(()=>move(m,'route',{edge:Object.keys(m.island.edges).find(e=>!view(m).legal.route.includes(e))}),/beside/);
 move(m,'route',{edge:view(m).legal.route[0]});
 const near=m.island.vertices[v].edges.map(e=>m.island.edges[e]).map(e=>e.a===v?e.b:e.a);
 assert.ok(near.every(n=>!view(m).legal.camp.includes(n)));
 const fresh=setup(make());for(const id of fresh.order){assert.equal(fresh.scores[id],2);assert.equal(Object.values(fresh.routes).filter(x=>x===id).length,2);}
 assert.equal(view(fresh,'spectator').stock,null);assert.deepEqual(view(fresh,'spectator').hand,[]);
 conserved(fresh);
});
test('production on a normal roll, no stipend, finite bank',t=>{
 const m=setup(make()),tile=Object.values(m.island.tiles).find(tile=>tile.number===8);fixed(t,4,4);
 const before=Object.fromEntries(m.order.map(id=>[id,{...m.resources[id]}]));
 move(m,'roll');assert.equal(m.stage,'action');
 for(const id of m.order)for(const k of supplyKeys){
   const demand=Object.values(m.island.tiles).filter(t=>t.number===8&&t.supply===k&&t.id!==m.fog).reduce((n,t)=>n+t.vertices.reduce((sum,v)=>sum+(m.buildings[v]?.owner===id?m.buildings[v].level:0),0),0);
   assert.equal(m.resources[id][k],before[id][k]+demand);
 }
 conserved(m);
});
test('seven discards floor(half), moves robber, steals without creating resources',t=>{
 const m=setup(make());
 const n=8-Object.values(m.resources.b).reduce((a,b)=>a+b,0);add(m,'b',{timber:n});
 fixed(t,3,4);move(m,'roll');assert.equal(m.stage,'return');assert.equal(m.returns.b.count,4);
 const bundle={};let remaining=4;for(const k of supplyKeys){bundle[k]=Math.min(remaining,m.resources.b[k]);remaining-=bundle[k];}
 move(m,'return',{bundle},'b');assert.equal(m.stage,'fog');
 const tile=Object.values(m.island.tiles).find(t=>t.id!==m.fog&&t.vertices.some(v=>m.buildings[v]?.owner==='b'));
 move(m,'fog',{tile:tile.id});assert.ok(m.victims.includes('b'));const nBefore=Object.values(m.resources.b).reduce((a,b)=>a+b,0);
 move(m,'steal',{target:'b'});assert.equal(Object.values(m.resources.b).reduce((a,b)=>a+b,0),nBefore-1);assert.equal(m.stage,'action');
 conserved(m);
});
test('ports, building costs, bank conservation, private points',()=>{
 const m=setup(make());m.stage='action';
 const expected=view(m).rates;
 assert.ok(Object.values(expected).every(n=>[2,3,4].includes(n)));
 const give='timber',need=expected[give];add(m,'a',{timber:need});
 const before=m.resources.a.wool;move(m,'depot',{give,want:'wool'});assert.equal(m.resources.a.wool,before+1);
 add(m,'a',costs.route);const road=view(m).legal.route[0];move(m,'route',{edge:road});assert.equal(m.routes[road],'a');
 add(m,'a',costs.lodge);const v=view(m).legal.lodge[0];move(m,'lodge',{vertex:v});assert.equal(m.buildings[v].level,2);assert.equal(m.scores.a,3);
 m.hands.a.push({kind:'archive',id:'test-vp',bought:m.turnNumber});assert.equal(view(m,'a').scores.a,4);assert.equal(view(m,'b').scores.a,3);
 conserved(m);assert.equal(goal,10);assert.equal(pieceLimits.route,15);
});
test('development actions, private cards and free connected routes',()=>{
 const m=setup(make());m.stage='action';
 const plan=(kind)=>{m.playedPlan=false;m.hands.a.push({kind,id:kind,bought:0});};
 plan('stores');const before=m.resources.a.grain;move(m,'play-plan',{plan:'stores',supplies:['grain','grain']});assert.equal(m.resources.a.grain,before+2);
 plan('monopoly');add(m,'b',{wool:2});const w=m.resources.a.wool+m.resources.b.wool+m.resources.c.wool;move(m,'play-plan',{plan:'monopoly',supply:'wool'});assert.equal(m.resources.a.wool,w);assert.equal(m.resources.b.wool,0);
 plan('survey');const roadCount=Object.values(m.routes).filter(x=>x==='a').length;move(m,'play-plan',{plan:'survey'});assert.equal(m.stage,'free-roads');move(m,'free-route',{edge:view(m).legal.freeRoute[0]});if(m.stage==='free-roads')move(m,'free-route',{edge:view(m).legal.freeRoute[0]});assert.ok(Object.values(m.routes).filter(x=>x==='a').length>roadCount);
 m.stage='roll';plan('knight');move(m,'play-plan',{plan:'knight'});assert.equal(m.stage,'fog');assert.equal(m.knights.a,1);assert.equal(m.resume,'roll');
 conserved(m);
});
test('ten points win on active turn, not a hidden point on another turn',()=>{
 const m=setup(make());m.stage='action';for(let i=0;i<8;i++)m.hands.b.push({kind:'archive',id:'v'+i,bought:0});
 assert.equal(m.phase,'play');move(m,'end');assert.equal(m.phase,'finished');assert.deepEqual(m.winners,['b']);
});
