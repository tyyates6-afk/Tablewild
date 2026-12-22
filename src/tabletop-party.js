import { countdown } from './tabletop-more.js';

export function messages(ui, entries, type, placeholder, enabled) {
  const { $, node, request, player } = ui;
  const log = node('div','','party-log');
  log.setAttribute('aria-live','polite');
  for (const {id,text} of entries) log.append(node('p',player(id).name+' · '+text));
  $('center').append(log);
  log.scrollTop = log.scrollHeight;
  if (!enabled) return;
  const form = node('form','','party-chat');
  const input = node('input','');
  input.placeholder = placeholder;
  input.setAttribute('aria-label',placeholder);
  input.autocomplete = 'off';
  input.maxLength = type === 'guess' ? 45 : 160;
  input.required = true;
  form.onsubmit = event => {
    event.preventDefault();
    if (!input.value.trim()) return;
    request({type,text:input.value});
    input.value = '';
  };
  form.append(input,node('button','Send','primary'));
  $('answers').append(form);
}

export function mafia({match:m,me},ui) {
  const { $,node,button,request,player } = ui;
  const center = $('center');
  const night = m.phase === 'night';
  const alive = m.alive.includes(me);
  const status = $('status');
  center.append(node('h2',m.winningSide ? (m.winningSide === 'Draw' ? 'Draw' : m.winningSide+' wins!') : (night?'Night ':'Day ')+m.round));
  if (m.role) {
    const role = node('details','','role');
    role.append(node('summary','Your secret role'),node('strong',m.role));
    const allies = m.alive.filter(id => id !== me && m.reveals[id] === 'Mafia');
    if (m.role === 'Mafia' && allies.length) role.append(node('p','Allies · '+allies.map(id=>player(id).name).join(', ')));
    if (night && alive && !m.voted) role.append(node('p', {
      Mafia:'Choose a target',Doctor:'Protect a player',Detective:'Investigate a player',Town:'Wait for sunrise',
    }[m.role]));
    for (const [id,isMafia] of Object.entries(m.reports)) role.append(node('p',player(id).name+' · '+(isMafia?'Mafia':'Town')));
    center.append(role);
  }
  for (const e of m.events.slice(-3)) center.append(node('p',e.phase+' '+e.round+' · '+(e.out ? player(e.out).name+' eliminated' : 'Nobody eliminated')));
  if (m.winningSide) return;
  if (!night) messages(ui,m.chat,'discuss','Discuss with the town',alive);
  status.textContent = !alive ? 'Watching' : m.voted ? 'Choice locked' : night ? 'Check your secret role' : 'Vote to eliminate a player';
  countdown(m.advanceAt,ui);
  const choices = night ? center.querySelector('.role') : $('answers');
  for (const target of m.choices) choices.append(button(node,player(target).name,()=>request({ type:'vote', target })));
  if (!night && m.choices.length) $('answers').append(button(node,'Abstain',()=>request({ type:'vote',target:null })));
}

const symbols = { Skip: '⊘', Reverse: '⇄', 'Draw Two': '+2', Wild: '✦', 'Wild Draw Four': '+4' };

function colorCard(node, card) {
  const el = node('span', '', 'color-card ' + card.color);
  const symbol = symbols[card.rank] ?? card.rank;
  el.append(node('small', symbol), node('strong', symbol), node('small', symbol));
  el.setAttribute('aria-hidden', 'true');
  return el;
}

function hand(ui, cards, title, available, select) {
  const { $,node,pokerCards } = ui;
  if (!cards.length) return;
  $('hand').hidden = false;
  $('hint').textContent = title;
  for (const c of cards) {
    const el = node('button','','bluff-card');
    el.disabled = !available(c);
    el.setAttribute('aria-label',c.color === 'wild' ? c.rank : (c.color ?? c.suit) + ' ' + c.rank);
    el.append(c.color ? colorCard(node,c) : pokerCards(node,[c],1));
    el.onclick = () => select(c);
    $('cards').append(el);
  }
}

// Snapshot only this seat's visible card. Face-down plays travel as backs.
export function capturePlay(room, action) {
  if (!room?.match || !['play','claim-rank','pass'].includes(action.type)
      || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ids = action.cards ?? [action.card];
  const cards = [...document.querySelectorAll('#cards > button')];
  const flights = ids.flatMap(id => {
    const card = cards[room.match.hand?.findIndex(c => c.card === id)];
    if (!card) return [];
    const face = room.game === 'eights' && card.querySelector('.color-card,.poker-card');
    return [{ from:card.getBoundingClientRect(), el:face ? face.cloneNode(true) : document.createElement('div') }];
  });
  return () => {
    const target = document.querySelector('.discard-pile,.claim-back,.prompt,.spoon-rack');
    if (!target) return;
    const to = target.getBoundingClientRect();
    flights.forEach(({from,el},i) => {
      el.classList.add('card-flight');
      el.setAttribute('aria-hidden','true');
      Object.assign(el.style,{width:from.width+'px',height:from.height+'px',left:from.left+'px',top:from.top+'px'});
      document.body.append(el);
      const x=to.left+to.width/2-from.left-from.width/2;
      const y=to.top+to.height/2-from.top-from.height/2;
      const animation = el.animate([
        {transform:'translateY(-12px)'},
        {transform:'translate('+x*.55+'px,'+(y*.6-30)+'px) rotate(-9deg) scale(1.08)'},
        {transform:'translate('+x+'px,'+y+'px) rotate(4deg)',opacity:.15}
      ],{duration:430,delay:i*55,easing:'ease-out',fill:'both'});
      animation.onfinish = animation.oncancel = () => el.remove();
    });
  };
}

export function eights({match:m,me,powerups},ui) {
  const { $,node,button,player,request,pokerCards } = ui;
  const active = m.actor === me;
  const heading = m.colorDeck && m.top.color === 'wild' ? 'Match ' + m.suit : 'Match '+m.suit+' or '+m.top.rank;
  const piles = node('div','','card-piles');
  if (m.available) {
    const stock = node('div','✦','draw-pile');
    stock.setAttribute('aria-label',m.available+' cards available');
    piles.append(stock);
  }
  const discard = node('div','','discard-pile');
  discard.append(m.colorDeck ? colorCard(node,m.top) : pokerCards(node,[m.top],1));
  piles.append(discard);
  $('center').append(node('h2',heading),piles,
    node('p',m.direction === 1 ? '↻ Clockwise' : '↺ Counterclockwise'));
  if (m.winners) {
    $('status').textContent = m.winners.map(id=>player(id).name).join(' & ')+(m.winners.length===1?' wins!':' tie');
    return;
  }
  $('status').textContent = active ? 'Your turn' : player(m.actor).name+' is playing';
  if (active && !m.hand.some(c=>c.playable)) $('answers').append(button(node,m.available ? m.colorDeck ? 'Draw a card' : 'Draw until playable' : 'Pass',()=>request({type:'draw'}),true));
  const hint = m.colorDeck ? '⊘ Skip · ⇄ Reverse · +2 Draw Two · ✦ Wild · +4 Wild Draw Four'
    : powerups ? '2 draws two · J skips · Q reverses · 8 wild' : 'Eights are wild';
  hand(ui,m.hand,hint,c=>active && c.playable,c=>{
    if (m.colorDeck ? c.color !== 'wild' : c.rank !== '8') return request({type:'play',card:c.card});
    const dialog = $('play-card');
    dialog.replaceChildren(node('h2',m.colorDeck ? 'Choose a color' : 'Choose a suit'));
    for (const suit of m.colorDeck ? ['red','yellow','green','blue'] : '♣♦♥♠') dialog.append(button(node,suit,()=>{
      dialog.close();
      request({type:'play',card:c.card,suit});
    }));
    dialog.append(button(node,'Cancel',()=>dialog.close()));
    dialog.showModal();
  });
}

export function spoons({match:m,me},ui) {
  const { $,node,button,request,player,now } = ui;
  const race = m.phase === 'race';
  const left = Math.max(0,m.active.length-1-m.grabbed.length);
  $('center').append(node('div','🥄'.repeat(left),'spoon-rack'));
  if (m.winners) {
    $('status').textContent = player(m.winners[0]).name+' wins!';
    return;
  }
  if (m.phase === 'result') {
    $('status').textContent = 'Next deal shortly';
    return;
  }
  const safe = m.grabbed.includes(me);
  $('status').textContent = !m.active.includes(me) ? 'Watching' : safe ? 'You’re safe!' : race ? 'Spoon race!' :
    m.canGrab ? 'Four of a kind! Grab a spoon!' : m.passed ? 'Card ready' : 'Choose a card to pass';
  countdown(m.advanceAt,ui);
  if (m.canGrab) {
    const grab = button(node,'Grab a spoon',()=>request({type:'grab'}),true);
    $('answers').append(grab);
    function ready() {
      if (!grab.isConnected) return;
      const seconds = Math.ceil((m.raceAt-now())/1000);
      grab.disabled = seconds>0;
      grab.textContent = seconds>0 ? 'Get ready · '+seconds : 'Grab a spoon';
      if (seconds>0) setTimeout(ready,80);
    }
    ready();
  }
  hand(ui,m.hand,'A card passes automatically when time runs out.',()=>!race&&!m.passed,c=>request({type:'pass',card:c.card}));
}
