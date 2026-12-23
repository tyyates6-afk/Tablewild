import { warBook } from './tabletop-war.js';
import { chickenFootBook } from './tabletop-chicken-foot.js';
import { purrgatoryBook } from './tabletop-purrgatory.js';
import { handAndFootBook } from './tabletop-hand-and-foot.js';
import { carpetballBook } from './tabletop-carpetball.js';
const hexSettlementBook = {
  title:'Hex Settlement',
  setup:'Three or four players settle a 19-hex island. Place a settlement and adjoining road clockwise, then repeat in reverse order. Buildings must be separated by at least two edges. Collect one resource from each productive hex beside your second settlement. The desert produces nothing.',
  turn:'Roll two dice. All matching hexes produce one resource per adjacent settlement and two per city, except the robber’s hex. If a scarce bank resource is owed to multiple players but cannot satisfy them all, none receive it; a sole recipient gets what remains. On 7, players holding more than seven resource cards discard half, rounded down. The active player moves the robber and steals a random resource from one eligible opponent.',
  controls:'Trade and build during your turn. Roads cost lumber and brick; settlements cost lumber, brick, wool and grain; cities cost three ore and two grain; development cards cost ore, wool and grain. New settlements connect to your own roads and obey the distance rule. You have 15 roads, five settlements and four cities. Bank exchange is 4:1, generic harbours 3:1, and matching resource harbours 2:1. Non-victory development cards are playable once per turn, beginning after the turn of purchase, including before rolling. Knight moves the robber; Road Building places up to two roads; Year of Plenty takes two available resources; Monopoly takes one resource type from opponents.',
  example:'After an 8 roll, a settlement bordering an 8 hill receives one brick and a city receives two, unless the robber blocks that hill. Spend brick and lumber to build a connected road. Use zoom, pinch, scroll or arrow keys to inspect the board.',
  win:'Reach 10 victory points on your turn. Settlements score one and cities two total. Each hidden victory-point card scores one. Longest Road (at least five connected roads) gives two points; Largest Army (at least three played Knights) gives two points. A rival must exceed the current holder to take a bonus; interrupted road networks may lose it.',
  diagram:[['1','Settlement'],['2','City or bonus'],['10','Victory']],
};
import { poolBook } from './tabletop-pool.js';
import { airHockeyBook } from './tabletop-air-hockey.js';

export const books = {
  war: warBook,
  'chicken-foot': chickenFootBook,
  purrgatory: purrgatoryBook,
  'hand-and-foot': handAndFootBook,
  carpetball: carpetballBook,
  pool: poolBook,
  'air-hockey': airHockeyBook,
  'hex-settlement': hexSettlementBook,
  "blanks": {
    "title": "Cards Against People",
    "setup": "Each player receives ten white cards. The game deals a black prompt and assigns a judge.",
    "turn": "Everyone except the judge secretly submits one or two cards in the order shown by Pick. The judge reads the entries and chooses a favorite. The winner scores one point, then the judge role passes clockwise.",
    "controls": "Tap a white card, then Submit. The judge selects the winning anonymous answer.",
    "example": "Prompt: “My tavern’s new attraction is ___.” Submit a card that completes the sentence.",
    "win": "First player to five points wins.",
    "diagram": [
      ["___", "Prompt"],
      ["+", "Your answer"],
      ["★", "Judge picks"]
    ]
  },
  "chess": {
    "title": "Chess",
    "setup": "White moves first. The second seat is Black. Extra seats watch.",
    "turn": "Select a piece, then one of its highlighted legal destinations. Turns alternate. Pawns promote on the far rank.",
    "controls": "Select a piece, then a highlighted square. Use Resign to concede.",
    "example": "A knight moves in an L shape and may jump over pieces.",
    "win": "Checkmate the opposing king. A position with no legal move and no check is a draw.",
    "diagram": [
      ["♞", "Start on b1"],
      ["↑↑→", "Two, then one"],
      ["♞", "Land on c3"]
    ]
  },
  "mafia": {
    "title": "Mafia",
    "setup": "Check Your secret role. Four players get one Mafia, one Doctor and two Town. A Detective joins at five players and a second Mafia at seven.",
    "turn": "During night, Mafia chooses a target, doctor chooses someone to protect, and detective investigates. During day, discuss and vote to eliminate a suspect. Eliminated players are out.",
    "controls": "Select a player to vote or act at night. Use the discussion box and Send during day. Abstain is available during day.",
    "example": "The doctor can protect themself if available; the detective uses the private result to guide discussion.",
    "win": "Town wins when every Mafia member is eliminated. Mafia wins when Mafia reaches parity with the remaining town.",
    "diagram": [
      ["☾", "Night actions"],
      ["☀", "Discuss"],
      ["☑", "Vote"]
    ]
  },
  "fleet": {
    "title": "Echo Fleet",
    "setup": "The game deals three ships of lengths 3, 2 and 2 onto your private 7×7 sea. You may reposition ships, change orientation, then lock your layout.",
    "turn": "On your turn, fire at a cell on an opponent’s sea or use sonar. Sonar scans a 3×3 area and reports how many ship cells it contains.",
    "controls": "During setup select a ship and orientation, tap a cell, then Lock Fleet. During play select an opponent and Fire or Sonar, then tap a coordinate.",
    "example": "Sonar at D4 checks the nearby 3×3 area. Follow with a shot at a likely hull cell.",
    "win": "Keep the last surviving fleet. Seven hits sink a fleet. You have two sonar charges for the whole game.",
    "diagram": [
      ["▦", "Find D4"],
      ["◎", "Scan 3 × 3"],
      ["✹", "Fire next turn"]
    ]
  },
  "spoons": {
    "title": "Spoons",
    "setup": "Sit in the displayed order. Each beat, pass the offered card left. Spoons are virtual and shown in the center.",
    "turn": "Collect four cards of one rank. When a player grabs, everyone races to grab too. The player left without a spoon is eliminated.",
    "controls": "Tap one card to pass it left. The game passes for you if time runs out. Tap Grab a spoon when available.",
    "example": "Four queens complete a set. Grab promptly when the set appears.",
    "win": "Be the last player remaining. Connection timing can affect the race.",
    "diagram": [
      ["Q Q Q", "Keep three"],
      ["Q", "Receive fourth"],
      ["🥄", "Grab"]
    ]
  },
  "eights": {
    "title": "Crazy Eights",
    "setup": "Deal seven cards each for two players or five each for a larger group. Turn up the first discard.",
    "turn": "Play a card matching suit or rank. An eight can be played at any time and lets you name the next suit. If you cannot play, draw until able or the deck is exhausted.",
    "controls": "Tap a playable card. Choose a suit when prompted by an eight. Tap Draw when no card is playable.",
    "example": "On a heart, play any heart or an eight, then choose a suit.",
    "win": "Empty your hand first.",
    "diagram": [
      ["5 ♥", "Discard"],
      ["8 ♣", "Wild eight"],
      ["♠", "Name a suit"]
    ]
  },
  "sketch": {
    "title": "Ink Sprint",
    "setup": "Each player gets a secret word in turn. The drawing player has 75 seconds.",
    "turn": "Draw clues without letters or numbers. Other players submit guesses. Each player draws twice. Strokes appear after the artist lifts mouse or finger.",
    "controls": "Artist uses color, brush size, canvas, Undo, Clear or Skip. Guessers type a guess and Send.",
    "example": "For “castle,” draw towers and a wall, without writing the word.",
    "win": "Correct guess earns two points and the artist earns one. Highest score after everyone draws twice wins.",
    "diagram": [
      ["✎", "Draw"],
      ["♜", "Guess castle"],
      ["+2", "First guesser"]
    ]
  },
  "conquest": {
    "title": "Conquest",
    "setup": "The table draws a seat order. Pick one open territory at a time for one troop. The order reverses after each pass, so the last picker gets the first pick on the next pass. With two players, each drafts 14 territories. The other 14 get two neutral troops each. After the draft, take turns placing up to two starting troops in your own territories until every reserve is empty. Classic starting pools for two through eight players are 40, 35, 30, 25, 20, 18 and 16. In Quick, each pool covers the largest possible draft share plus four.",
    "turn": "Your reserve is the troops available for placement. At the start of each turn, earn one troop for every three territories (round down, minimum three), plus bonuses for full continents. North America +5, South America +2, Europe +5, Africa +3, Asia +7 and Oceania +2. Place the entire reserve on your own territories. Conquest uses territory and continent income.",
    "attack": "Select a territory with at least two troops and a rival across a shared border or dashed crossing. Choose 1–3 dice and keep one troop at home. The defender chooses 1–2 dice, limited by troops at the target. In a duel, your opponent rolls for neutral garrisons. Neutral troops stay in place and have no turns. Compare the highest dice, then the second-highest if both sides have one. The lower die loses a troop, the attacker loses ties, and unpaired dice are ignored. You can attack again as often as you have troops and legal targets.",
    "capture": "When the last defender falls, choose how many troops to move in. Move at least as many troops as the attack dice you used and leave at least one troop at the source.",
    "fortify": "End attacks to fortify. You may make one move between two territories linked by a continuous route of your own territories. Choose a troop count and leave a guard at the source. The move ends your turn. You may skip it.",
    "controls": "Zoom with the wheel, pinch, or + and −. Drag to pan and use Fit map to reset. Select a map territory to claim or place troops. To attack or fortify, select your source, then a highlighted target. Choose the quantity and confirm above the map.",
    "example": "Attack 6, 4, 2 against defense 5, 4. The 6 defeats the 5, costing the defender one troop. The 4s tie, costing the attacker one troop. The 2 is unused.",
    "win": "Classic ends when one player eliminates all other players. In a duel, neutral territory may remain. Quick also ends on occupying 32 of 42 territories or at the end of round ten, when the most territories wins and tied leaders share victory.",
    "reference": "https://instructions.hasbro.com/en-us/instruction/risk-board-game",
    "diagram": [
      ["6 4 2", "Attack"],
      ["5 4", "Defense"],
      ["1 each", "Troops lost"]
    ]
  },
  "holdem": {
    "title": "Texas Hold’em",
    "setup": "Each player starts with 1,000 play chips. The small and big blinds are 5 and 10. Two private cards are dealt.",
    "turn": "Betting moves clockwise. Choose fold, check, call, or raise when offered. Five community cards appear over flop, turn and river.",
    "controls": "Use Fold, Check/Call, or Raise controls. Raise amount must meet the displayed minimum.",
    "example": "Combine your private cards with the board to make your strongest five-card hand. You may also win when everyone else folds.",
    "win": "Best hand wins the pot at showdown. Last stack standing wins the game.",
    "diagram": [
      ["A K", "In hand"],
      ["Q J 10", "On board"],
      ["A–10", "Straight"]
    ]
  },
  "blackjack": {
    "title": "21",
    "setup": "Start with 100 play chips. Each hand stakes 10. Dealer stands on soft 17.",
    "turn": "Choose hit or stand. Double down or split when those controls are offered. Going over 21 busts.",
    "controls": "Use Hit, Stand, Double Down, or Split when offered.",
    "example": "Aces count as 1 or 11 to make the best total.",
    "win": "Beat the dealer without busting. Blackjack pays 3:2. Most chips after ten hands wins.",
    "diagram": [
      ["A 6", "Soft 17"],
      ["+ 8", "Hit"],
      ["15", "Ace counts 1"]
    ]
  },
  "lier": {
    "title": "LIER",
    "setup": "Players receive cards. The required rank advances from ace through king.",
    "turn": "Play one to four cards face down and claim the required rank. Other players may call “LIER” before the next play. The pile is revealed and either the claimant or challenger takes it.",
    "controls": "Select one to four cards and tap Claim. Other players tap Call LIER or Pass.",
    "example": "On the queen rank, you may submit cards and claim queens. A challenge checks the claim.",
    "win": "Empty your hand and survive the challenge to win.",
    "diagram": [
      ["7 7", "Hidden pair"],
      ["Q Q", "Claim queens"],
      ["!", "Bluff caught"]
    ]
  },
  "market": {
    "title": "Market Dominance",
    "setup": "Start on Launch with 180 cash. Earn 25 at the beginning of each turn. The board has 40 spaces.",
    "turn": "Roll two six-sided dice and automatically move their sum. Buy or decline an available lot. Fees and grants resolve on landing. Visit a rival to pay rent and optionally offer a takeover. On your own property you can build for 35. Matching districts boost rent.",
    "controls": "Press Roll 2d6. Choose Buy or Decline on an available lot. Use End turn to pass on building or making an offer. The owner can accept or decline a takeover.",
    "example": "A roll of 3 and 4 moves you seven spaces. If the destination is unowned, choose Buy or Decline.",
    "win": "At the end of round eight, highest cash plus owned property value wins.",
    "diagram": [
      ["⚂", "Three"],
      ["⚃", "Plus four"],
      ["+7", "Move seven"]
    ]
  },
  "color": {
    "title": "Color Clash",
    "setup": "Everyone gets seven colored cards. The first discard sets the starting color and number.",
    "turn": "Match the color, number or symbol. Draw one when stuck. Skip misses a seat. Reverse changes direction and skips in a duel. Draw Two and Wild Draw Four make the next seat draw and miss a turn. Wilds choose the new color.",
    "controls": "Tap a highlighted card. Pick the next color for a wild. Use Draw a card when stuck, or Pass if the pile is empty.",
    "example": "On a red 7, play a blue 7 to switch to blue. You cannot play Wild Draw Four if you have a red card.",
    "win": "Empty your hand first. If everyone passes with an empty deck, the smallest hand wins.",
    "diagram": [
      ["7", "Red discard", "#b82142"],
      ["7", "Match number", "#2059b1"],
      ["+2", "Blue is legal", "#2059b1"]
    ]
  }
};

function illustrate(steps) {
  const svg = (tag, attrs, text = '') => {
    const item = document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,value] of Object.entries(attrs)) item.setAttribute(key,value);
    item.textContent = text;
    return item;
  };
  const figure = svg('svg',{viewBox:'0 0 360 106',role:'img',class:'rulebook-illustration',
    'aria-label':steps.map(([mark,label])=>label+' '+mark).join(', ')});
  steps.forEach(([mark,label,color],i)=>{
    const x = 60+120*i;
    const group = svg('g', {transform:'translate('+x+' 40) rotate('+((i-1)*5)+')'});
    group.append(svg('rect',{x:-34,y:-30,width:68,height:62,rx:8,fill:color || (i===1?'#f6d795':'#eee7f4')}),
      svg('text',{y:8,fill:color?'white':'#352442','font-size':22},mark));
    figure.append(group,svg('text',{x,y:94,fill:'#f6ebff','font-size':12},label));
    if (i<2) figure.append(svg('path',{d:'M'+(x+47)+' 40h26m-7 -7l7 7-7 7',fill:'none',stroke:'#be99ef','stroke-width':2}));
  });
  return figure;
}

export function mountRulebook({ gameId, powerups, anchor }) {
  const book = books[gameId === 'eights' && powerups ? 'color' : gameId];
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'rulebook-trigger';
  button.textContent = '📖 Rules';
  button.setAttribute('aria-label', 'Open ' + book.title + ' rulebook');
  const dialog = document.createElement('dialog');
  dialog.className = 'rulebook';
  dialog.setAttribute('aria-label', book.title + ' rules');
  const head = document.createElement('div');
  head.className = 'rulebook-head';
  const h = document.createElement('h2');
  h.textContent = book.title;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  close.onclick = () => dialog.close();
  head.append(h,close);
  dialog.append(head);
  for (const [key,title] of Object.entries({ setup:'Setup', turn:book.attack ? 'Reinforcement' : 'On your turn',
    attack:'Attack and defense', capture:'Occupation', fortify:'Fortification', controls:'Controls',
    example:'Example', scoring:'Scoring', win:'How to win' })) {
    if (!book[key]) continue;
    if (key === 'example') dialog.append(illustrate(book.diagram));
    const p = document.createElement('p');
    const b = document.createElement('strong');
    b.textContent = title;
    p.append(b,document.createTextNode(book[key]));
    dialog.append(p);
  }
  if (book.reference) {
    const reference = document.createElement('a');
    reference.href = book.reference;
    reference.target = '_blank';
    reference.rel = 'noopener noreferrer';
    reference.textContent = book.referenceLabel ?? 'Rules reference';
    dialog.append(reference);
  }
  document.body.append(dialog);
  button.onclick = () => dialog.showModal();
  anchor.append(button);
  return () => { dialog.remove(); button.remove(); };
}
