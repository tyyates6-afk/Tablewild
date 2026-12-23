export const warBook = {
  title: 'War',
  setup: 'Two players each receive 26 cards from a shuffled 52-card deck. Everyone can see the pile sizes. The cards and their order stay hidden until revealed. Other players watch.',
  turn: 'Both players reveal their top card together. Ace is high and suits are equal. The higher card wins the pot and adds it to the bottom of their pile in random order. On a tie, each player stakes three cards face down and reveals a fourth. Repeat on another tie. If you have fewer than four cards, stake as many as possible while keeping your last card to reveal.',
  controls: 'Both players tap Ready to start. Tap Reveal card to lock in your play. Both cards turn over once both players have locked in.',
  example: 'Both players reveal an eight. They each add three hidden cards and then reveal again. A queen beats a ten and takes all ten cards.',
  win: 'Collect all 52 cards. If a tie leaves only one player with cards to reveal, that player wins the pot and the match. If both run out on the same tie, the match is a draw and the pot goes back to its contributors.',
  diagram: [['8 · 8', 'Tie'], ['◆◆◆ · ◆◆◆', 'Stake three cards each'], ['Q > 10', 'Queen takes all']],
};
export const chickenFootBook = {
  title: 'Chicken Foot',
  setup: 'Two to eight players each get seven tiles from a double-12 set. The required opening double goes from 12–12 down to 0–0 over thirteen rounds. If it is still in the chicken yard, every player draws one tile per cycle. Finish the entire cycle when it appears, then its holder opens automatically. The shuffle is repeated before dealing if the opening double would be in a final draw cycle too short for everyone. Play starts clockwise from the opener.',
  turn: 'Match one pip to an open end. The opening double must receive four matches before you can extend anywhere else. A later double sits crosswise and must receive three matching toes before anyone can play on other ends. If you have no match, draw one and play it if it fits. An unplayable draw ends your turn. Pass when the chicken yard is empty and you cannot play.',
  controls: 'Tap a playable tile, then a highlighted end, or drag the tile to a highlighted end. Rotate flips the selected tile in your rack. A tile snaps to the board with its matching half inward. Drag the board to pan, and use pinch, the wheel or the zoom buttons to zoom.',
  example: 'If you play 4–4 after the opening arms are filled, the next three tiles played must each have a 4. Then all open matching ends are available again.',
  win: 'A round ends when a rack empties or nobody can play and the chicken yard is empty. Add the pips left on your tiles and count 0–0 as 50. Lowest total after thirteen rounds wins. Tied lowest totals share the win.',
  diagram: [['4–4', 'Play a double'], ['4–1', 'Match a toe'], ['4–9', 'Fill all three']],
  reference: 'https://www.pagat.com/domino/tree/chickenfoot.html',
  referenceLabel: 'Pagat’s Chicken Foot rules reference',
};
export const purrgatoryBook = {
  title: 'Purrgatory',
  setup: 'Seat two to five players. Each cat gets a private Lantern Ward and four other cards. The draw pile starts with one fewer Blacklace Rift than there are cats. Extra seats watch.',
  turn: 'Play any number of legal cards, then draw once to end your turn. Veil Step ends your turn without a draw. Whisker Mirror reveals the next three cards to you alone. Cemetery Gale shuffles the draw pile. Silk Snare steals one random card from a living rival.',
  controls: 'When you draw a Rift, choose Lantern Ward to save yourself or pass. Ghosts keep their hands and may ring a Grave Toll for the threatened cat or pass. You have 15 seconds. Your Ward wins first, then the closest ghost clockwise from you. Only the chosen card is discarded. The rescuer gets 25 seconds to secretly choose any deck slot, from next draw to bottom. A timeout buries the Rift in a random slot. The turn then passes clockwise to the next living cat.',
  example: 'If nobody rescues you, you become a ghost and that Rift stays bound to you. On a later turn, a living cat can play Moonwake, choose your ghost, and bring you back with your hand. They secretly bury your bound Rift and continue their turn.',
  win: 'Be the last living cat. When a Rift leaves only one living cat, the game ends immediately.',
  diagram: [['✷', 'Draw a Rift', '#82384b'], ['♢', 'Ghost rings', '#664a87'], ['☾', 'Bury in secret', '#31584c']],
};
export const handAndFootBook = {
  title: 'Hand and Foot',
  setup: 'Two equal teams use one more deck than there are players, with a minimum of seven. Each deck has 54 cards including two jokers. Deal eleven hand cards and eleven private foot cards to each seat. The optional stack estimate starts on. Lock one cut per round for a 50-point team bonus if you cut exactly 22. The deal stays eleven plus eleven.',
  turn: 'Draw two from either stock pile, or take five from the middle after your team has opened and you can immediately meld the top card using only your current cards. The other four join your active cards. A three on top blocks pickup. Meld, then discard one card. A discarded wild shuffles the middle pile into stock. Meld your last hand card to pick up your foot now, or discard it to pick up your foot at the start of your next turn.',
  controls: 'Drag, tap, or use arrow keys to position the cut. Select cards and queue one or more melds, then play them together. For middle pickup, select any supporting cards and choose a new or existing meld. Select just one card to discard.',
  example: 'A meld needs three to seven cards of one rank, including more naturals than wilds. Twos and jokers are wild and threes are discard-only. Seven naturals form a clean book. Four to six naturals with one to three wilds form a dirty book. Finished books are closed. A team may have several melds of the same rank.',
  scoring: 'Aces and twos score 20, kings through eights score 10, sevens through fours score 5, and jokers score 50. Clean books earn 500 and dirty books 300, in addition to melded card points. Subtract unplayed cards in hands and feet. Red threes cost 100 and black threes cost 10 apiece. Add any stack bonuses. Opening minimums are 50 at 3,000 or below, 90 at 3,001–5,000, 120 at 5,001–7,000, and 150 at 7,001–10,000. Scores floor at zero unless the host enables negative scores before the match.',
  win: 'Go out by finishing both piles after your team has two clean and two dirty books. Partner permission is unnecessary. At 10,000 or more after scoring both teams, the higher total wins. Equal qualifying totals tie. The middle starts empty each round. The opener rotates each round. If neither draw is available, recycle the middle and remaining stocks. If fewer than two cards remain available, score a blocked round.',
  diagram: [['▰', 'Draw cards'], ['3–7', 'Build melds'], ['2 + 2', 'Books to go out']],
};
export const carpetballBook = {
  title: 'Carpetball',
  setup: 'Each end starts with seven colored balls. Arrange yours inside the nearest fifth of the felt without overlapping. Both players can see the layouts and adjust their own balls until both confirm Ready. Moving a ball clears your Ready confirmation. The first seat opens the match, and the starting side alternates in tiebreaks.',
  turn: 'Players alternate cue throws from the launch line just beyond their own edge. After setup, colored balls can roll anywhere on the felt and bounce off the long rails. A ball that falls into either trough or out through a corner gap is eliminated. The cue is removed between throws. Use Forfeit own ball only if you intend to remove it.',
  controls: 'Select a ball and tap a spot to place it. You can also type its coordinates. Set the cue position, aim and strength with the sliders, or drag toward your target on the felt to aim and set strength. Press Throw cue to release. Spectators can queue for one side. The winner stays and the losing side’s next spectator takes a seat. If a queued player disconnects and does not return, the host can remove their room seat.',
  example: 'If you clear the other side after taking one more throw, your opponent gets a final reply to clear your remaining balls. The turn waits for all balls to settle.',
  win: 'Clear the opposing side while keeping at least one of your own balls after equal throws. Tiebreak racks use three, five, then seven balls per side. Seven repeats on further ties. Both players can agree to a handshake draw.',
  reference: 'https://www.carpetball.org/rules.html',
  referenceLabel: 'National Carpetball Association rules',
  diagram: [['● ● ●', 'Arrange your side'], ['○ → ●', 'Roll the cue'], ['○ ⇄ ○', 'Equal throws']],
};
const hexSettlementBook = {
  title:'Hex Settlement',
  setup:'Three or four players settle a 19-hex island. Place a settlement and adjoining road clockwise, then repeat in reverse order. Buildings must be separated by at least two edges. Collect one resource from each productive hex beside your second settlement. The desert produces nothing.',
  turn:'Roll two dice. All matching hexes produce one resource per adjacent settlement and two per city, except the robber’s hex. If a scarce bank resource is owed to multiple players but cannot satisfy them all, none receive it; a sole recipient gets what remains. On 7, players holding more than seven resource cards discard half, rounded down. The active player moves the robber and steals a random resource from one eligible opponent.',
  controls:'Trade and build during your turn. Roads cost lumber and brick; settlements cost lumber, brick, wool and grain; cities cost three ore and two grain; development cards cost ore, wool and grain. New settlements connect to your own roads and obey the distance rule. You have 15 roads, five settlements and four cities. Bank exchange is 4:1, generic harbours 3:1, and matching resource harbours 2:1. Non-victory development cards are playable once per turn, beginning after the turn of purchase, including before rolling. Knight moves the robber; Road Building places up to two roads; Year of Plenty takes two available resources; Monopoly takes one resource type from opponents.',
  example:'After an 8 roll, a settlement bordering an 8 hill receives one brick and a city receives two, unless the robber blocks that hill. Spend brick and lumber to build a connected road. Use zoom, pinch, scroll or arrow keys to inspect the board.',
  win:'Reach 10 victory points on your turn. Settlements score one and cities two total. Each hidden victory-point card scores one. Longest Road (at least five connected roads) gives two points; Largest Army (at least three played Knights) gives two points. A rival must exceed the current holder to take a bonus; interrupted road networks may lose it.',
  diagram:[['1','Settlement'],['2','City or bonus'],['10','Victory']],
};
export const poolBook = {
  title: 'Eight-Ball Pool',
  setup: 'Two players use a full 15-ball rack. The 8 sits in the center and the rear corners hold one ball from each group. A random draw picks the breaker, who places the cue behind the head string. Other players watch.',
  turn: 'Break without a call. Pocket an object ball legally to keep shooting on an open table. If none drops, four different object balls must reach a rail. On later shots, name a ball and pocket or call Safety. The first legal called pot assigns solids or stripes. Contact your own group first, then sink a ball or drive any ball to a rail. A foul gives your opponent ball in hand. Fouls and the 8 on the break bring up the applicable choices.',
  controls: 'Tap the felt to select a cue position when you have ball in hand, then confirm. Tap again to aim. The position fields and angle and power sliders work with a keyboard. The table uses flat physics with no spin, jumps, or referee calls. Shots unlock when the balls stop.',
  example: 'On an open table, call 12 into Upper middle. If 12 drops there with no foul, you get stripes and take another shot. A called safety passes play even if a ball drops.',
  win: 'Clear your group, then call and legally pocket the 8 on a later shot. An early 8, an 8 in the wrong pocket, or an 8 pocketed with a foul loses the rack. The break has its own spotting and re-rack options.',
  reference: 'https://wpapool.com/wp-content/uploads/2026/10/WPA-Rules-2026-10-21-211.pdf',
  referenceLabel: 'WPA Rules of Play, section 4',
  diagram: [['15', 'Break from behind the line'], ['1–7 / 9–15', 'Clear your group'], ['8', 'Call the winning pocket']],
};
export const airHockeyBook = {
  title: 'Air Hockey',
  setup: 'Two players face each other across the center line. Each controls one mallet in their own half. The puck starts at center and spectators can watch the table live.',
  turn: 'Both players move at the same time. Strike the puck toward the opposing goal and defend your own. After a goal, the mallets return to their starting positions and the puck resets on the side that conceded.',
  controls: 'Move your pointer over the table or touch and drag. With keyboard focus on the table, hold the arrow keys or WASD to move. Play pauses if either player loses connection and resumes when both return.',
  example: 'Deflect the puck by angling a strike off a side rail. It earns a point when it crosses the goal line inside the mouth. Outside the mouth, the end rail sends it back into play.',
  win: 'The first player to reach seven goals wins. Both players can choose Rematch to reset the score and play again.',
  diagram: [['●  |  ●', 'One mallet per half'], ['● → ◉', 'Strike the puck'], ['◉ → ]', 'Score through the mouth']],
};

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
