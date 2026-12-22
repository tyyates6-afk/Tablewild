import { atlas, connected, crossings, territories } from '../supabase/functions/tablewild-tabletop/world-map.js';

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

function worldArtwork(pick) {
  const svg = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [name,value] of Object.entries(attrs)) el.setAttribute(name,value);
    return el;
  };
  const map = svg('svg',{viewBox:'0 0 1000 510','aria-hidden':'true'});
  const defs = svg('defs',{});
  map.append(defs);
  for (const [i,{ coast,color }] of atlas.entries()) {
    const clip = svg('clipPath',{id:'continent-'+i});
    clip.append(svg('polygon',{points:coast}));
    defs.append(clip);
    const group = svg('g',{'clip-path':'url(#continent-'+i+')',fill:color});
    territories.forEach((land,j) => {
      if (land.continent !== i) return;
      const shape = svg('polygon',{points:land.polygon.map(p=>p.join(',')).join(' '),class:'territory-outline'});
      shape.addEventListener('click',()=>pick(j));
      group.append(shape);
    });
    map.append(group,svg('polygon',{points:coast,class:'coastline'}));
  }
  for (const [name,neighbor] of crossings) {
    const a = territories.find(t=>t.name===name), b = territories.find(t=>t.name===neighbor);
    const d = name === 'Alaska' ? `M ${a.x} ${a.y} L 0 75 M 1000 75 L ${b.x} ${b.y}`
      : `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
    map.append(svg('path',{d,class:'world-crossing'}));
  }
  return map;
}

// The outlines and buttons share one scaled coordinate system. Keep the
// camera local to this seat when the server refreshes troops or advances turns.
let camera = {};
function atlasCamera(viewport, map, selection, node, button) {
  if (camera.selection !== selection) camera = { selection, zoom: 1, x: 0, y: 0 };
  const view = camera;
  viewport.classList.add('atlas-window');
  const controls = node('div','','board-options');
  const label = node('output');
  const pointers = new Map();
  let drag;
  let previousWidth;
  function draw() {
    if (!viewport.isConnected) return;
    const w = viewport.clientWidth, h = viewport.clientHeight;
    const width = w * view.zoom, height = width * .51;
    view.x = Math.min(0, Math.max(w-width, view.x));
    view.y = height < h ? (h-height)/2 : Math.min(0, Math.max(h-height, view.y));
    map.style.width = width+'px';
    map.style.transform = 'translate('+view.x+'px,'+view.y+'px)';
    map.style.setProperty('--label-size',Math.min(16,Math.max(10,width/90))+'px');
    // Collapse only labels which would cover a neighbor's target. Keep a
    // visible faction marker and troop count in dense areas until zoomed.
    if (previousWidth !== width) {
      previousWidth = width;
      const cells = [...map.querySelectorAll('.province')];
      cells.forEach(cell=>cell.classList.remove('compact'));
      const boxes = cells.map(cell=>cell.getBoundingClientRect());
      const used = [];
      cells.forEach((cell,i)=>{
        const b = boxes[i];
        const blocked = boxes.some((other,j)=>{
          if (i===j) return false;
          const x=(other.left+other.right)/2, y=(other.top+other.bottom)/2;
          return x>b.left-11 && x<b.right+11 && y>b.top-11 && y<b.bottom+11;
        });
        if (width < 600 || blocked || used.some(r=>r.left<b.right+2 && r.right>b.left-2 && r.top<b.bottom+2 && r.bottom>b.top-2)) {
          cell.classList.add('compact');
        } else used.push(b);
      });
    }
    viewport.title = width < 720 ? 'Zoom in for territory names' : 'Drag to pan';
    label.value = Math.round(view.zoom*100)+'%';
  }
  function zoom(level,x=viewport.clientWidth/2,y=viewport.clientHeight/2) {
    const next = Math.min(6,Math.max(1,level));
    view.x = x-(x-view.x)*next/view.zoom;
    view.y = y-(y-view.y)*next/view.zoom;
    view.zoom = next;
    draw();
  }
  controls.append(button(node,'−',()=>zoom(view.zoom/1.4)),label,
    button(node,'+',()=>zoom(view.zoom*1.4)),button(node,'Fit map',()=>zoom(1)));
  viewport.before(controls);
  viewport.onwheel = e => {
    e.preventDefault();
    const r = viewport.getBoundingClientRect();
    zoom(view.zoom*Math.exp(-Math.sign(e.deltaY)*.18),e.clientX-r.left,e.clientY-r.top);
  };
  function gesture() {
    const [a,b=a] = pointers.values();
    const r = viewport.getBoundingClientRect();
    return { x:(a.clientX+b.clientX)/2-r.left, y:(a.clientY+b.clientY)/2-r.top,
      span:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY) };
  }
  viewport.onpointerdown = e => {
    if (e.button !== 0) return;
    if (!pointers.size) drag = false;
    pointers.set(e.pointerId,e);
    if (pointers.size>1) drag = true;
  };
  viewport.onpointermove = e => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    if (!drag && Math.hypot(e.clientX-last.clientX,e.clientY-last.clientY)<5) return;
    drag = true;
    viewport.setPointerCapture(e.pointerId);
    const before = gesture();
    pointers.set(e.pointerId,e);
    const after = gesture();
    view.x += after.x-before.x;
    view.y += after.y-before.y;
    zoom(view.zoom*(before.span ? after.span/before.span : 1),after.x,after.y);
  };
  viewport.onpointerup = viewport.onpointercancel = e => pointers.delete(e.pointerId);
  viewport.onpointerleave = e => { if (!viewport.hasPointerCapture(e.pointerId)) pointers.delete(e.pointerId); };
  viewport.addEventListener('click',e=>{
    if (drag && e.detail) { e.stopPropagation(); e.preventDefault(); }
  },true);
  viewport.addEventListener('focusin',e=>{
    if (!e.target.matches('.province:focus-visible')) return;
    const box=e.target.getBoundingClientRect(),r=viewport.getBoundingClientRect();
    view.x += r.left+r.width/2-box.left-box.width/2;
    view.y += r.top+r.height/2-box.top-box.height/2;
    draw();
  });
  const observer = new ResizeObserver(() => {
    if (!viewport.isConnected) observer.disconnect();
    else draw();
  });
  observer.observe(viewport);
  draw();
  return () => { previousWidth = null; draw(); };
}

export function conquest({ match:m, me, selection }, { $, node, request, player, button }) {
  const world = m.lands.length === territories.length;
  const map = node('div','',world ? 'conquest-atlas' : 'province-map');
  const status = $('status');
  const index = id => m.order.indexOf(id)+1;
  const adjacent = (a,b) => connected(m.lands.length,a,b);
  const viewport = node('div','','board-viewport');
  const tokens = world ? node('div','','atlas-pieces') : map;
  let refreshCamera;
  let from = null;
  function pick(i) {
    if (m.reserve) return request({type:'reinforce',to:i});
    if (from != null && adjacent(from,i)) return request({type:'march',from,to:i});
    from = from === i ? null : i;
    paint();
  }
  function paint() {
    tokens.replaceChildren();
    m.lands.forEach(({owner,troops},i) => {
      const reach = from != null && adjacent(from,i);
      const cell = button(node,'',() => pick(i));
      cell.className = 'province faction-'+index(owner);
      cell.classList.toggle('selected',i === from);
      cell.classList.toggle('legal',reach);
      cell.disabled = me !== m.actor || (!reach && (owner !== me || (!m.reserve && troops < 2)));
      if (world) {
        const { x,y } = territories[i];
        cell.style.left = x/10+'%';
        cell.style.top = y/5.1+'%';
      }
      const fortified = m.lands[i].terrain === 'keep';
      cell.append(node('span',(world && fortified ? '◆ ' : '')+m.lands[i].name),
        node('small',(world ? '⚑ ' : '#')+index(owner)),node('b',troops));
      const label = player(owner).name+', '+troops+' troops at '+m.lands[i].name;
      cell.setAttribute('aria-label',label);
      cell.title = label + (fortified ? ' · Fortified (+1 defense)' : '');
      tokens.append(cell);
    });
    refreshCamera?.();
    status.textContent = m.winners ? result(m,player) : m.actor !== me ? player(m.actor).name+' is moving'
      : m.reserve ? 'Reinforce your realms · '+m.reserve+' left'
      : (from == null ? 'Choose a realm with at least two troops' : m.lands[from].name+' · Choose a highlighted neighbor')+' · '+m.moves+' moves';
  }
  if (world) {
    map.append(worldArtwork(i=>tokens.children[i].click()), tokens);
    viewport.tabIndex = 0;
    viewport.setAttribute('aria-label','Conquest world map');
    viewport.append(map);
    const legend = node('div','','atlas-legend');
    for (const {name,color} of atlas) {
      const item = node('span',name);
      item.style.setProperty('--continent',color);
      legend.append(item);
    }
    $('center').append(viewport,legend);
    refreshCamera = atlasCamera(viewport,map,selection,node,button);
  } else {
    map.style.backgroundImage = 'url("'+terrainMap(m.lands)+'")';
    $('center').append(map);
  }
  $('center').append(node('p', (world ? 'Zoom in for names. Dashed lines mark crossings. ◆ adds 1 defense. ' : 'Keeps add 1 defense. ')
    + 'All but one troop march. Defenders win ties.'));
  if (m.actor === me) $('answers').append(button(node,'End turn',()=>request({type:'end'})));
  paint();
}
