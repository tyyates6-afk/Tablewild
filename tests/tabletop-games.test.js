import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, updateRoom, viewRoom } from '../supabase/functions/tablewild-tabletop/room.js';
import { bestHand, compare, settle } from '../supabase/functions/tablewild-tabletop/poker-hands.js';
import { holdem } from '../supabase/functions/tablewild-tabletop/holdem.js';
import { games } from '../supabase/functions/tablewild-tabletop/catalog.js';
import { value } from '../supabase/functions/tablewild-tabletop/blackjack.js';
import { wildlingColor } from '../supabase/functions/tablewild-tabletop/wildling-data.js';

function table(game, n = 3) {
  const room = createRoom('p0', { game, name: 'Player 0' }, 0);
  for (let i = 1; i < n; i++) updateRoom(room, 'p' + i, { type: 'join', name: 'Player ' + i }, 0);
  updateRoom(room, 'p0', { type: 'start', selection: room.selection }, 0);
  return room;
}

function act(room, type, data = {}) {
  const { turn, actor } = room.match;
  const seat = room.players.find(p => p.id === actor);
  updateRoom(room, seat.identity, { turn, type, ...data }, 100);
}
const sum = o => Object.values(o).reduce((a,b) => a + b, 0);

test('all games use the same seats and invalidate earlier actions', () => {
  assert.equal(games.find(g => g.id === 'blanks').title, 'Cards Against People');
  const room = table('blanks', 4);
  const seats = structuredClone(room.players);
  for (const { id: game } of games) {
    const turn = room.match.turn;
    const action = { type: 'switch', game, selection: room.selection };
    assert.throws(() => updateRoom(room, 'p1', action, 0));
    updateRoom(room, 'p0', action, 0);
    assert.equal(room.match, null);
    updateRoom(room, 'p0', { type: 'start', selection: room.selection }, 0);
    assert.deepEqual(room.players, seats);
    const size = games.find(g => g.id === game).hand;
    if (size) assert.equal(room.match.hands[seats[0].id].length, size);
    else assert.ok(viewRoom(room, 'p0', 0).match);
    assert.throws(() => updateRoom(room, 'p0', { type: 'play', turn }, 0));
  }
});

test('21 counts aces, hides the dealer card, splits pairs and settles doubles', () => {
  assert.equal(value([12,25,7]), 21);
  assert.equal(value([12,25,7,10]), 21);
  const r = table('blackjack', 1);
  const m = r.match, id = r.players[0].id;
  Object.assign(m, { dealer: [12,4], actor: id, phase: 'play', index: 0, advanceAt: null });
  m.scores[id] = 90;
  m.hands[id] = [{ cards: [6,19], bet: 10 }];
  m.cards.stock = [11, 8, 1];
  const hidden = viewRoom(r,'p0',0).match;
  assert.equal(hidden.dealer.length,1);
  assert.equal(hidden.total,11);
  act(r,'split');
  assert.throws(() => act(r,'split'));
  act(r,'double');
  act(r,'stand');
  assert.equal(m.scores[id],130);
  assert.equal(m.dealer.length,2);
  assert.equal(m.phase,'result');
  assert.equal(viewRoom(r,'p0',0).match.results[id],30);
});

test('21 pays an initial blackjack at 3 to 2 and a push returns the stake', () => {
  const r = table('blackjack',2);
  const m = r.match, [a,b] = m.order;
  Object.assign(m,{ dealer:[9,6], phase:'play', actor:b, index:0, advanceAt:null });
  m.scores = { [a]:90, [b]:90 };
  m.hands = { [a]:[{ cards:[12,8], bet:10 }], [b]:[{ cards:[7,20], bet:10 }] };
  act(r,'stand');
  assert.equal(m.scores[a],115);
  assert.equal(m.scores[b],100);
});

test('21 completes ten hands for a full table', () => {
  const r = table('blackjack', 8);
  const m = r.match;
  for (let i=0; i<10; i++) {
    assert.equal(m.round,i+1);
    while (m.phase === 'play') {
      const seat = r.players.find(p => p.id === m.actor);
      const v = viewRoom(r,seat.identity,0).match;
      assert.equal(v.hand.length,1);
      assert.equal(v.dealer.length,1);
      assert.ok(!v.hands && !v.cards);
      act(r,'stand');
    }
    if (i < 9) updateRoom(r,'p0',{type:'sync'},m.advanceAt);
  }
  assert.equal(m.phase,'finished');
  assert.ok(viewRoom(r,'p0',0).match.winners.length);
});

test('LIER waits on the last card, rejects stale claims and reveals only challenged cards', () => {
  const r = table('lier');
  const m = r.match, [a,b,c] = m.order;
  assert.equal(Object.values(m.hands).flat().length,52);
  m.hands = { [a]: [0], [b]: [12], [c]: [1] };
  assert.throws(() => act(r,'claim-rank',{ cards: [0,0] }));
  assert.throws(() => act(r,'claim-rank',{ cards: [1] }));
  act(r,'claim-rank',{ cards: [0] });
  const v = viewRoom(r,'p1',100).match;
  assert.equal(v.rank,'A');
  assert.deepEqual(v.claim,{ id:a, count:1 });
  assert.equal(v.winner,null);
  assert.throws(() => updateRoom(r,'p0',{type:'challenge',turn:v.turn},110));
  updateRoom(r,'p1',{type:'pass',turn:v.turn},111);
  assert.throws(() => updateRoom(r,'p1',{type:'challenge',turn:v.turn},112));
  updateRoom(r,'p2',{type:'challenge',turn:v.turn},113);
  assert.deepEqual(m.hands[a],[0]);
  assert.equal(m.verdict.bluff,true);
  assert.equal(m.actor,b);
  assert.throws(() => updateRoom(r,'p1',{type:'pass',turn:v.turn},120));
  act(r,'claim-rank',{cards:[12]});
  updateRoom(r,'p2',{type:'sync'},m.advanceAt);
  assert.equal(m.winner,b);
});

test('LIER collects the full pile on a wrong challenge and cycles king to ace', () => {
  const r = table('lier');
  const m = r.match, [a,b,c] = m.order;
  m.round = 13;
  m.hands = { [a]: [11,0], [b]: [1], [c]: [3] };
  m.pile = [5,6];
  act(r,'claim-rank',{cards:[11]});
  updateRoom(r,'p2',{type:'challenge',turn:m.turn},101);
  assert.equal(m.verdict.bluff,false);
  assert.equal(m.hands[c].length,4);
  assert.equal(viewRoom(r,'p1',200).match.rank,'A');
});

test('Market Dominance hides sealed bids, enforces budgets and awards ties in seat order', t => {
  t.mock.method(crypto, 'getRandomValues', buffer => buffer.fill(0));
  const r = table('market');
  const m = r.match, [a,b] = m.order;
  act(r,'travel');
  assert.equal(m.stage, 'sale');
  const lot = m.lots[m.positions[a]];
  act(r,'auction');
  const bid = amount => ({ type:'bid', amount, turn:m.turn });
  assert.throws(() => updateRoom(r,'p2',bid(999),110));
  updateRoom(r,'p1',bid(123),111);
  assert.throws(() => updateRoom(r,'p1',bid(100),112));
  const v = viewRoom(r,'p2',120).match;
  assert.equal(v.bid,null);
  assert.ok(!v.bids);
  assert.equal(v.submitted,1);
  updateRoom(r,'p2',bid(123),120);
  updateRoom(r,'p0',{type:'sync'},m.advanceAt);
  assert.equal(lot.owner,b);
  assert.equal(m.scores[b],180-123+25);
  assert.equal(m.actor,b);
});

test('Market rents, takeovers, upgrades, departures and eight-round final valuations', t => {
  t.mock.method(crypto, 'getRandomValues', buffer => buffer.fill(0));
  const r = table('market');
  const m = r.match, [a,b] = m.order;
  assert.equal(m.lots.length,40);
  for (const [kind,count] of [['corner',4],['property',22],['rail',4],['utility',2]]) {
    assert.equal(m.lots.filter(lot=>lot.kind === kind).length,count);
  }
  m.positions[a] = 39;
  m.lots[1].owner = m.lots[4].owner = b;
  act(r,'travel');
  assert.equal(m.positions[a], 1);
  assert.equal(m.scores[a], 185);
  act(r,'offer',{amount:80});
  assert.throws(() => act(r,'accept'));
  updateRoom(r,'p1',{type:'accept',turn:m.turn},101);
  assert.equal(m.lots[1].owner,a);
  assert.equal(m.scores[a],105);
  m.positions[b] = 2;
  m.lots[4].level = 4;
  const before = m.scores[b];
  act(r,'travel');
  assert.equal(m.stage, 'develop');
  act(r,'upgrade');
  assert.equal(m.lots[4].level,5);
  assert.equal(m.scores[b],before-35);
  m.positions[m.actor] = 5;
  act(r,'travel');
  assert.equal(m.stage, 'sale');
  act(r,'auction');
  updateRoom(r,'p2',{type:'bid',amount:40,turn:m.turn},102);
  updateRoom(r,'p2',{type:'leave'},103);
  assert.deepEqual(m.bids,{});
  updateRoom(r,'p1',{type:'sync'},m.advanceAt);
  while (m.phase !== 'finished') {
    act(r,'travel');
    if (m.stage === 'sale') {
      act(r,'auction');
      updateRoom(r,'p0',{type:'sync'},m.advanceAt);
    } else act(r,'end');
  }
  assert.equal(m.round,8);
  const v = viewRoom(r,'p0',0).match;
  assert.ok(v.winners.includes(b));
  assert.equal(v.wealth[b],m.scores[b]+m.lots[4].price+125);
});

test('Crazy Eights keeps standard cards and the host controls Color Clash', () => {
  assert.equal(games.filter(g => ['relay','eights'].includes(g.id)).length,1);
  for (const powerups of [false,true]) {
    const r = table('eights');
    const settings = { type:'switch', selection:r.selection, game:'eights', powerups };
    assert.throws(() => updateRoom(r,'p1',settings,1));
    updateRoom(r,'p0',settings,1);
    updateRoom(r,'p0',{type:'start',selection:r.selection},2);
    const m = r.match;
    const [a,b,c] = m.order;
    assert.equal(m.powerups,powerups);
    if (powerups) {
      assert.equal(m.colorDeck,true);
      const ids = [m.top,...m.cards.stock,...Object.values(m.hands).flat()];
      assert.equal(new Set(ids).size,108);
      assert.ok(ids.every(id => id >= 52));
      assert.equal(m.hands[a].length,7);
      assert.deepEqual(viewRoom(r,'p0',2).match.hand.map(c=>c.color).filter(c=>!c),[]);
      continue;
    }
    assert.equal(m.colorDeck,false);
    m.hands[a]=[0,6,9,10];
    m.top=1;
    m.suit='♣';
    assert.throws(() => act(r,'draw'));
    assert.throws(() => act(r,'play',{card:6,suit:'invalid'}));
    act(r,'play',{card:0});
    assert.equal(m.hands[b].length,5);
    m.actor=a;
    act(r,'play',{card:9});
    assert.equal(m.actor,b);
    m.actor=a;
    act(r,'play',{card:10});
    assert.equal(m.direction,1);
    m.actor=a;
    act(r,'play',{card:6,suit:'♥'});
    assert.equal(m.suit,'♥');
    assert.deepEqual(m.winners,[a]);
  }
});

test('Color Clash validates color and applies skip, reverse and draw penalties', () => {
  const r = table('eights');
  updateRoom(r,'p0',{type:'switch',selection:r.selection,game:'eights',powerups:true},1);
  updateRoom(r,'p0',{type:'start',selection:r.selection},2);
  const m = r.match, [a,b,c] = m.order;
  // Stable IDs are dealt from the red group, followed by three other colors and wilds.
  m.top = 52;
  m.suit = 'red';
  m.hands[a] = [71,73,75,152,156,90];
  assert.throws(() => act(r,'play',{card:156,suit:'green'}));
  assert.throws(() => act(r,'play',{card:152,suit:'invalid'}));
  act(r,'play',{card:71});
  assert.equal(m.actor,c);
  m.actor = a;
  act(r,'play',{card:73});
  assert.equal(m.actor,c);
  assert.equal(m.direction,-1);
  m.actor = a;
  act(r,'play',{card:75});
  assert.equal(m.hands[c].length,9);
  assert.equal(m.actor,b);
  m.actor = a;
  act(r,'play',{card:152,suit:'blue'});
  assert.equal(m.suit,'blue');
  m.actor = a;
  act(r,'play',{card:156,suit:'yellow'});
  assert.equal(m.suit,'yellow');
  assert.equal(m.hands[c].length,13);
  assert.equal(m.actor,b);
});

test('best five of seven handles wheel, full houses, flush kickers and playing the board', () => {
  const hand = text => bestHand(text.split(' ').map(c => '23456789TJQKA'.indexOf(c[0]) + 13 * 'cdhs'.indexOf(c[1]))).score;
  assert.deepEqual(hand('Ac 2h 3s 4d 5c 3c 5d'), [4,5]);
  assert.deepEqual(hand('Ac Ah Ad Ks Kc Kd 4d'), [6,14,13]);
  assert.deepEqual(hand('7d 7h 7s 7c Kd 3s 3h'), [7,7,13]);
  assert.deepEqual(hand('Ac 2c 3c 4c 5c Ah Ad'), [8,5]);
  assert.deepEqual(hand('Ad Ah 3s 4s 5s 3d 5c'), [2,14,5,4]);
  assert.equal(compare(hand('Tc Jc Qc Kc Ac 9d 9c'), hand('Tc Jc Qc Kc Ac Ad As')), 0);
  assert.ok(compare(hand('Ac Kc 9c 8c 4c 2h 2d'), hand('Ac Kc 9c 8c 3c 2h 2d')) > 0);
});

test('folded chips, distinct side pots, odd splits and uncalled bets', () => {
  assert.deepEqual(settle(['a','b','c','d'], { a: 5, b: 10, c: 16, d: 10 },
    { a: { score: [8] }, b: { score: [4] }, c: { score: [4] } }), [
    { id: 'a', chips: 20 }, { id: 'b', chips: 8 }, { id: 'c', chips: 7 }, { id: 'c', chips: 6, refund: true },
  ]);
});

test('heads up blinds, four betting streets, showdown and rotating button', () => {
  const room = table('holdem', 2);
  const [a,b] = room.players.map(p => p.id);
  const m = room.match;
  assert.equal(m.dealer, a);
  assert.equal(m.actor, a);
  assert.equal(m.bets[a], 5);
  assert.equal(m.bets[b], 10);
  assert.throws(() => act(room, 'raise', { to: 19 }));
  assert.throws(() => act(room, 'raise', { to: 1001 }));
  assert.throws(() => act(room, 'raise', { to: 45.5 }));
  act(room, 'raise', { to: 35 });
  assert.equal(viewRoom(room, 'p1', 0).match.options.min, 60);
  act(room, 'call');
  for (const n of [3,4,5]) {
    assert.equal(m.actor,b);
    assert.equal(m.board.length,n);
    act(room, 'call');
    act(room, 'call');
  }
  assert.equal(m.phase,'result');
  assert.equal(sum(m.scores), 2000);
  assert.equal(sum(m.payouts), 70);
  assert.equal(Object.keys(m.reveals).length, 2);
  updateRoom(room, 'p0', { type: 'sync' }, m.advanceAt);
  assert.equal(m.dealer,b);
  assert.equal(m.actor,b);
  act(room, 'fold');
  assert.deepEqual(m.reveals, {});
  assert.equal(sum(m.scores), 2000);
});

test('short all-in does not reopen raises, private cards stay hidden and runout conserves chips', () => {
  const room = table('holdem');
  const [a,b,c] = room.players.map(p => p.id);
  const m = room.match;
  m.scores = { [a]: 250, [b]: 100, [c]: 30 };
  m.dealer = c;
  holdem.next(m, room.players);
  act(room, 'raise', { to: 25 });
  act(room, 'call');
  act(room, 'raise', { to: 30 });
  assert.equal(viewRoom(room, 'p0', 0).match.options.raise, false);
  assert.throws(() => act(room, 'raise', { to: 50 }));
  act(room, 'call');
  act(room, 'call');
  act(room, 'raise', { to: 70 });
  const v = viewRoom(room, 'p0', 0).match;
  assert.ok(!v.hands && !v.cards && v.hand.length === 2);
  assert.deepEqual(v.reveals, {});
  act(room, 'call');
  assert.equal(m.board.length, 5);
  assert.equal(sum(m.payouts), 230);
  assert.equal(sum(m.scores), 380);
});

test('folding hides cards at showdown, leaving refunds outstanding bets and late seats join next hand', () => {
  const room = table('holdem');
  const m = room.match;
  const folded = m.actor;
  act(room, 'fold');
  updateRoom(room, 'late', { type: 'join', name: 'Late' }, 1);
  assert.deepEqual(viewRoom(room,'late',1).match.hand, []);
  while (m.phase === 'play') act(room, 'call');
  assert.equal(Object.keys(m.reveals).length, 2);
  assert.ok(!m.reveals[folded]);
  updateRoom(room, 'late', { type: 'sync' }, m.advanceAt);
  assert.equal(viewRoom(room,'late',1).match.hand.length, 2);
  const before = sum(m.scores) + sum(m.paid);
  act(room, 'raise', { to: 400 });
  updateRoom(room, 'late', { type: 'leave' }, 100);
  assert.equal(sum(room.match.scores) + sum(room.match.paid), before - 1000);
});

test('Market uses both authoritative dice, wraps and rejects stale or early decisions', t => {
  const r=table('market',2);
  const m=r.match, [a,b]=m.order;
  t.mock.method(crypto,'getRandomValues',buffer=>{buffer.set([0,0xffffffff]);return buffer;});
  const turn=m.turn;
  assert.throws(()=>act(r,'buy'));
  assert.throws(()=>act(r,'decline'));
  assert.throws(()=>updateRoom(r,'p1',{type:'travel',turn},101));
  m.positions[a]=35;
  act(r,'travel',{steps:1,dice:[6,6]});
  assert.equal(m.positions[a],2);
  const view=key=>viewRoom(r,key,102).match;
  const seat = r.players.find(player => player.id === a);
  assert.deepEqual(view('p0').rolls, [{ id: 1, player: a, dice: [1, 6], color: wildlingColor(seat), name: seat.name }]);
  assert.deepEqual(view('p1').rolls,view('p0').rolls);
  assert.ok(!('routes' in view('p1')));
  assert.throws(()=>updateRoom(r,'p0',{type:'travel',turn},103));
  act(r,'buy');
  assert.equal(m.lots[2].owner,a);
  act(r,'travel');
  act(r,'decline');
  assert.equal(m.lots[7].owner,null);
  assert.equal(m.actor,a);
  m.positions[a]=3;
  act(r,'travel');
  assert.equal(m.stage,'stop');
  assert.throws(()=>act(r,'buy'));
  assert.throws(()=>act(r,'decline'));
  assert.equal(m.positions[b],7);
});
