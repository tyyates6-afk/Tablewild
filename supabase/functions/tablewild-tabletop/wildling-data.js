// Only these cosmetic values travel between players. No user-authored SVG or CSS.
export const cosmetics = {
  body: { label: 'Body color', options: { aqua:'#76d9ed', honey:'#ffd184', lime:'#a9d88f', rose:'#f485ad', violet:'#a398fb', orchid:'#d295ed', pearl:'#edeafb', ember:'#ef976f' } },
  eyes: { label: 'Eyes', options: { oval:'Oval', bright:'Bright', sleepy:'Sleepy', happy:'Happy' } },
  mouth: { label: 'Mouth', options: { smile:'Smile', grin:'Grin', curious:'Curious', calm:'Calm' } },
  hair: { label: 'Hair style', options: { none:'None', swept:'Swept', tuft:'Tuft', curls:'Curls' } },
  hairColor: { label: 'Hair color', options: { chestnut:'#754544', night:'#33264e', gold:'#dea356', silver:'#dcd3ed', berry:'#a93a77' } },
  clothing: { label: 'Clothing', options: { none:'None', robe:'Mage robe', scarf:'Scarf', armor:'Armor', suit:'Suit' } },
  clothingColor: { label: 'Clothing color', options: { ink:'#32254e', plum:'#7946a7', wine:'#a63f69', blue:'#3a61a2', forest:'#437368' } },
  hat: { label: 'Hat', options: { none:'None', wizard:'Wizard hat', top:'Top hat', hood:'Hood', crown:'Crown' } },
  glasses: { label: 'Glasses', options: { none:'None', frames:'Frames', monocle:'Monocle', goggles:'Goggles' } },
  accessory: { label: 'Accessory', options: { none:'None', star:'Star pin', gem:'Gem', satchel:'Satchel', wings:'Wings' } },
};

export const defaultWildling = Object.freeze({
  body:'aqua', eyes:'oval', mouth:'smile', hair:'none', hairColor:'chestnut',
  clothing:'robe', clothingColor:'ink', hat:'wizard', glasses:'none', accessory:'star',
});

export function normalizeWildling(value, fallback = defaultWildling) {
  return Object.fromEntries(Object.entries(cosmetics).map(([key, { options }]) => {
    const choice = value?.[key];
    return [key, typeof choice === 'string' && Object.hasOwn(options, choice) ? choice : fallback[key]];
  }));
}

const presets = [
  defaultWildling,
  { body:'honey', hair:'swept', clothing:'scarf', clothingColor:'wine', hat:'none', glasses:'goggles', accessory:'satchel' },
  { body:'lime', clothing:'suit', hat:'top', glasses:'monocle', accessory:'none' },
  { body:'rose', clothing:'robe', clothingColor:'wine', hat:'hood', accessory:'satchel' },
  { body:'violet', clothing:'armor', hat:'none', accessory:'gem' },
  { body:'orchid', hair:'tuft', clothing:'scarf', clothingColor:'blue', hat:'none', glasses:'frames', accessory:'none' },
];

export function seatWildling(id) {
  const seed = [...id].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0);
  return normalizeWildling(presets[seed % presets.length]);
}

export function wildlingColor(player) {
  return cosmetics.body.options[player.appearance?.body] ?? cosmetics.body.options[seatWildling(player.id).body];
}

export const emotes = {
  wave:'Wave', laugh:'Laugh', clap:'Clap', facepalm:'Facepalm', celebrate:'Celebrate', slam:'Table slam',
};

const cardGames = new Set(['blackjack', 'holdem', 'eights', 'lier', 'spoons']);
export function publicGesture(game, action) {
  // Private or anonymous actions must never identify the actor through an animation.
  if (cardGames.has(game) && ['hit','stand','double','split','call','fold','raise','play','claim-rank','draw'].includes(action)) return 'card';
  if (game === 'conquest' && action === 'defend') return 'dice';
  if ((game === 'chess' && action === 'move') || (game === 'market' && action === 'travel')
    || (game === 'conquest' && ['draft', 'reinforce', 'capture', 'fortify'].includes(action))) return 'piece';
  return null;
}
