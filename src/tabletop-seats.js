import { seatDetails } from './tabletop-games.js';
import { wildling } from './wildling.js';
import { emotes, seatWildling } from '../supabase/functions/tablewild-tabletop/wildling-data.js';

export function mountSeats(stage, list, node) {
  const seats = new Map();
  const shown = new Set();
  const animations = new Map();
  let tableCode;
  let signature;
  let slamTimer;
  function clear() {
    seats.clear();
    shown.clear();
    for (const timer of animations.values()) clearTimeout(timer);
    animations.clear();
    clearTimeout(slamTimer);
    stage.classList.remove('slammed');
    list.replaceChildren();
    signature = null;
  }

  function draw(room) {
    if (tableCode !== room.code) {
      clear();
      tableCode = room.code;
    }
    stage.dataset.seatCount = room.players.length;
    const largeHandFoot = room.game === 'hand-and-foot' && room.players.length > 10;
    stage.classList.toggle('hand-foot-large', largeHandFoot);
    const front = Math.ceil(room.players.length / 2);
    const back = room.players.length - front;
    const local = room.players.findIndex(seat => seat.id === room.me);
    // Keep the viewer at the near edge, with the same clockwise order on every screen.
    const start = (local + room.players.length - back - Math.floor(front / 2)) % room.players.length;
    const clockwise = [...room.players.slice(start), ...room.players.slice(0, start)];
    const players = [...clockwise.slice(0, back), ...clockwise.slice(back).reverse()];
    const order = players.map(seat => seat.id).join(',');
    const moving = order !== signature && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const previous = moving && new Map([...seats].map(([id, seat]) => [
      id, { x: seat.el.getBoundingClientRect().x, row: seat.el.style.gridRow },
    ]));
    for (const [id, seat] of seats) {
      if (players.some(player => player.id === id)) continue;
      seat.el.remove();
      seats.delete(id);
      clearTimeout(animations.get(id));
      animations.delete(id);
    }

    const parts = players.map((player, index) => {
      const upper = index < back;
      const count = upper ? back : front;
      const slot = upper ? index : index - back;
      const start = Math.round(slot * 24 / count);
      const end = Math.round((slot + 1) * 24 / count);
      let seat = seats.get(player.id);
      if (!seat) {
        const el = node('li', '', 'table-seat');
        const figure = node('div', '', 'seat-figure');
        const caption = node('div', '', 'seat-caption');
        const bubble = node('span', '', 'seat-emote');
        bubble.hidden = true;
        el.append(figure, caption, bubble);
        seat = { el, figure, caption, bubble };
        seats.set(player.id, seat);
      }
      const look = player.appearance ?? seatWildling(player.id);
      const key = JSON.stringify(look);
      if (key !== seat.key) {
        seat.figure.replaceChildren(wildling(look));
        seat.key = key;
      }
      const { el, caption } = seat;
      el.style.gridColumn = (start + 1) + ' / span ' + (end - start);
      el.style.gridRow = upper ? 1 : 3;
      el.style.setProperty('--seat-offset', Math.abs(slot - (count - 1) / 2) * 13 + 'px');
      if (largeHandFoot) {
        const firstRow = Math.ceil(count / 2);
        const row = slot < firstRow ? 0 : 1;
        const rowCount = row ? count - firstRow : firstRow;
        const column = row ? slot - firstRow : slot;
        const from = Math.round(column * 24 / rowCount);
        const to = Math.round((column + 1) * 24 / rowCount);
        el.style.setProperty('--hf-mobile-column', (from + 1) + ' / span ' + (to - from));
        el.style.setProperty('--hf-mobile-row', (upper ? 1 : 4) + row);
      }
      el.classList.toggle('seat-far', upper);
      el.classList.toggle('seat-near', !upper);
      el.classList.toggle('local-seat', player.id === room.me);
      el.classList.toggle('acting', room.match?.actor === player.id);
      el.classList.toggle('ghost-seat', room.game === 'purrgatory' && !!room.match?.ghosts?.includes(player.id));
      const labels = node('div', '', 'seat-labels');
      if (room.host === player.id) labels.append(node('small', 'Host'));
      if (room.match?.judge === player.id) labels.append(node('small', 'Judge', 'gold'));
      if (room.match) seatDetails(room, player, labels, node);
      const name = player.name + (room.me === player.id ? ' (you)' : '');
      const labelKey = name + ' ' + labels.innerHTML;
      if (labelKey !== seat.labelKey) {
        caption.replaceChildren(node('strong', name), labels);
        seat.labelKey = labelKey;
      }
      return seat;
    });
    if (order !== signature) {
      list.append(...parts.map(({ el }) => el));
      signature = order;
      if (moving) {
        for (const [id, { el }] of seats) {
          const before = previous.get(id);
          if (!before || before.row !== el.style.gridRow) {
            el.animate([{ opacity: .55 }, { opacity: 1 }], { duration: 260 });
            continue;
          }
          const offset = before.x - el.getBoundingClientRect().x;
          if (offset) el.animate([{ translate: offset + 'px 0px' }, { translate: '0px 0px' }],
            { duration: 320, easing: 'ease-out' });
        }
      }
    }
  }

  function animate(room, now) {
    for (const event of room.gestures ?? []) {
      const seat = seats.get(event.seat);
      if (!seat || shown.has(event.id) || now - event.at > 6000) continue;
      shown.add(event.id);
      if (shown.size > 64) shown.delete(shown.values().next().value);
      clearTimeout(animations.get(event.seat));
      seat.el.removeAttribute('data-gesture');
      // Restart the same gesture when a player repeats it.
      void seat.el.offsetWidth;
      seat.el.dataset.gesture = event.name;
      seat.bubble.hidden = !Object.hasOwn(emotes, event.name);
      seat.bubble.textContent = emotes[event.name] ?? '';
      if (!seat.bubble.hidden) {
        document.getElementById('emote-status').textContent =
          room.players.find(player => player.id === event.seat).name + ' · ' + emotes[event.name];
      }
      if (event.name === 'slam') {
        clearTimeout(slamTimer);
        stage.classList.remove('slammed');
        void stage.offsetWidth;
        stage.classList.add('slammed');
        slamTimer = setTimeout(() => stage.classList.remove('slammed'), 650);
      }
      animations.set(event.seat, setTimeout(() => {
        seat.el.removeAttribute('data-gesture');
        seat.bubble.hidden = true;
      }, 2200));
    }
  }

  return { draw, animate, clear };
}
