import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatTranscript } from '../src/chat.js';
import { chatForViewer, makeChatEntry } from '../supabase/functions/tablewild-live/chat-data.js';

const gm = { id: 'gm', name: 'GM' };
const player = { id: '61a08eb0-239b-4569-806f-89edf09615a7', name: 'Player' };
const handout = { id: '56d43842-a242-4aa1-957a-0f876ce01020', title: 'Signal orders', text: 'Meet by the south gate.', shared: true };
const draft = { id: 'e776ab20-323b-4e31-abcb-574fd09e0efa', kind: 'handout', audience: 'public', handoutId: handout.id };

test('handout posts carry a reference and generic text without copying handout content', () => {
  const entry = makeChatEntry(draft, gm, { handouts: [handout] });
  assert.equal(entry.kind, 'text');
  assert.equal(entry.text, 'Shared a handout.');
  for (const viewer of [gm.id, player.id, null]) {
    const [message] = chatForViewer([entry], viewer);
    assert.equal(message.handoutId, handout.id);
    assert.doesNotMatch(JSON.stringify(message), /Signal orders|south gate/);
  }
});

test('only the GM can post a currently shared handout to public chat', () => {
  assert.throws(() => makeChatEntry(draft, player, { handouts: [handout] }), /Only the GM/);
  assert.throws(() => makeChatEntry(draft, gm, { handouts: [{ ...handout, shared: false }] }), /Share this handout/);
  assert.throws(() => makeChatEntry(draft, gm), /Share this handout/);
  assert.throws(() => makeChatEntry({ ...draft, audience: 'whisper' }, gm, { handouts: [handout] }), /Share this handout/);
  const text = makeChatEntry({ ...draft, kind: 'text', text: 'Look here' }, player);
  assert.equal(text.handoutId, undefined);
});

test('a handout transcript uses current visibility instead of the stored message', () => {
  const entry = { ...makeChatEntry(draft, gm, { handouts: [handout] }), kind: 'handout' };
  assert.match(chatTranscript([{ ...entry, handoutTitle: handout.title }]), /Signal orders/);
  assert.match(chatTranscript([entry]), /Handout unavailable/);
  assert.doesNotMatch(chatTranscript([entry]), /Signal orders|south gate/);
});
