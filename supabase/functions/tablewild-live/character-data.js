import { parseActions, slotKey, usedSlotKey } from './action-data.js';
import { validateDiceExpression } from './dice-engine.js';

export const abilities = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
};
export const skills = {
  Acrobatics: 'dex', 'Animal Handling': 'wis', Arcana: 'int', Athletics: 'str', Deception: 'cha',
  History: 'int', Insight: 'wis', Intimidation: 'cha', Investigation: 'int', Medicine: 'wis',
  Nature: 'int', Perception: 'wis', Performance: 'cha', Persuasion: 'cha', Religion: 'int',
  'Sleight of Hand': 'dex', Stealth: 'dex', Survival: 'wis',
};

export const characterIdPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
export const characterByteLimit = 2 * 1024 * 1024;

export const standardClasses = {
  Barbarian: ['str', 'con'], Bard: ['dex', 'cha', 'cha', 'full'], Cleric: ['wis', 'cha', 'wis', 'full'],
  Druid: ['int', 'wis', 'wis', 'full'], Fighter: ['str', 'con'], Monk: ['str', 'dex'],
  Paladin: ['wis', 'cha', 'cha', 'half'], Ranger: ['str', 'dex', 'wis', 'half'], Rogue: ['dex', 'int'],
  Sorcerer: ['con', 'cha', 'cha', 'full'], Warlock: ['wis', 'cha', 'cha', 'pact'], Wizard: ['int', 'wis', 'int', 'full'],
};

function classDefaults(fields) {
  return Object.hasOwn(standardClasses, fields.className) ? standardClasses[fields.className] : [];
}

const fullCasterSlots = [[], [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2],
  [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1]];

export function spellSlots(fields, level) {
  const progression = classDefaults(fields)[3];
  const characterLevel = Number(fields.level || 1);
  let automatic = 0;
  if (progression === 'pact') {
    const pactLevel = Math.min(5, Math.ceil(characterLevel / 2));
    if (level === pactLevel) automatic = characterLevel === 1 ? 1 : characterLevel < 11 ? 2 : characterLevel < 17 ? 3 : 4;
  } else {
    const casterLevel = progression === 'full' ? characterLevel
      : progression === 'half' && characterLevel >= 2 ? Math.ceil(characterLevel / 2) : 0;
    automatic = fullCasterSlots[casterLevel]?.[level - 1] ?? 0;
  }
  const max = Number(fields[slotKey(level)] ?? automatic);
  const used = Math.min(max, Number(fields[usedSlotKey(level)] ?? 0));
  return { max, used, automatic };
}

export const characterFields = {
  name: { label: 'Name', limit: 100 }, playerName: { label: 'Player name', limit: 100 },
  sheetType: { label: 'Sheet type', limit: 20 },
  systemName: { label: 'Game system', limit: 70 },
  className: { label: 'Class', limit: 100 },
  subclass: { label: 'Subclass', limit: 100 }, species: { label: 'Species', limit: 100 },
  background: { label: 'Background', limit: 100 }, alignment: { label: 'Alignment', limit: 70 },
  level: { label: 'Level', min: 1, max: 20 }, xp: { label: 'XP', min: 0, max: 9999999 },
  hp: { label: 'Current HP', min: 0, max: 99999 }, maxHp: { label: 'Max HP', min: 0, max: 99999 },
  tempHp: { label: 'Temp HP', min: 0, max: 99999 }, ac: { label: 'AC', min: 0, max: 999 },
  hitDiceSpent: { label: 'Spent hit dice', min: 0, max: 20 },
  initiative: { label: 'Initiative', min: -99, max: 99 }, speed: { label: 'Speed', limit: 50 },
  proficiency: { label: 'Proficiency', min: 0, max: 99 }, passive: { label: 'Passive perception', min: 0, max: 999 },
  hitDice: { label: 'Hit dice', limit: 70 }, inspiration: { label: 'Inspiration', min: 0, max: 1 },
  deathSuccess: { label: 'Death save successes', min: 0, max: 3 },
  deathFailure: { label: 'Death save failures', min: 0, max: 3 },
  spellAbility: { label: 'Spellcasting ability', limit: 50 }, spellDc: { label: 'Save DC', min: 0, max: 999 },
  spellAttack: { label: 'Spell attack bonus', min: -99, max: 99 },
  actions: { label: 'Sheet actions', limit: 65000 },
  attacks: { label: 'Attacks', limit: 3000, multiline: true },
  features: { label: 'Features and traits', limit: 6000, multiline: true },
  equipment: { label: 'Equipment and treasure', limit: 6000, multiline: true },
  proficiencies: { label: 'Training and languages', limit: 2500, multiline: true },
  currency: { label: 'Currency', limit: 160 },
  spells: { label: 'Spells and slots', limit: 7000, multiline: true },
  personality: { label: 'Personality, ideals, bonds and flaws', limit: 3500, multiline: true },
  appearance: { label: 'Appearance', limit: 2500, multiline: true },
  notes: { label: 'Backstory and notes', limit: 6000, multiline: true },
};

export const saveKey = (ability) => 'save:' + ability;
export const skillKey = (skill) => 'skill:' + skill;
export const customCheckKeys = Array.from({ length: 20 }, (_, index) => `custom-check:${index + 1}`);
export const customCheckLimits = { name: 64, expression: 140, rating: 99999 };
for (const key of customCheckKeys) {
  characterFields[key] = { label: 'Custom check', limit: 1000 };
}
for (let level = 1; level <= 9; level += 1) {
  characterFields[slotKey(level)] = { label: `Level ${level} slot maximum`, min: 0, max: 99 };
  characterFields[usedSlotKey(level)] = { label: `Level ${level} slots used`, min: 0, max: 99 };
}
for (const [key, label] of Object.entries(abilities)) {
  characterFields[key] = { label, min: 1, max: 30 };
  characterFields[saveKey(key)] = { label: label + ' save proficiency', min: 0, max: 1 };
  characterFields[saveKey(key) + ':bonus'] = { label: label + ' save bonus override', min: -99, max: 99 };
}
for (const skill of Object.keys(skills)) {
  characterFields[skillKey(skill)] = { label: skill + ' proficiency', min: 0, max: 2 };
  characterFields[skillKey(skill) + ':bonus'] = { label: skill + ' bonus override', min: -99, max: 99 };
}

export function parseCustomCheck(value) {
  let check;
  try { check = JSON.parse(value); }
  catch { throw new Error('The custom check could not be read.'); }
  const { name, expression = '', rating = null } = check ?? {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > customCheckLimits.name) {
    throw new Error(`Enter a check name of up to ${customCheckLimits.name} characters.`);
  }
  if (typeof expression !== 'string') throw new Error('Enter valid dice notation.');
  const formula = expression.trim();
  if (formula) validateDiceExpression(formula);
  if (rating !== null && (!Number.isSafeInteger(rating) || Math.abs(rating) > customCheckLimits.rating)) {
    throw new Error(`Enter a whole-number rating between ${-customCheckLimits.rating} and ${customCheckLimits.rating}.`);
  }
  if (rating === null && !formula) throw new Error('Enter a rating, a dice expression, or both.');
  return { name: name.trim(), expression: formula, rating };
}

export function normalizeField(key, value) {
  if (!Object.hasOwn(characterFields, key) || typeof value !== 'string') throw new Error('The sheet contains an invalid field.');
  const definition = characterFields[key];
  const text = value.trim();
  if (!text) return '';
  if (definition.limit !== undefined) {
    if (text.length > definition.limit) throw new Error(`${definition.label} is too long.`);
    if (key === 'actions') return JSON.stringify(parseActions(text));
    if (key === 'sheetType' && text !== 'custom') throw new Error('Choose a valid sheet type.');
    if (key.startsWith('custom-check:')) return JSON.stringify(parseCustomCheck(text));
    return text;
  }
  const number = Number(text);
  if (!/^[+-]?\d+$/.test(text) || !Number.isSafeInteger(number) || number < definition.min || number > definition.max) {
    throw new Error(`${definition.label} must be a whole number from ${definition.min} to ${definition.max}.`);
  }
  return String(number);
}

export function parseCharacter(entry) {
  const { id, ownerId, fields } = entry ?? {};
  if (typeof id !== 'string' || !characterIdPattern.test(id)
    || (ownerId !== null && (typeof ownerId !== 'string' || !characterIdPattern.test(ownerId)))
    || !fields || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new Error('The character sheet is invalid.');
  }
  const clean = Object.fromEntries(Object.entries(fields)
    .map(([key, value]) => [key, normalizeField(key, value)])
    .filter(([, value]) => value !== ''));
  if (!clean.name) throw new Error('Enter a character name.');
  if (clean.sheetType !== 'custom' && (clean.systemName || customCheckKeys.some((key) => clean[key]))) {
    throw new Error('Use a custom-system sheet for game system and custom checks.');
  }
  return { id, ownerId, fields: clean };
}

export function parseCharacters(entries) {
  if (!Array.isArray(entries) || entries.length > 100) throw new Error('A campaign can have up to 100 character sheets.');
  const characters = entries.map(parseCharacter);
  if (new Set(characters.map(({ id }) => id)).size !== characters.length) throw new Error('The campaign contains duplicate character sheets.');
  if (new TextEncoder().encode(JSON.stringify(characters)).length > characterByteLimit) {
    throw new Error('The character sheets are too large for this campaign.');
  }
  return characters;
}

export function tokenControllerId(token, characters = []) {
  if (!token || token.gmOnly) return null;
  if (token.characterId) return characters.find(({ id }) => id === token.characterId)?.ownerId ?? null;
  return token.controllerId ?? null;
}

export function modifier(fields, ability) {
  return fields[ability] ? Math.floor((Number(fields[ability]) - 10) / 2) : 0;
}

export function proficiencyBonus(fields) {
  return fields.proficiency === undefined ? 2 + Math.floor((Number(fields.level || 1) - 1) / 4) : Number(fields.proficiency);
}

export function checkBonus(fields, key, ability) {
  return fields[key + ':bonus'] === undefined
    ? modifier(fields, ability) + checkTraining(fields, key) * proficiencyBonus(fields)
    : Number(fields[key + ':bonus']);
}

export function checkTraining(fields, key) {
  return Number(fields[key] ?? (key.startsWith('save:') && classDefaults(fields).slice(0, 2).includes(key.slice(5)) ? 1 : 0));
}

export function spellcastingAbility(fields) {
  if (!fields.spellAbility) return classDefaults(fields)[2] ?? '';
  const value = fields.spellAbility.toLowerCase();
  return Object.entries(abilities).find(([key, name]) => value === key || value === name.toLowerCase())?.[0] ?? '';
}
