import { actionAmount, criticalFormula, parseActions, usedSlotKey, withBonus } from './action-data.js';
import { abilities, characterIdPattern, modifier, proficiencyBonus, spellcastingAbility, spellSlots, tokenControllerId } from './character-data.js';
import { adjustTokenHealth, tokenHealth } from './combat-data.js';
import { parseConditions } from './conditions-data.js';
import { evaluateRoll, normalizePlayerColor } from './dice-engine.js';

const audiences = ['public', 'gm', 'blind', 'self'];
const restActions = { 'rest:short': 'Short rest', 'rest:long': 'Long rest' };
const classHitDice = {
  barbarian: 12, bard: 8, cleric: 8, druid: 8, fighter: 10, monk: 8,
  paladin: 10, ranger: 10, rogue: 8, sorcerer: 6, warlock: 8, wizard: 6,
};
const randomWord = new Uint32Array(1);
const randomRoll = () => crypto.getRandomValues(randomWord)[0] / 4294967296;

export function hitDicePool(fields) {
  const notation = fields.hitDice?.trim() ?? '';
  const declared = notation.match(/^(?:(\d+)\s*)?d(6|8|10|12)$/i);
  const className = fields.className?.trim().toLowerCase();
  const classSize = Object.hasOwn(classHitDice, className) ? classHitDice[className] : 0;
  const size = declared ? Number(declared[2]) : classSize;
  const explicitCount = declared?.[1] ?? (/^\d+$/.test(notation) ? notation : undefined);
  const total = size ? Math.min(20, Number(explicitCount ?? fields.level ?? 1)) : 0;
  return { size, total, available: total - Math.min(total, Number(fields.hitDiceSpent ?? 0)) };
}

function restSheet(table, input, author, character, random) {
  if (input.audience !== 'self' || character.fields.sheetType === 'custom') throw new Error('Use your 5e sheet to take a private rest.');
  const label = restActions[input.actionId];
  const long = input.actionId === 'rest:long';
  const diceToSpend = input.hitDice ?? 0;
  const fields = { ...character.fields };
  const pool = hitDicePool(fields);
  if (!Number.isInteger(diceToSpend) || diceToSpend < 0 || diceToSpend > pool.available || (long && diceToSpend)) {
    throw new Error('Choose a number of hit dice available for this rest.');
  }
  const maxHp = Number(fields.maxHp ?? 0);
  if (diceToSpend && !maxHp) throw new Error('Set maximum HP on your sheet before spending hit dice.');

  let slotsRestored = 0;
  for (let level = 1; level <= 9; level += 1) {
    const { automatic, used } = spellSlots(fields, level);
    const isPactSlot = fields.className === 'Warlock' && automatic > 0;
    const key = usedSlotKey(level);
    if ((long || isPactSlot) && Number(fields[key])) {
      fields[key] = '0';
      slotsRestored += used;
    }
  }
  const spent = pool.total - pool.available;
  const regained = long ? Math.min(spent, Math.max(1, Math.floor(pool.total / 2))) : 0;
  if (diceToSpend || regained) fields.hitDiceSpent = String(spent + diceToSpend - regained);
  const con = modifier(fields, 'con');
  let healing = 0;
  for (let die = 0; die < diceToSpend; die += 1) {
    healing += Math.max(0, evaluateRoll(`d${pool.size}`, { random }).total + con);
  }
  const currentSheetHp = Math.min(maxHp, Number(fields.hp ?? maxHp));
  const sheetHp = long ? maxHp : Math.min(maxHp, currentSheetHp + healing);
  if ((long || diceToSpend) && maxHp) fields.hp = String(sheetHp);
  if (long && Number(fields.tempHp)) fields.tempHp = '0';

  let tokens = table.tokens;
  if ((long || healing) && tokens?.some(({ characterId }) => characterId === character.id)) {
    tokens = tokens.map((token) => {
      if (token.characterId !== character.id) return token;
      const { hp, maxHp: tokenMax } = tokenHealth(token, character);
      if (!tokenMax) return token;
      return { ...token, maxHp: tokenMax, hp: long ? tokenMax : Math.min(tokenMax, hp + healing) };
    });
  }
  const slotText = slotsRestored ? `${slotsRestored} spell ${slotsRestored === 1 ? 'slot' : 'slots'} restored` : '';
  const hitDieText = regained ? `${regained} hit ${regained === 1 ? 'die' : 'dice'} regained`
    : diceToSpend ? `${diceToSpend} hit ${diceToSpend === 1 ? 'die' : 'dice'} spent` : '';
  const hpRestored = sheetHp - currentSheetHp;
  const healingText = hpRestored ? `${hpRestored} HP restored` : '';
  const effects = [healingText, slotText, hitDieText].filter(Boolean);
  const text = effects.length ? `${label} · ${effects.join(' · ')}` : `${label} completed.`;
  return {
    entry: { id: input.id, at: Date.now(), audience: 'self', authorId: author.id, authorName: author.name,
      speakerName: fields.name, kind: 'text', text },
    characters: table.characters.map((item) => item === character ? { ...item, fields } : item),
    ...(tokens !== table.tokens && { tokens }),
  };
}

export function explainAction(action) {
  return [action.attack && `Attack ${action.attack.total}${action.natural === 20 ? ' (critical)' : action.natural === 1 ? ' (natural 1)' : ''}`,
    action.save && `${action.save.ability} save DC ${action.save.dc}`,
    action.amount && `${Math.max(0, action.amount.total)} ${action.outcome === 'heal' ? 'healing' : 'damage'}`,
    action.condition && `${action.condition}${action.rounds ? ` (${action.rounds} rounds)` : ''}`,
    action.slot && `Level ${action.slot} slot spent`, action.initiative && `Initiative ${action.initiative.total}`].filter(Boolean).join(' · ');
}

export function runSheetAction(table, input, author, random = randomRoll) {
  const { id, audience, characterId, actionId, tokenId, sceneId, mapVersion } = input ?? {};
  if (typeof id !== 'string' || !characterIdPattern.test(id) || !audiences.includes(audience) || typeof actionId !== 'string') {
    throw new Error('Choose a valid action and roll visibility.');
  }
  const isInitiative = actionId === 'initiative';
  const character = (table.characters ?? []).find((item) => item.id === characterId);
  const initiativeToken = isInitiative && tokenId ? table.tokens?.find((item) => item.id === tokenId) : null;
  if (!author.id || (character ? author.id !== 'gm' && character.ownerId !== author.id
    : !initiativeToken || initiativeToken.characterId || (author.id !== 'gm' && tokenControllerId(initiativeToken, table.characters) !== author.id))) {
    return null;
  }
  if (character && Object.hasOwn(restActions, actionId)) return restSheet(table, input, author, character, random);

  let fields = character?.fields ?? {};
  const originalFields = fields;
  let tokens = table.tokens;
  const config = isInitiative ? null : parseActions(fields.actions).find((item) => item.id === actionId);
  if (!isInitiative && !config) throw new Error('That action is no longer on the character sheet.');
  const label = config?.name ?? 'Initiative';
  const action = {};
  const diceColor = normalizePlayerColor(author.color) ?? normalizePlayerColor(input.diceColor);
  const d20 = (bonus) => evaluateRoll(withBonus('d20', bonus), { mode: input.mode, random });

  if (isInitiative) {
    action.initiative = d20(Number(fields.initiative ?? modifier(fields, 'dex')));
    if (tokenId && audience === 'public') {
      if ((sceneId ?? null) !== (table.sceneId ?? null) || (mapVersion ?? null) !== (table.mapVersion ?? null)) {
        throw new Error('The scene changed. Roll initiative again on the current map.');
      }
      if (!initiativeToken || (initiativeToken.characterId ?? null) !== (character?.id ?? null)
        || author.id !== 'gm' && tokenControllerId(initiativeToken, table.characters) !== author.id) {
        throw new Error('Select a token linked to this character.');
      }
      tokens = tokens.map((item) => item === initiativeToken ? { ...item, initiative: action.initiative.total } : item);
    }
  } else {
    if (config.level) {
      const castAt = input.castAt ?? 0;
      const slotLevels = Array.from({ length: 10 - config.level }, (_, i) => config.level + i);
      const available = (level) => {
        const { used, max } = spellSlots(fields, level);
        return used < max;
      };
      const slot = castAt ? slotLevels.find((level) => level === castAt && available(level)) : slotLevels.find(available);
      if (!slot) throw new Error(castAt ? 'That spell slot is unavailable.' : 'No spell slot is available for this spell.');
      fields = { ...fields, [usedSlotKey(slot)]: String(spellSlots(fields, slot).used + 1) };
      action.slot = slot;
    }
    const ability = config.ability === 'spell' ? spellcastingAbility(fields) : config.ability;
    const abilityMod = ability ? modifier(fields, ability) : 0;
    const proficiency = proficiencyBonus(fields);
    if (config.resolution === 'attack') {
      const automatic = abilityMod + (config.proficient ? proficiency : 0);
      const override = config.ability === 'spell' ? fields.spellAttack : undefined;
      action.attack = d20(Number(config.bonus ?? override ?? automatic));
      action.natural = action.attack.dice.find((die) => die.kept)?.value;
    } else if (config.resolution === 'save') {
      action.save = { key: config.save, ability: abilities[config.save], dc: Number(config.bonus ?? fields.spellDc ?? 8 + proficiency + abilityMod) };
    }
    const missed = action.natural === 1;
    if (config.formula && !missed) {
      const formula = action.natural === 20 && config.outcome === 'damage' ? criticalFormula(config.formula) : config.formula;
      action.amount = actionAmount(withBonus(formula, config.addAbility ? abilityMod : 0), { random });
      action.outcome = config.outcome;
    }
    if (config.condition && !missed) {
      action.condition = config.condition;
      if (config.rounds) action.rounds = config.rounds;
    }
    if (config.text) action.text = config.text;
    if (config.rulingTitle) action.rulingTitle = config.rulingTitle;
    if (config.ruling) action.ruling = config.ruling;
    if (config.rulingDate) action.rulingDate = config.rulingDate;
    action.sceneId = table.sceneId ?? null;
    action.mapVersion = table.mapVersion ?? null;
  }
  const result = action.initiative ?? action.attack ?? action.amount;
  if (result && diceColor) result.color = diceColor;
  const entry = { id, at: Date.now(), audience, authorId: author.id, authorName: author.name,
    speakerName: character?.fields.name ?? initiativeToken.name, label, action,
    ...(result ? { kind: 'roll', result } : { kind: 'text', text: [label, explainAction(action), action.text].filter(Boolean).join(' · ') }),
  };
  return { entry, ...(fields !== originalFields && { characters: table.characters.map((item) => item === character ? { ...item, fields } : item) }),
    ...(tokens !== table.tokens && { tokens }) };
}

export function applySheetAction(table, entry, { tokenId, portion }) {
  const action = entry?.action;
  if (!action || !(action.amount || action.condition) || !['full', 'half', 'condition'].includes(portion)) {
    throw new Error('Choose damage, healing, or a condition from an action.');
  }
  if ((table.sceneId ?? null) !== action.sceneId || (table.mapVersion ?? null) !== action.mapVersion) {
    throw new Error('Open the scene where this action was used.');
  }
  const target = (table.tokens ?? []).find(({ id }) => id === tokenId);
  if (!target) throw new Error('Select a token on this scene.');
  if ((action.applied ?? []).includes(tokenId)) return null;
  if (portion === 'half' && (action.outcome !== 'damage' || !action.amount || !action.save)
    || portion === 'condition' && !action.condition) throw new Error('This action has no matching outcome.');
  let patch = {};
  if (portion !== 'condition' && action.amount) {
    const amount = Math.max(0, Math.floor(action.amount.total / (portion === 'half' ? 2 : 1)));
    patch = adjustTokenHealth(table, tokenId, amount, action.outcome === 'heal' ? 'heal' : 'damage');
  }
  if (action.condition && portion !== 'half') {
    const existing = (target.conditions ?? []).find((item) => item.name.toLowerCase() === action.condition.toLowerCase());
    const conditions = parseConditions([...(target.conditions ?? []).filter((item) => item !== existing), {
      id: existing?.id ?? entry.id, name: action.condition, stacks: existing?.stacks,
      ...(action.rounds && { roundsRemaining: action.rounds }),
    }]);
    patch.tokens = (patch.tokens ?? table.tokens).map((token) => token.id === tokenId ? { ...token, conditions } : token);
  }
  return {
    entry: { ...entry, action: { ...action, applied: [...(action.applied ?? []), tokenId] } },
    ...patch,
  };
}
