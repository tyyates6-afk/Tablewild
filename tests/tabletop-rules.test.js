import test from 'node:test';
import assert from 'node:assert/strict';
import { games } from '../supabase/functions/tablewild-tabletop/catalog.js';
import { books } from '../src/tabletop-rules.js';

test('every game and Color Clash have complete illustrated rulebooks', () => {
  assert.equal(new Set(games.map(game => game.id)).size, games.length);
  for (const {id,title} of [...games,{id:'color',title:'Color Clash'}]) {
    assert.equal(books[id].title,title);
    for (const field of ['setup','turn','controls','example','win']) assert.ok(books[id][field]?.length > 10,id+' '+field);
    assert.equal(books[id].diagram.length,3);
  }
});
