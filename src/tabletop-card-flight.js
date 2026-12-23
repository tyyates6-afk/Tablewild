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

