import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatForViewer } from '../supabase/functions/tablewild-live/chat-data.js';
import { parseCharacter } from '../supabase/functions/tablewild-live/character-data.js';
import { hitDicePool, runSheetAction } from '../supabase/functions/tablewild-live/sheet-actions.js';

const characterId = '951a8d46-82aa-4c3c-a6d7-be918a3bbceb';
const playerId = '9127ef77-ba16-47e6-90b8-6ec1bcffd185';
const player = { id: playerId, name: 'Player' };
const gm = { id: 'gm', name: 'GM' };
const input = { id: 'be95b9a5-4066-4b45-83a5-838150608802', characterId, audience: 'self' };

function roster(overrides) {
  const fields = {
    name: 'Ilar', className: 'Warlock', level: '3', hp: '3', maxHp: '17', tempHp: '4', con: '14',
    'slot:1': '1', 'slot-used:1': '1', 'slot-used:2': '2', hitDiceSpent: '1', ...overrides,
  };
  return {
    characters: [parseCharacter({ id: characterId, ownerId: playerId, fields })],
    tokens: [{ id: 'ilar', characterId, hp: 3, maxHp: 17 }, { id: 'perch', hp: 3, maxHp: 20 }],
  };
}

test('a short rest heals from spent hit dice, retains temp HP, and refreshes only Pact Magic slots', () => {
  const table = roster();
  const result = runSheetAction(table, { ...input, actionId: 'rest:short', hitDice: 1 }, player, () => 0.5);
  const fields = result.characters[0].fields;
  assert.equal(fields.hp, '10');
  assert.equal(fields.tempHp, '4');
  assert.equal(fields.hitDiceSpent, '2');
  assert.equal(fields['slot-used:1'], '1');
  assert.equal(fields['slot-used:2'], '0');
  assert.equal(result.tokens[0].hp, 10);
  assert.equal(result.tokens[1], table.tokens[1]);
  assert.equal(table.characters[0].fields.hp, '3');
  assert.match(result.entry.text, /7 HP restored.*2 spell slots restored.*1 hit die spent/);
  assert.deepEqual(chatForViewer([result.entry], gm.id), []);
  assert.equal(chatForViewer([result.entry], playerId).length, 1);
});

test('a 2014 long rest restores HP and spell slots, clears temp HP, and regains up to half the hit dice', () => {
  const table = roster({ className: 'Wizard', level: '5', hitDiceSpent: '4' });
  const result = runSheetAction(table, { ...input, actionId: 'rest:long' }, gm);
  assert.equal(result.characters[0].fields.hp, '17');
  assert.equal(result.characters[0].fields.tempHp, '0');
  assert.equal(result.characters[0].fields.hitDiceSpent, '2');
  assert.equal(result.characters[0].fields['slot-used:1'], '0');
  assert.equal(result.characters[0].fields['slot-used:2'], '0');
  assert.equal(result.tokens[0].hp, 17);
  assert.match(result.entry.text, /2 hit dice regained/);

  const novice = roster({ level: '1', hitDiceSpent: '1' });
  const noviceRest = runSheetAction(novice, { ...input, actionId: 'rest:long' }, player);
  assert.equal(noviceRest.characters[0].fields.hitDiceSpent, '0');
});

test('rest honors character ownership and prevents spending dice that are unavailable', () => {
  const table = roster({ con: '1' });
  const rest = { ...input, actionId: 'rest:short', hitDice: 1 };
  assert.equal(runSheetAction(table, rest, { id: crypto.randomUUID(), name: 'Other player' }), null);
  assert.throws(() => runSheetAction(table, { ...rest, audience: 'public' }, player), /private rest/);
  assert.throws(() => runSheetAction(roster({ sheetType: 'custom' }), rest, player), /5e sheet/);
  assert.throws(() => runSheetAction(table, { ...rest, hitDice: 3 }, player), /hit dice available/);
  const result = runSheetAction(table, rest, player, () => 0);
  assert.equal(result.characters[0].fields.hp, '3');
  assert.equal(result.characters[0].fields.hitDiceSpent, '2');
  assert.equal(result.tokens, undefined);
});

test('hit-die pools use a supported class, single-die notation, or a manually specified total', () => {
  assert.deepEqual(hitDicePool({ className: 'Fighter', level: '3' }), { size: 10, total: 3, available: 3 });
  assert.deepEqual(hitDicePool({ className: 'Custom', hitDice: '5d8', hitDiceSpent: '2' }), { size: 8, total: 5, available: 3 });
  assert.deepEqual(hitDicePool({ className: 'Ranger', hitDice: '2', hitDiceSpent: '1' }), { size: 10, total: 2, available: 1 });
  assert.deepEqual(hitDicePool({ className: 'constructor' }), { size: 0, total: 0, available: 0 });
});
