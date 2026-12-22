import { shuffled } from './deck.js';
import { seated, publicTurn, finish } from './seats.js';
import { requireMove } from './validation.js';

const words = ['sandcastle','lighthouse','volcano','anchor','pirate','pancakes','dragon','compass',
  'cactus','robot','hot air balloon','ladybug','treasure chest','bridge','sword','telescope',
  'snowman','fishing rod','guitar','jellyfish','helicopter','trophy','wizard','mermaid',
  'sleeping bag','skateboard','ghost','tree house','castle','zipper','pineapple','turtle',
  'mountain','cupcake','windmill','spaceship','rainbow','backpack','octopus','unicorn'];
const normalize = text => text.toLowerCase().replace(/[^a-z]/g,'');

function begin(m,now) {
  m.phase = 'play';
  m.actor = m.order[(m.round-1) % m.order.length];
  m.word = m.words.pop();
  m.turn = crypto.randomUUID();
  m.strokes = [];
  m.guesses = [];
  m.guesser = null;
  m.advanceAt = now + 75000;
}

function end(m, now) {
  m.turn = crypto.randomUUID();
  if (m.round === m.order.length * 2) {
    const best = Math.max(...Object.values(m.scores));
    return finish(m,m.order.filter(id => m.scores[id] === best));
  }
  m.advanceAt = now + 6000;
  m.phase = 'result';
}

function move(m,id,a,now) {
  requireMove(m.phase === 'play' && m.order.includes(id), 'Wait for the next drawing.');
  if (id === m.actor) {
    if (a.type === 'undo') return void m.strokes.pop();
    if (a.type === 'clear') { m.strokes = []; return; }
    if (a.type === 'skip') return end(m,now);
    const { points, color, width } = a;
    requireMove(a.type === 'stroke' && Array.isArray(points) && points.length >= 2 && points.length <= 200
      && points.length % 2 === 0 && points.every(n => Number.isInteger(n) && n >= 0 && n <= 1000)
      && [0,1,2,3,4,5,6].includes(color) && [4,10,24].includes(width), 'Invalid brush stroke.');
    requireMove(m.strokes.length < 120, 'Canvas full. Undo a line or clear the page.');
    m.strokes.push({ points, color, width });
    return;
  }
  const text = typeof a.text === 'string' && a.text.trim();
  requireMove(a.type === 'guess' && text && text.length <= 45, 'Enter a short guess.');
  if (normalize(text) === normalize(m.word)) {
    m.scores[id] += 2;
    m.scores[m.actor]++;
    m.guesser = id;
    return end(m,now);
  }
  m.guesses = [...m.guesses.slice(-7),{id,text}];
}

export const sketch = {
  simultaneous: true,
  start(room,round,previous,now) {
    const m = seated(room);
    m.words = shuffled(words);
    begin(m,now);
  },
  next(m,players,now) {
    if (m.phase === 'play') return end(m,now);
    m.round++;
    begin(m,now);
  },
  move,
  view(m,id) {
    return { ...publicTurn(m), word: id === m.actor || m.phase !== 'play' ? m.word : null,
      strokes: m.strokes, guesses: m.guesses, guesser: m.guesser, winners: m.winners };
  },
};
