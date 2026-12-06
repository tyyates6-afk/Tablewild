import { actionAmount, criticalFormula, parseActions, usedSlotKey, withBonus } from './action-data.js';
import { abilities, characterIdPattern, modifier, proficiencyBonus, spellcastingAbility, spellSlots, tokenControllerId } from './character-data.js';
import { parseConditions } from './conditions-data.js';
import { evaluateRoll, normalizePlayerColor } from './dice-engine.js';

const audiences = ['public', 'gm', 'blind', 'self'];
const randomWord = new Uint32Array(1);
const randomRoll = () => crypto.getRandomValues(randomWord)[0] / 4294967296;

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
  const updated = { ...target };
  const character = table.characters?.find(({ id }) => id === target.characterId);
  let fields = character?.fields;
  if (portion !== 'condition' && action.amount) {
    const max = target.maxHp ?? Number(fields?.maxHp || 0);
    if (!max) throw new Error('Set a maximum HP on the target token or its sheet first.');
    const current = target.maxHp != null ? target.hp ?? max : Number(fields?.hp ?? max);
    const amount = Math.max(0, Math.floor(action.amount.total / (portion === 'half' ? 2 : 1)));
    const temp = Number(fields?.tempHp ?? 0);
    const damage = action.outcome !== 'heal';
    const absorbed = damage ? Math.min(temp, amount) : 0;
    updated.maxHp = max;
    updated.hp = Math.max(0, Math.min(max, current + (damage ? absorbed - amount : amount)));
    if (fields) {
      fields = { ...fields, hp: String(updated.hp), ...(absorbed && { tempHp: String(temp - absorbed) }) };
    }
  }
  if (action.condition && portion !== 'half') {
    const existing = (target.conditions ?? []).find((item) => item.name.toLowerCase() === action.condition.toLowerCase());
    updated.conditions = parseConditions([...(target.conditions ?? []).filter((item) => item !== existing), {
      id: existing?.id ?? entry.id, name: action.condition, stacks: existing?.stacks,
      ...(action.rounds && { roundsRemaining: action.rounds }),
    }]);
  }
  return {
    entry: { ...entry, action: { ...action, applied: [...(action.applied ?? []), tokenId] } },
    tokens: table.tokens.map((token) => token === target ? updated : token),
    ...(fields && fields !== character.fields && { characters: table.characters.map((item) => item === character ? { ...item, fields } : item) }),
  };
}
