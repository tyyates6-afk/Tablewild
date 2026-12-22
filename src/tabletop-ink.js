import { countdown } from './tabletop-more.js';
import { messages } from './tabletop-party.js';

const palette = ['#211b2b','#dd3449','#e78514','#219664','#1965ce','#913eb1','#fffdf5'];
const surfaces = new WeakMap();

function paint(canvas, stroke) {
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = palette[stroke.color];
  ctx.lineWidth = stroke.width;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  const p = stroke.points;
  ctx.moveTo(p[0],p[1]);
  for (let i=2;i<p.length;i+=2) ctx.lineTo(p[i],p[i+1]);
  if (p.length === 2) ctx.lineTo(p[0]+0.1,p[1]);
  ctx.stroke();
}

function surface(ui, active, turn) {
  const { $, node, button, request } = ui;
  const canvas = node('canvas','','sketch-pad');
  canvas.width = 1000;
  canvas.height = 620;
  canvas.setAttribute('aria-label','Shared drawing');
  const tools = node('div','','brushes');
  const s = { canvas, tools, turn, color:0, width:10, pending:[], lines:[] };
  function refresh() {
    canvas.getContext('2d').clearRect(0,0,1000,620);
    for (const line of [...s.lines,...s.pending]) paint(canvas,line);
    if (s.current) paint(canvas,s.current);
  }
  s.update = lines => {
    s.lines = lines;
    if (!s.current) refresh();
  };
  if (!active) return s;
  let sending = false;
  async function flush() {
    if (sending) return;
    sending = true;
    while (s.pending.length && canvas.isConnected) {
      await request({type:'stroke', turn, ...s.pending[0]});
      s.pending.shift();
    }
    sending = false;
    refresh();
  }
  canvas.classList.add('drawing');
  function point(e) {
    const rect = canvas.getBoundingClientRect();
    return [Math.round(Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width))*1000),
      Math.round(Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height))*620)];
  }
  canvas.onpointerdown = e => {
    if (s.current || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    s.pointer = e.pointerId;
    s.current = { color:s.color,width:s.width,points:point(e) };
    paint(canvas,s.current);
  };
  canvas.onpointermove = e => {
    if (!s.current || e.pointerId !== s.pointer) return;
    const p = s.current.points;
    const end = point(e);
    paint(canvas,{ ...s.current,points:[...p.slice(-2),...end] });
    p.push(...end);
  };
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = e => {
    if (!s.current || e.pointerId !== s.pointer) return;
    const p = s.current.points;
    if (p.length > 200) {
      s.current.points = Array.from({length:100},(_,i)=>{
        const index = 2*Math.round(i*(p.length/2-1)/99);
        return p.slice(index,index+2);
      }).flat();
    }
    s.pending.push(s.current);
    s.current = null;
    flush();
  };
  palette.forEach((color,i) => {
    const swatch = button(node,'',()=>{
      s.color=i;
      for (const el of tools.querySelectorAll('.swatch')) el.setAttribute('aria-pressed',el===swatch);
    });
    swatch.className='swatch';
    swatch.style.background=color;
    swatch.setAttribute('aria-pressed',i===0);
    swatch.setAttribute('aria-label',['Black','Red','Orange','Green','Blue','Purple','Eraser'][i]);
    tools.append(swatch);
  });
  const size = node('select','');
  size.setAttribute('aria-label','Brush width');
  for (const [label,n] of [['Medium',10],['Fine',4],['Bold',24]]) size.add(new Option(label,n));
  size.onchange=()=>{s.width=Number(size.value);};
  tools.append(size);
  for (const type of ['undo','clear','skip']) {
    tools.append(button(node,type,()=>{
      if (!sending && (type !== 'skip' || confirm('Reveal the word and end your turn?'))) request({type,turn});
    }));
  }
  return s;
}

export function sketch({match:m,me},ui) {
  const { $, node, player } = ui;
  const center = $('center');
  const active = m.actor === me && m.phase === 'play';
  let s = surfaces.get(center);
  if (s?.turn !== m.turn || !s.canvas.isConnected) {
    s = surface(ui,active,m.turn);
    surfaces.set(center,s);
    center.replaceChildren(node('h2',active ? 'Draw · '+m.word : m.word ? 'Answer · '+m.word : player(m.actor).name+' is drawing'),s.canvas);
    if (active) center.append(s.tools);
  }
  s.update(m.strokes);
  center.querySelector('.party-log')?.remove();
  messages(ui,m.guesses,'guess','Your guess',m.phase === 'play' && !active && m.order.includes(me));
  $('status').textContent = m.winners ? 'Top score · '+m.winners.map(id=>player(id).name).join(' & ')
    : m.phase === 'result' ? (m.guesser ? player(m.guesser).name+' guessed it!' : 'Next artist shortly…')
    : active ? 'No letters or numbers' : 'Guess the word';
  if (m.advanceAt) countdown(m.advanceAt,ui);
}
