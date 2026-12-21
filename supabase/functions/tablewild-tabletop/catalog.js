export const goal = 5;
export const colors = ['Rose', 'Tide', 'Mint', 'Gold', 'Iris'];
export const games = [
  { id: 'blanks', title: 'Cards Against People', min: 3, hand: 10, format: 'First to ' + goal + ' points',
    rules: 'Play white cards to complete the black prompt. The judge picks the funniest anonymous answer and passes the role to the next player.' },
  { id: 'relay', title: 'Prism Relay', min: 2, hand: 6, format: 'First to 3 rounds',
    rules: 'Match color or symbol on either pile. Play a Prism to choose a color. Flip reverses play, Leap skips a seat and Surge adds two cards to the next hand. Empty your hand first.' },
  { id: 'holdem', title: 'Texas Hold’em', min: 2, hand: 2, format: 'No limit · Play chips',
    rules: 'Start with 1,000 chips. Blinds are 5 and 10. Make the best five-card hand using your two private cards and the board, or get everyone else to fold. Last stack standing wins.' },
];
export const capacity = 8;
