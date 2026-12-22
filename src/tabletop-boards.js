const pieces = { k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟' };
const names = { k:'king',q:'queen',r:'rook',b:'bishop',n:'knight',p:'pawn' };
function result(m, player) {
  return m.winners.length ? m.winners.map(id => player(id).name).join(' & ') + (m.winners.length > 1 ? ' tie!' : ' wins!') : 'Draw';
}

export function chess({ match: m, me }, { $, node, request, player, button }) {
  const board = node('div','','chessboard');
  const position = new Map(m.pieces);
  const reversed = me === m.order[1];
  const moves = m.moves;
  let start;
  function select(square) {
    const options = moves.filter(([from,to]) => from === start && to === square);
    if (options.length) {
      const play = promotion => request({ type:'move', from:start, to:square, promotion });
      if (options.length === 1) return play();
      const dialog = $('play-card');
      dialog.replaceChildren(node('h2','Promote pawn'));
      for (const [,,kind] of options) dialog.append(button(node,names[kind],() => {
        dialog.close();
        play(kind);
      }));
      dialog.showModal();
      return;
    }
    start = square === start ? null : square;
    for (const cell of board.children) {
      cell.classList.toggle('selected',cell.dataset.square === start);
      cell.classList.toggle('legal',moves.some(([from,to]) => from === start && to === cell.dataset.square));
    }
  }
  for (let i=0; i<64; i++) {
    const index = reversed ? 63-i : i;
    const square = 'abcdefgh'[index%8] + (8-Math.floor(index/8));
    const code = position.get(square);
    const cell = button(node,'',() => select(square));
    cell.dataset.square = square;
    cell.disabled = me !== m.actor;
    cell.classList.toggle('dark',(index%8 + Math.floor(index/8))%2 === 1);
    if (m.previous?.includes(square)) cell.classList.add('previous');
    if (code) cell.append(node('span', pieces[code[1]],code[0] === 'w' ? 'white' : 'black'));
    cell.setAttribute('aria-label', square + (code ? ' ' + (code[0] === 'w' ? 'white ' : 'black ') + names[code[1]] : ''));
    if (i%8 === 0) cell.append(node('small',square[1],'rank'));
    if (i>=56) cell.append(node('small',square[0],'file'));
    board.append(cell);
  }
  $('center').append(board,node('p',m.history.join('  '),'history'));
  $('status').textContent = m.winners ? m.reason + ' · ' + result(m,player)
    : (m.check ? 'Check · ' : '') + (m.actor === me ? 'Your move' : player(m.actor).name + ' to move');
  if (!m.winners && m.order.includes(me)) $('answers').append(button(node,'Resign',() => {
    if (confirm('Resign this game?')) request({ type:'resign' });
  }));
}

const coord = i => 'ABCDEFG'[i%7] + (Math.floor(i/7)+1);
export function fleet({ match:m, me }, { $, node, request, player, button }) {
  const mine = m.waters[me];
  const setup = m.phase === 'setup';
  const arranging = mine && setup && !m.ready.includes(me);
  const targets = m.order.filter(id => id !== me && (m.waters[id].remaining || m.winners));
  let target = targets[0], sonar = false, vertical = false, ship = 0;
  const controls = node('div','','board-options');
  const panels = node('div','','waters');
  const status = $('status');
  function water(id, own) {
    const w = m.waters[id];
    const label = node('section','');
    label.append(node('strong',own ? 'Your fleet' : player(id).name));
    const grid = node('div','','sea');
    for (let i=0;i<49;i++) {
      const here = w.ships.findIndex(s => s.includes(i));
      const shot = w.shots.find(s => s.cell === i);
      const cell = button(node,shot ? (shot.hit ? '✹' : '·') : here >= 0 ? String(here+1) : '',() => {
        if (own) request({type:'place',ship,vertical,cell:i});
        else request({type:sonar?'sonar':'fire',target:id,cell:i});
      });
      cell.disabled = own ? !arranging : me !== m.actor || (!!shot && !sonar);
      cell.setAttribute('aria-label',coord(i) + (shot ? shot.hit ? ' hit' : ' miss' : ''));
      cell.title = coord(i);
      if (here >= 0) cell.classList.add('hull');
      if (shot) cell.classList.add(shot.hit ? 'hit':'miss');
      if (i<7 || i%7===0) cell.append(node('small',(i<7?'ABCDEFG'[i]:'') + (i%7===0 ? Math.floor(i/7)+1 : '')));
      grid.append(cell);
    }
    label.append(grid);
    return label;
  }
  function draw() {
    panels.replaceChildren();
    controls.replaceChildren();
    if (arranging) {
      const choose = node('select','');
      choose.setAttribute('aria-label','Ship to move');
      [3,2,2].forEach((len,i) => choose.add(new Option('Ship '+(i+1)+' · '+len+' cells',i)));
      choose.value = ship;
      choose.onchange = () => { ship = Number(choose.value); };
      controls.append(choose,button(node,vertical?'Vertical ↓':'Horizontal →',() => { vertical = !vertical; draw(); }));
    }
    if (!setup && targets.length) {
      if (targets.length > 1) {
        const opponent = node('select','');
        opponent.setAttribute('aria-label','Target fleet');
        for (const id of targets) opponent.add(new Option(player(id).name,id));
        opponent.value = target;
        opponent.onchange = () => { target = opponent.value; draw(); };
        controls.append(opponent);
      }
      if (m.actor === me && m.scans.length < 2) controls.append(button(node,sonar?'Sonar active · Switch to fire':'Use sonar ('+(2-m.scans.length)+')',() => {
        sonar = !sonar;
        draw();
      },sonar));
      panels.append(water(target,false));
    }
    if (mine) panels.append(water(me,true));
    status.textContent = m.winners ? result(m,player) : setup ? arranging ? 'Tap the first square for the selected ship or lock this layout.' : 'Waiting for fleets to lock'
      : m.actor === me ? sonar ? 'Tap to scan a 3 × 3 area instead of firing' : 'Tap a rival square to fire' : player(m.actor).name + ' to fire';
  }
  $('center').append(controls,panels);
  for (const scan of m.scans) $('center').append(node('p',player(scan.target).name+' · '+coord(scan.cell)+' · '+scan.count+' hull squares nearby'));
  if (arranging) $('answers').append(button(node,'Shuffle',()=>request({type:'shuffle'})),button(node,'Lock fleet',()=>request({type:'ready'}),true));
  draw();
}

// Shared, irregular borders connect adjacent realms on the six-by-four map.
function terrainMap(lands) {
  const icons = {
    peaks: 'M-34 14 -17 -9 -8 0 2 -20 16 1 23 -6 35 14 Z M-7 -4 0 -1 4 -6 10 -3',
    forest: 'M-32 12 -22 -9 -12 12 Z M-15 11 0 -20 15 11 Z M11 13 22 -10 33 13 Z M0 11V17',
    keep: 'M-25 16V-6H-18V0H-12V-6H-7V-13L0 -22 7 -13V-6H12V0H18V-6H25V16H5V7Q0 1 -5 7V16Z M-7 -13H7 M0 -10V-4',
    marsh: 'M-33 0 Q-25 -9 -17 0 T-1 0 15 0 31 0 M-25 11 Q-17 2 -9 11 T7 11 23 11 M-14 -10Q-5 -19 4 -10T22 -10',
  };
  const point = (x,y) => [x*120+(x===0||x===6?0:9*Math.sin(x*23+y*11)),
    y*122+(y===0||y===4?0:9*Math.cos(x*7+y*13))];
  const edge = (x,y,dx,dy) => {
    const a=point(x,y), b=point(x+dx,y+dy);
    return Array.from({length:9},(_,i)=>{
      const k = i===0||i===8 ? 0 : 4*Math.sin(i*3+x*17+y*7);
      return [a[0]+(b[0]-a[0])*i/8+dy*k,a[1]+(b[1]-a[1])*i/8+dx*k].map(Math.round).join(',');
    });
  };
  let svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 488" preserveAspectRatio="none">';
  lands.forEach(({terrain},i)=>{
    const x=i%6,y=Math.floor(i/6);
    const border = [...edge(x,y,1,0), ...edge(x+1,y,0,1), ...edge(x,y+1,1,0).reverse(), ...edge(x,y,0,1).reverse()];
    const color = {forest:'#cdd19a',peaks:'#dac39d',keep:'#f1d599',marsh:'#a6c5b7'}[terrain];
    svg += '<polygon stroke="#755937" stroke-width="2" fill="'+color+'" points="'+border.join(' ')+'"/>';
    svg += '<path transform="translate('+(x*120+60)+' '+(y*122+31)+')" stroke="#533719" stroke-width="3" fill="#8e623f50" d="'+icons[terrain]+'"/>';
  });
  return 'data:image/svg+xml,'+encodeURIComponent(svg+'</svg>');
}

export function conquest({ match:m, me }, { $, node, request, player, button }) {
  const map = node('div','','province-map');
  const status = $('status');
  const index = id => m.order.indexOf(id)+1;
  const adjacent = (a,b) => Math.abs(a%6-b%6)+Math.abs(Math.floor(a/6)-Math.floor(b/6)) === 1;
  let from = null;
  function pick(i) {
    if (m.reserve) return request({type:'reinforce',to:i});
    if (from != null && adjacent(from,i)) return request({type:'march',from,to:i});
    from = from === i ? null : i;
    paint();
  }
  function paint() {
    map.replaceChildren();
    m.lands.forEach(({owner,troops},i) => {
      const reach = from != null && adjacent(from,i);
      const cell = button(node,'',() => pick(i));
      cell.className = 'province faction-'+index(owner);
      cell.classList.toggle('selected',i === from);
      cell.classList.toggle('legal',reach);
      cell.disabled = me !== m.actor || (!reach && (owner !== me || (!m.reserve && troops < 2)));
      cell.append(node('span',m.lands[i].name),node('small','#'+index(owner)),node('b',troops));
      cell.setAttribute('aria-label',player(owner).name+', '+troops+' troops at '+m.lands[i].name);
      cell.title = m.lands[i].name+' · '+m.lands[i].terrain;
      map.append(cell);
    });
    status.textContent = m.winners ? result(m,player) : m.actor !== me ? player(m.actor).name+' is moving'
      : m.reserve ? 'Reinforce your realms · '+m.reserve+' left'
      : (from == null ? 'Choose a realm with at least two troops' : m.lands[from].name+' · Choose a highlighted neighbor')+' · '+m.moves+' moves';
  }
  map.style.backgroundImage = 'url("'+terrainMap(m.lands)+'")';
  $('center').append(map,node('p','All but one troop march. Both sides roll a die. Keeps add 1 defense. Defenders win ties.'));
  if (m.actor === me) $('answers').append(button(node,'End turn',()=>request({type:'end'})));
  paint();
}
