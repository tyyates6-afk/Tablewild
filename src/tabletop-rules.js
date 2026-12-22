export const books = {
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
    "setup": "Players receive territories and three troops in each territory. The map shows your faction and available reinforcements.",
    "turn": "Spend your reserve, then make up to three marches. Move all but one troop to a connected neighbor. In battle, each side adds one die to its troops. Keeps add one defense. Defenders win ties.",
    "controls": "Use the wheel, pinch or + and − to zoom. Drag to pan and Fit map to reset. Tap your lands to reinforce, then tap a source and a highlighted neighbor to march. End turn skips remaining actions.",
    "example": "With five troops in a province, four march to a connected neighbor while one remains behind.",
    "win": "Control 32 of 42 territories (75% rounded up). After round ten, the most territories wins. Tied leaders share victory.",
    "diagram": [
      ["⚑ 5", "Source"],
      ["➜ 4", "March"],
      ["⚑ 1", "Guard stays"]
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
  for (const [key,title] of Object.entries({setup:'Setup',turn:'On your turn',controls:'Controls',example:'Example',win:'How to win'})) {
    if (key === 'example') dialog.append(illustrate(book.diagram));
    const p = document.createElement('p');
    const b = document.createElement('strong');
    b.textContent = title;
    p.append(b,document.createTextNode(book[key]));
    dialog.append(p);
  }
  document.body.append(dialog);
  button.onclick = () => dialog.showModal();
  anchor.append(button);
  return () => { dialog.remove(); button.remove(); };
}
