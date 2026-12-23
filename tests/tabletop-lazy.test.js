import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { games } from '../supabase/functions/tablewild-tabletop/catalog.js';
import { books } from '../src/tabletop-rules.js';
import { loadGame } from '../src/tabletop-games.js';

test('lobby static import graph excludes game renderers', () => {
  const seen = new Set();
  const scan = url => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const source = readFileSync(url, 'utf8');
    for (const m of source.matchAll(/(?:from\s*|import\s+)['"](\.[^'"]+)['"]/g)) scan(new URL(m[1],url));
  };
  scan(new URL('../src/tabletop.js',import.meta.url));
  for (const name of ['tabletop-war','tabletop-chicken-foot','tabletop-hand-and-foot','tabletop-pool','tabletop-air-hockey','tabletop-purrgatory','tabletop-carpetball','tabletop-hex-settlement','tabletop-boards','tabletop-party','tabletop-more','tabletop-ink']) {
    assert.ok(![...seen].some(url=>url.endsWith('/'+name+'.js')), name);
  }
});

test('all rulebooks are present without eagerly importing renderers', () => {
  for (const {id,title} of [...games,{id:'color',title:'Color Clash'}]) {
    assert.equal(books[id].title,title);
    for(const field of ['setup','turn','controls','example','win'])assert.ok(books[id][field]?.length>10,id+' '+field);
    assert.equal(books[id].diagram.length,3);
  }
});

test('every game renderer imports on demand, with concurrent requests deduplicated', async () => {
  const a=loadGame('war'), b=loadGame('war');
  assert.equal(a,b);
  await a;
  await Promise.all(games.map(g=>loadGame(g.id)));
  await Promise.all(games.map(g=>loadGame(g.id)));
  await assert.rejects(loadGame('not-a-game'), /Unknown tabletop game/);
});
