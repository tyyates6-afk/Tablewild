import { cosmetics, normalizeWildling } from '../supabase/functions/tablewild-tabletop/wildling-data.js';

let serial = 0;
const eyes = {
  oval:'<ellipse cx="69" cy="81" rx="6" ry="13"/><ellipse cx="109" cy="81" rx="6" ry="13"/>',
  bright:'<circle cx="69" cy="82" r="9"/><circle cx="109" cy="82" r="9"/><circle fill="white" cx="72" cy="78" r="2.5"/><circle fill="white" cx="112" cy="78" r="2.5"/>',
  sleepy:'<path d="M60 84q9 8 18 0m22 0q9 8 18 0" fill="none" stroke="#241933" stroke-width="4" stroke-linecap="round"/>',
  happy:'<path d="M60 84q9-13 18 0m22 0q9-13 18 0" fill="none" stroke="#241933" stroke-width="4" stroke-linecap="round"/>',
};
const mouths = {
  smile:'<path d="M77 103q12 14 24 0" fill="none"/>',
  grin:'<path d="M75 101h28q-14 24-28 0Z" fill="#542f53"/><path d="M79 103h20" stroke="#fff4fd"/>',
  curious:'<ellipse cx="89" cy="106" rx="5" ry="7" fill="#542f53"/>',
  calm:'<path d="M81 107h16" fill="none"/>',
};
const hair = {
  swept:'<path d="M40 70Q27 57 35 44L22 36q22 3 40-16l-3-8q24 9 44 2 17-7 29-2-1 9-12 16 24 4 33 26l-17-5 5 21q-19-11-25-28-20 20-53 16L49 72Z"/>',
  tuft:'<path d="M54 49q-1-19 23-31l-2 14q18-20 39-17l-12 16q26-6 33 16-17-5-32 2-32 7-49 0Z"/>',
  curls:'<path d="M40 71q-20-9-8-25-1-16 15-18 7-19 25-12 14-16 27-4 23-9 31 11 18 4 16 24 14 11 2 24-7-17-22-23-5 10-18 9-18 0-20-9-14 14-29 3-12 5-19 20Z"/>',
};
const clothing = {
  robe:'<path d="M40 111q53 34 99-1l9 20q1 26-57 26-57 0-59-21Z"/><path d="m42 112 47 23 49-25" fill="none" stroke="#edbc75" stroke-width="4"/>',
  scarf:'<path d="M32 116q49 31 112-3l5 19q-25 15-46 14l-2 18-17 3-1-21q-39-2-53-15Z"/><path d="M44 130q34 15 82-2" fill="none" stroke="#f9dcff" opacity=".4"/>',
  armor:'<path d="M40 115q49 27 101 0l3 24q-17 20-54 20-38 0-55-20Z"/><path fill="#b4a7d8" d="M40 108q16 6 22 30-26 8-42-3Zm99 0q-16 6-22 30 26 8 42-3Z"/><path d="M65 133q24 10 48 0" fill="none" stroke="#d4c8e5"/>',
  suit:'<path d="M35 117q59 24 108 0l2 25q-50 32-110 0Z"/><path fill="#fff3ff" d="m61 122 28 28 28-28-28 9Z"/><path fill="#a455db" d="m89 128 8 6-8 17-8-17Z"/>',
};
const hats = {
  wizard:'<path fill="#3d2468" d="M42 54q7-18 15-30Q81-8 116 12l16 38Z"/><path fill="#9c51d5" d="M47 44q39-16 79-12l5 15-91 13Z"/><path fill="#302047" d="M12 65q-7-15 57-26 77-12 96 11 12 22-72 17-70 21-81-2Z"/><path fill="none" stroke="#f2bd79" d="M17 63q53-29 142-16"/><rect x="89" y="33" width="20" height="14" rx="3" fill="#ecb965"/><path d="m94 38 10-1 1 5-10 1Z" fill="#48275e"/>',
  top:'<path fill="#32243f" d="m53 54-8-38q37-13 87 0l-8 38Z"/><path fill="#a450d4" d="M50 39q43 17 77 0l-3 16-70 1Z"/><ellipse fill="#32243f" cx="90" cy="55" rx="68" ry="14"/><path fill="#c178f3" d="M126 49q4-21 34-26-4 15-20 22Z"/>',
  hood:'<path fill="#38264c" d="M23 113q-4-38 15-69L14 42Q44 0 91 16q45-2 63 56l6 42-14 9q-4-58-50-89-45 20-59 83Z"/><path fill="none" stroke="#e8b56c" d="M37 113q13-56 59-79 40 28 50 85"/>',
  crown:'<path fill="#f4bf70" d="m50 50-7-27 23 9 24-22 24 22 23-9-7 27q-41-10-80 0Z"/><path fill="#985ddd" d="m90 24 7 8-7 8-7-8Z"/>',
};
const glasses = {
  frames:'<rect x="54" y="69" width="32" height="26" rx="6"/><rect x="93" y="69" width="32" height="26" rx="6"/><path d="M86 79h7m-39 0-14-5m85 5 14-5"/>',
  monocle:'<circle cx="110" cy="81" r="15" stroke="#dfad65"/><path d="M124 85q10 19-3 28" stroke="#dfad65"/><path d="m103 76 7-7" stroke="#f5efff" opacity=".8"/>',
  goggles:'<path d="M40 51q53-29 100 0" stroke="#673b35" stroke-width="8"/><ellipse cx="68" cy="42" rx="19" ry="12" fill="#a49ccb" stroke="#dfa36b" transform="rotate(-15 68 42)"/><ellipse cx="111" cy="40" rx="19" ry="12" fill="#a49ccb" stroke="#dfa36b" transform="rotate(10 111 40)"/><path d="m64 46 10-10m31 9 10-9" stroke="#f4eeff"/>',
};
const accessories = {
  star:'<path fill="#f1bc76" d="m89 123 4 9 10 4-10 4-4 10-4-10-10-4 10-4Z"/>',
  gem:'<path fill="#d2a8ff" d="m89 127 9 10-9 12-9-12Z"/>',
  satchel:'<path d="m55 124 55 28" stroke="#da9e61" stroke-width="5"/><rect fill="#ad704b" x="104" y="136" width="22" height="19" rx="5"/><path d="M106 143h17" stroke="#f6c283"/>',
  wings:'<path fill="#c6a7f3" d="M40 111Q16 83 11 105q1 24 22 24m107-18q24-28 29-6-1 24-22 24"/>',
};

export function wildling(appearance) {
  const look = normalizeWildling(appearance);
  const body = cosmetics.body.options[look.body];
  const hairColor = cosmetics.hairColor.options[look.hairColor];
  const clothingColor = cosmetics.clothingColor.options[look.clothingColor];
  const gradient = 'wildling-skin-' + ++serial;
  const ink = '#241933';
  const panel = document.createElement('span');
  panel.className = 'wildling';
  panel.setAttribute('aria-hidden', 'true');
  panel.innerHTML = `<svg viewBox="0 0 180 176" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="${gradient}" cx=".4" cy=".22" r=".78">
      <stop stop-color="white"/><stop offset=".27" stop-color="${body}"/><stop offset="1" stop-color="${body}"/>
    </radialGradient></defs>
    <g class="wildling-body" fill="none" stroke="${ink}" stroke-width="3.5" stroke-linejoin="round">
      ${look.accessory === 'wings' ? accessories.wings : ''}
      <path fill="url(#${gradient})" d="M36 116c0-42 20-80 53-80s54 38 54 80c0 27-25 40-54 40s-53-13-53-40Z"/>
      <path fill="${ink}" opacity=".13" stroke="none" d="M37 115q12 31 51 32 35 0 54-32c2 28-22 41-53 41s-54-14-52-41Z"/>
      <g class="wildling-eyes" fill="${ink}" stroke="none">${eyes[look.eyes]}</g>
      <g class="wildling-mouth" stroke-width="3.5" stroke-linecap="round">${mouths[look.mouth]}</g>
      <path class="wildling-laugh" d="M75 101q14 6 28 0-5 17-14 17t-14-17Z" fill="#542f53"/>
      <g fill="${clothingColor}">${clothing[look.clothing] || ''}</g>
      <g fill="${hairColor}">${hair[look.hair] || ''}</g>
      ${hats[look.hat] || ''}
      <g stroke-width="4">${glasses[look.glasses] || ''}</g>
      ${look.accessory !== 'wings' ? accessories[look.accessory] || '' : ''}
    </g>
    <g class="wildling-prop" stroke="${ink}" stroke-width="3">
      <rect class="prop-card" x="77" y="119" width="26" height="35" rx="4" fill="#e4cfff" transform="rotate(-13 90 140)"/>
      <rect class="prop-die" x="79" y="117" width="23" height="23" rx="5" fill="#c299ff"/>
      <path class="prop-die" d="M85 123h1m9 10h1" stroke-linecap="round"/>
      <path class="prop-piece" d="M84 123a6 6 0 1 1 11 3l4 11H80l4-11Z" fill="#e4cfff"/>
    </g>
    <ellipse class="wildling-hand left" cx="30" cy="126" rx="17" ry="13" transform="rotate(-20 30 126)" fill="url(#${gradient})" stroke="${ink}" stroke-width="3.5"/>
    <ellipse class="wildling-hand right" cx="149" cy="126" rx="17" ry="13" transform="rotate(20 149 126)" fill="url(#${gradient})" stroke="${ink}" stroke-width="3.5"/>
    <path class="wildling-sparks" d="M21 47v15m-7-7h14m121-25v14m-7-7h14M36 21v12m-6-6h12" fill="none" stroke="#edcbff" stroke-width="3" stroke-linecap="round"/>
  </svg>`;
  return panel;
}
