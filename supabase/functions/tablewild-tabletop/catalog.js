export const goal = 5;
export const colors = ['Rose', 'Tide', 'Mint', 'Gold', 'Iris'];
export const games = [
  { id: 'blanks', title: 'Cards Against People', min: 3, hand: 10, format: 'First to ' + goal + ' points',
    rules: 'Play white cards to complete the black prompt. The judge picks the funniest anonymous answer and passes the role to the next player.' },
  { id: 'relay', title: 'Prism Relay', min: 2, hand: 6, format: 'First to 3 rounds',
    rules: 'Match color or symbol on either pile. Play a Prism to choose a color. Flip reverses play, Leap skips a seat and Surge adds two cards to the next hand. Empty your hand first.' },
  { id: 'holdem', title: 'Texas Hold’em', min: 2, hand: 2, format: 'No limit · Play chips',
    rules: 'Start with 1,000 chips. Blinds are 5 and 10. Make the best five-card hand using your two private cards and the board, or get everyone else to fold. Last stack standing wins.' },
  { id: 'blackjack', title: '21', min: 1, format: 'Blackjack · 10 hands',
    rules: 'Beat the dealer without going over 21. Start with 100 play chips and stake 10 each hand. Blackjack pays 3 to 2. The dealer stands on soft 17. Most chips after ten hands wins.' },
  { id: 'lier', title: 'LIER', min: 3, format: 'Bluff · Empty your hand',
    rules: 'Play 1–4 cards face down claiming the required rank, from ace through king. Anyone else can call LIER. The bluffer or the mistaken challenger takes the pile. Empty your hand and survive the challenge to win.' },
  { id: 'market', title: 'Market Dominance', min: 2, format: 'Property trading · 8 rounds',
    rules: 'Choose a route through twelve businesses. Buy, auction, upgrade or negotiate a takeover. Matching districts boost rent. Earn 25 per turn. Highest cash plus property value after eight rounds wins.' },
];
export const capacity = 8;
