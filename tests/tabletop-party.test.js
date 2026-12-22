import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';
import { seatDetails } from '../src/tabletop-games.js';

function setup(game, n = 4) {
  const room = createRoom('p0',{game,name:'P0'},0);
  for (let i=1;i<n;i++) updateRoom(room,'p'+i,{type:'join',name:'P'+i},1);
  updateRoom(room,'p0',{type:'start',selection:room.selection},10);
  const m = room.match;
  const key = id => room.players.find(p=>p.id===id).identity;
  const play = (id,type,data={},now=100) => updateRoom(room,key(id),{type,turn:m.turn,...data},now);
  const view = id => viewRoom(room,key(id),100).match;
  return { room,m,play,view,ids:room.players.map(p=>p.id) };
}

test('Chess enforces legal moves, spectators and checkmate',()=>{
  const {m,play,view,ids:[a,b,c]}=setup('chess');
  const move=(from,to)=>play(m.actor,'move',{from,to});
  assert.equal(view(a).moves.length,20);
  assert.equal(view(c).moves.length,0);
  assert.throws(()=>play(c,'resign'));
  assert.throws(()=>move('e2','e5'));
  move('f2','f3'); move('e7','e5'); move('g2','g4'); move('d8','h4');
  assert.deepEqual(m.winners,[b]);
  assert.equal(m.reason,'Checkmate');
});

test('Chess castling, promotion, en passant and repetition across requests',()=>{
  const {m,play,view,ids:[a]}=setup('chess');
  const move=(from,to)=>play(m.actor,'move',{from,to});
  move('e2','e4');move('a7','a6');move('e4','e5');move('d7','d5');move('e5','d6');
  assert.ok(!view(a).pieces.some(([sq])=>sq==='d5'));
  move('b7','b6');move('g1','f3');move('b6','b5');move('f1','e2');move('a6','a5');move('e1','g1');
  assert.ok(view(a).pieces.some(([sq,p])=>sq==='f1'&&p==='wr'));
  const t=setup('chess');
  t.m.fen='7k/P7/8/8/8/8/8/7K w - - 0 1';
  t.play(t.m.actor,'move',{from:'a7',to:'a8',promotion:'q'});
  assert.ok(t.view(t.ids[0]).pieces.some(([sq,p])=>sq==='a8'&&p==='wq'));
  const r=setup('chess');
  for(let i=0;i<2;i++) for(const [from,to] of [['g1','f3'],['g8','f6'],['f3','g1'],['f6','g8']]) r.play(r.m.actor,'move',{from,to});
  assert.equal(r.m.reason,'Threefold repetition');
});

test('Mafia masks roles and detective results, resolves doctor saves, discussion and voting',()=>{
  const {m,play,view,ids}=setup('mafia',5);
  const [bad,doc,detective,villager]=ids;
  m.roles=Object.fromEntries(ids.map((p,i)=>[p,['Mafia','Doctor','Detective','Town','Town'][i]]));
  assert.deepEqual(view(villager).reveals,{});
  const badges = [];
  for (const id of ids) seatDetails({ match:view(bad),game:'mafia' }, {id},
    { append: label => badges.push(label) }, (tag,text) => text);
  assert.deepEqual(badges,ids.map(()=>'Alive'));
  assert.throws(()=>play(villager,'vote',{target:bad}));
  play(bad,'vote',{target:villager});
  assert.throws(()=>play(bad,'vote',{target:doc}));
  play(doc,'vote',{target:villager});
  play(detective,'vote',{target:bad});
  assert.equal(m.phase,'day');
  assert.equal(m.alive.length,5);
  assert.deepEqual(view(villager).reports,{});
  assert.equal(view(detective).reports[bad],true);
  play(doc,'discuss',{text:'Who saw something?'});
  assert.equal(view(villager).chat.length,1);
  for (const p of ids) play(p,'vote',{target:p===bad?doc:bad});
  assert.equal(m.winningSide,'Town');
});

test('Echo Fleet keeps layouts and sonar private, rejects stale shots and finishes',()=>{
  const {m,play,view,ids:[a,b]}=setup('fleet',2);
  assert.equal(view(a).waters[b].ships.length,0);
  assert.throws(()=>play(a,'place',{cell:48,ship:0}));
  play(a,'shuffle');
  play(a,'ready'); play(b,'ready');
  play(a,'sonar',{target:b,cell:13});
  assert.equal(view(a).scans.length,1);
  assert.equal(view(b).scans.length,0);
  const miss=Array.from({length:49},(_,i)=>i).filter(i=>!m.ships[a].flat().includes(i));
  const shots=m.ships[b].flat();
  for (const cell of shots) {
    play(b,'fire',{target:a,cell:miss.pop()});
    if(cell!==shots[0]) assert.throws(()=>play(a,'fire',{target:b,cell:shots[0]}));
    play(a,'fire',{target:b,cell});
  }
  assert.deepEqual(m.winners,[a]);
});

test('Spoons simultaneous passes, countdown, first grab and elimination',()=>{
  const {m,play,view,ids:[a,b,c]}=setup('spoons',3);
  const card=m.hands[a][0];
  for(const p of m.order) play(p,'pass',{card:m.hands[p][0]});
  assert.ok(m.hands[b].includes(card));
  assert.ok(!view(b).hands && !view(b).passing);
  m.hands[a]=[1,14,27,40];
  play(a,'grab');
  assert.throws(()=>play(b,'grab'));
  play(b,'grab',{},m.raceAt);
  assert.ok(!m.active.includes(c));
  play(a,'sync',{},m.advanceAt);
  assert.throws(()=>play(c,'grab'));
  m.hands[b]=[1,14,27,40];
  play(b,'grab');
  assert.deepEqual(m.winners,[b]);
});

test('Ink Sprint hides the word, validates drawing rights, rotates artists and scores',()=>{
  const {m,play,view,ids:[a,b]}=setup('sketch',2);
  assert.equal(view(b).word,null);
  const line={points:[10,10,500,220],width:4,color:2};
  assert.throws(()=>play(b,'stroke',line));
  assert.throws(()=>play(a,'stroke',{...line,points:[99,-100]}));
  play(a,'stroke',line);
  assert.deepEqual(view(b).strokes,[line]);
  play(a,'undo');
  assert.equal(view(b).strokes.length,0);
  for(let i=0;i<4;i++) {
    const artist=m.actor;
    const other=artist===a?b:a;
    play(other,'guess',{text:m.word.toUpperCase()});
    if(i<3) play(a,'sync',{},m.advanceAt);
  }
  assert.equal(m.scores[a],6);
  assert.equal(m.scores[b],6);
  assert.equal(m.phase,'finished');
});

test('Conquest enforces borders and troop limits and keeps playing at 22 and wins at 32',()=>{
  const {m,play,ids:[a,b]}=setup('conquest',2);
  assert.equal(m.lands.length,42);
  assert.equal(atlas.length,6);
  const rim = territories.findIndex(t=>t.name==='Pacific Rim');
  assert.ok(connected(42,0,rim));
  m.lands.forEach((l,i)=>{l.owner=i<21?a:b;l.troops=2;});
  m.lands[0].troops=1;
  assert.throws(()=>play(a,'reinforce',{to:rim}));
  while(m.reserve) play(a,'reinforce',{to:6});
  assert.throws(()=>play(a,'march',{from:0,to:rim}));
  m.lands[0].troops=14;
  assert.throws(()=>play(a,'march',{from:0,to:20}));
  play(a,'march',{from:0,to:rim});
  assert.equal(m.lands[0].troops,1);
  assert.equal(m.lands[rim].owner,a);
  assert.equal(m.scores[a],22);
  assert.equal(m.phase,'play');
  m.lands.filter((_,i)=>i!==rim).forEach((l,i)=>l.owner=i<31?a:b);
  m.lands[rim].owner=b;
  m.lands[0].troops=20;
  play(a,'march',{from:0,to:rim});
  assert.deepEqual(m.winners,[a]);
});
import { atlas, connected, territories } from '../supabase/functions/tablewild-tabletop/world-map.js';

for (const n of [2,3,4,6,8]) test('Conquest round limit with '+n+' players',()=>{
  const {m,play}=setup('conquest',n);
  const best = Math.max(...Object.values(m.scores));
  assert.equal(best,Math.ceil(42/n));
  for(let i=0;i<10*n;i++) play(m.actor,'end');
  assert.equal(m.round,10);
  assert.deepEqual(m.winners,m.order.filter(id=>m.scores[id]===best));
});
