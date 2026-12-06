import { getDocument, GlobalWorkerOptions } from '../vendor/pdfjs/pdf.min.mjs';
import { abilities, characterFields, modifier, normalizeField, proficiencyBonus, saveKey, skillKey, skills } from '../supabase/functions/tablewild-live/character-data.js';
import { parseActions, slotKey, usedSlotKey } from '../supabase/functions/tablewild-live/action-data.js';

GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const normalizeName = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const aliases = {
  name: ['CharacterName', 'Character Name 2', 'Name of Character', 'Character'],
  playerName: ['Player Name'],
  className: ['Class', 'Character Class', 'Class Level', 'Class and Level'],
  subclass: ['Subclass'], species: ['Species', 'Race', 'Ancestry'],
  background: ['Background'], alignment: ['Alignment'], level: ['Level', 'Character Level'],
  xp: ['XP', 'Experience Points'], hp: ['HP Current', 'Current HP', 'Current Hit Points', 'HP'],
  maxHp: ['HP Max', 'Max HP', 'Hit Point Maximum', 'Maximum Hit Points', 'HP Maximum'],
  tempHp: ['HP Temp', 'Temp HP', 'Temporary Hit Points'], ac: ['AC', 'Armor Class'],
  initiative: ['Initiative', 'Initiative Bonus'], speed: ['Speed', 'Walking Speed'],
  proficiency: ['ProfBonus', 'Proficiency Bonus', 'Proficiency'],
  passive: ['Passive', 'Passive Perception', 'Passive Wisdom Perception'],
  hitDice: ['HD', 'Hit Dice', 'HD Total', 'Hit Dice Total'],
  inspiration: ['Inspiration', 'Heroic Inspiration'],
  deathSuccess: ['Death Save Successes', 'Death Saves Successes'],
  deathFailure: ['Death Save Failures', 'Death Saves Failures'],
  spellAbility: ['Spellcasting Ability', 'SpellcastingAbility 2', 'Spell Ability'],
  spellDc: ['SpellSaveDC', 'SpellSaveDC 2', 'Save DC'],
  spellAttack: ['SpellAtkBonus', 'SpellAtkBonus 2', 'Spell Attack Bonus'],
};

function formReader(objects) {
  const entries = Object.entries(objects ?? {});
  const fields = new Map();
  for (const [name, widgets] of entries) {
    for (const key of [name.split('.').at(-1), name]) {
      const normalized = normalizeName(key);
      const widget = widgets.find((item) => item.value != null && String(item.value).trim() && item.value !== 'Off');
      const value = widget?.type === 'checkbox' || widget?.type === 'radiobutton' ? '1' : String(widget?.value ?? '').trim();
      if (!fields.get(normalized)) fields.set(normalized, value);
    }
  }
  function read(...names) {
    return names.map((name) => fields.get(normalizeName(name))).find(Boolean) ?? '';
  }
  return { read, fields };
}

function setField(fields, key, value) {
  if (!value) return;
  const { limit } = characterFields[key];
  try {
    fields[key] = normalizeField(key, limit ? String(value).slice(0, limit) : String(value));
  } catch {
    // PDFs can contain arbitrary text in numeric fields. Leave those fields editable.
  }
}

function line(label, value) {
  return value ? `${label}: ${value}` : '';
}

function append(fields, key, lines) {
  setField(fields, key, lines.filter(Boolean).join('\n'));
}

export function mapCharacterFields(objects) {
  const { read, fields: pdf } = formReader(objects);
  if (!pdf.size) throw new Error('This PDF has no fillable fields. Use a fillable D&D sheet or create the character manually.');
  const fields = {};
  for (const [key, names] of Object.entries(aliases)) setField(fields, key, read(...names));
  if (!fields.name) throw new Error('Enter the character name in the fillable PDF and save it before importing.');
  if (![...aliases.className, ...aliases.hp, ...aliases.ac, 'STR', 'Strength Score'].some((name) => pdf.has(normalizeName(name)))) {
    throw new Error('The PDF fields do not match a supported D&D character sheet.');
  }

  const combinedClass = read('Class Level', 'Class and Level');
  const classic = pdf.has('checkbox40') && pdf.has('slotstotal19') && pdf.has('classlevel');
  const classAndLevel = /^(.+?)[\s,]+(1[0-9]|20|[1-9])$/.exec(combinedClass);
  if (classAndLevel && !fields.level) {
    setField(fields, 'className', classAndLevel[1]);
    setField(fields, 'level', classAndLevel[2]);
  }
  const saveChecks = [11, 18, 19, 20, 21, 22];
  for (const [index, [key, label]] of Object.entries(abilities).entries()) {
    const short = key.toUpperCase();
    const ambiguous = read(short);
    const possibleModifier = read(short + 'mod', label + ' modifier');
    const swapped = ambiguous && possibleModifier && Number(possibleModifier) >= 1
      && Number(ambiguous) === Math.floor((Number(possibleModifier) - 10) / 2);
    setField(fields, key, read(label + ' score', short + ' score', label, short + ' ability') || (swapped ? possibleModifier : ambiguous));

    const save = saveKey(key);
    const checked = classic && read('Check Box ' + saveChecks[index]);
    setField(fields, save, checked || read(short + ' save proficiency', label + ' save proficiency') ? '1'
      : classic && pdf.has(normalizeName('Check Box ' + saveChecks[index])) ? '0' : '');
    setField(fields, save + ':bonus', read('ST ' + short, 'ST ' + label, label + ' save', short + ' saving throw', label + ' saving throw', short + ' save bonus'));
  }
  for (const [index, [skill, ability]] of Object.entries(skills).entries()) {
    const key = skillKey(skill);
    const checked = classic && read('Check Box ' + (23 + index));
    const proficiency = read(skill + ' expertise') ? '2' : checked || read(skill + ' proficiency') ? '1' : '';
    setField(fields, key, proficiency);
    const namedBonus = read(skill, skill + ' bonus', skill + ' ' + ability);
    setField(fields, key + ':bonus', namedBonus || (skill === 'Animal Handling' ? read('Animal') : ''));
  }
  for (const [key, ability, max] of [
    ...Object.keys(abilities).map((ability) => [saveKey(ability), ability, 1]),
    ...Object.entries(skills).map(([skill, ability]) => [skillKey(skill), ability, 2]),
  ]) {
    const override = fields[key + ':bonus'];
    if (override === undefined || !fields[ability]) continue;
    const rank = (Number(override) - modifier(fields, ability)) / proficiencyBonus(fields);
    if (Number.isInteger(rank) && rank >= 0 && rank <= max
      && (fields[key] === undefined || Number(fields[key]) === rank || (classic && max === 2 && fields[key] === '1' && rank === 2))) {
      fields[key] = String(rank);
      delete fields[key + ':bonus'];
    }
  }
  if (classic) {
    for (const [key, boxes] of [['deathSuccess', [12, 13, 14]], ['deathFailure', [15, 16, 17]]]) {
      const count = boxes.filter((box) => read('Check Box ' + box)).length;
      if (count) setField(fields, key, String(count));
    }
    if (/^(?:yes|x|true)$/i.test(read('Inspiration'))) setField(fields, 'inspiration', '1');
  }

  const weaponActions = [];
  const weaponRows = Array.from({ length: 6 }, (_, index) => {
    const row = index + 1;
    const name = read(`Wpn Name ${row}`, `Weapon Name ${row}`, `Weapon ${row} Name`) || (row === 1 ? read('Wpn Name') : '');
    const attack = read(`Wpn${row} AtkBonus`, `Weapon ${row} Attack`);
    const damage = read(`Wpn${row} Damage`, `Weapon ${row} Damage`);
    const attackBonus = /^[+−-]?\d{1,2}$/.test(attack.trim()) ? Number(attack.replace('−', '-')) : null;
    const formula = /^\s*((?:\d*d\d+|\d+)(?:\s*[+−-]\s*(?:\d*d\d+|\d+))*)\b/i.exec(damage)?.[1];
    if (name && attackBonus !== null && formula) {
      try {
        const action = { id: crypto.randomUUID(), name, kind: 'weapon', resolution: 'attack', ability: '',
          bonus: attackBonus, outcome: 'damage', level: 0, formula, text: damage === formula ? '' : damage };
        weaponActions.push(...parseActions(JSON.stringify([action])));
      } catch { /* Preserve the original weapon row as notes. */ }
    }
    return name && [name, attack, damage].filter(Boolean).join(' / ');
  });
  if (weaponActions.length) setField(fields, 'actions', JSON.stringify(weaponActions));
  append(fields, 'attacks', [...weaponRows, read('AttacksSpellcasting', 'Attacks and Spellcasting', 'Attacks')]);
  append(fields, 'features', [read('Features and Traits', 'FeaturesTraits', 'Class Features'), read('Feat Traits', 'Additional Features and Traits', 'Feat+Traits'), read('Species Traits'), read('Feats')]);
  append(fields, 'equipment', [read('Equipment'), line('Treasure', read('Treasure'))]);
  append(fields, 'proficiencies', [read('ProficienciesLang', 'Other Proficiencies and Languages', 'Equipment Training and Proficiencies'), line('Languages', read('Languages'))]);
  setField(fields, 'currency', ['CP', 'SP', 'EP', 'GP', 'PP'].flatMap((unit) => read(unit) ? [`${read(unit)} ${unit.toLowerCase()}`] : []).join(', '));
  append(fields, 'personality', [
    read('PersonalityTraits', 'Personality Traits', 'Personality'),
    line('Ideals', read('Ideals')), line('Bonds', read('Bonds')), line('Flaws', read('Flaws')),
  ]);
  append(fields, 'appearance', [
    read('Character Appearance', 'Appearance'),
    ...['Age', 'Height', 'Weight', 'Eyes', 'Skin', 'Hair'].map((key) => line(key, read(key))),
  ]);
  append(fields, 'notes', [read('Backstory', 'Character Backstory', 'Notes'), line('Faction', read('Faction Name')), line('Allies and organizations', read('Allies', 'Allies and Organizations'))]);
  const spellSlots = Array.from({ length: 9 }, (_, index) => {
    const level = index + 1;
    const pdfSlotKey = classic ? 19 + index : level;
    const total = read('Slots Total ' + pdfSlotKey, 'Spell Slots ' + level, 'Level ' + level + ' Slots Total');
    const expended = classic
      ? read('Slots Remaining ' + pdfSlotKey)
      : read('Slots Expended ' + level, 'Level ' + level + ' Slots Expended');
    const remaining = classic ? '' : read('Slots Remaining ' + level);
    setField(fields, slotKey(level), total);
    if (/^\d+$/.test(expended)) setField(fields, usedSlotKey(level), expended);
    else if (/^\d+$/.test(total) && /^\d+$/.test(remaining)) {
      setField(fields, usedSlotKey(level), String(Math.max(0, Number(total) - Number(remaining))));
    }
    return total && `Level ${level} slots: ${total}${expended ? ' (' + expended + ' expended)' : ''}${remaining ? ' (' + remaining + ' remaining)' : ''}`;
  });
  const spells = [...pdf.entries()].filter(([key, value]) => /^spells(?:[a-z]*\d+|\d+name)$/.test(key) && value)
    .sort(([left], [right]) => left.localeCompare(right, undefined, { numeric: true })).map(([, value]) => value);
  append(fields, 'spells', [...spellSlots, read('Prepared Spells', 'Spells', 'Known Spells'), ...new Set(spells)]);
  return fields;
}

export async function importCharacterPdf(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('Choose a PDF smaller than 25 MB.');
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false, isEvalSupported: false });
  try {
    const document = await task.promise;
    return mapCharacterFields(await document.getFieldObjects());
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('Unlock the PDF before importing.');
    if (error.name === 'InvalidPDFException') throw new Error('This file could not be read as a PDF.');
    throw error;
  } finally {
    await task.destroy();
  }
}
