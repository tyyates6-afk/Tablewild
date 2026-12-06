import { evaluateRoll, validateDiceExpression } from './dice-engine.js';

export const actionKinds = { weapon: 'Weapon', spell: 'Spell', feature: 'Feature' };
export const actionAbilityKeys = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const idPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const resolutionTypes = ['direct', 'attack', 'save'];
const fixedAmount = /^\s*[+−-]?\s*\d{1,5}(?:\s*[+−-]\s*\d{1,5})*\s*$/;
const rulingDatePattern = /^\d{4}-\d{2}-\d{2}$/;

function actionText(value, limit) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.trim().length > limit) throw new Error(`Keep action text to ${limit} characters.`);
  return value.trim();
}

export function withBonus(formula, bonus) {
  return !bonus ? formula : `${formula} ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)}`;
}

export function criticalFormula(formula) {
  return formula.replace(/(\d*)d(\d+)/gi, (_, count, sides) => `${2 * Number(count || 1)}d${sides}`);
}

export function actionAmount(formula, options) {
  if (fixedAmount.test(formula)) {
    const terms = formula.replace(/[\s]/g, '').replaceAll('−', '-').match(/[+-]?\d+/g);
    const total = terms.reduce((sum, value) => sum + Number(value), 0);
    return { expression: formula, total, detail: formula, mode: 'normal', dice: [], diceCount: 0 };
  }
  return evaluateRoll(formula, options);
}

export function parseActions(value) {
  if (!value) return [];
  let records;
  try { records = JSON.parse(value); }
  catch { throw new Error('The sheet has invalid actions.'); }
  if (!Array.isArray(records) || records.length > 50) throw new Error('A sheet can have up to 50 actions.');

  const ids = new Set();
  return records.map((record) => {
    const { id, kind, resolution, ability, proficient, addAbility, level, outcome, rounds, bonus } = record ?? {};
    if (typeof id !== 'string' || !idPattern.test(id) || ids.has(id) || !Object.hasOwn(actionKinds, kind)
      || !resolutionTypes.includes(resolution) || !['', 'spell', ...actionAbilityKeys].includes(ability)
      || !['damage', 'heal'].includes(outcome) || !Number.isInteger(level) || level < 0 || level > 9
      || rounds != null && (!Number.isInteger(rounds) || rounds < 1 || rounds > 999)
      || bonus != null && (!Number.isInteger(bonus) || Math.abs(bonus) > 99 || resolution === 'save' && bonus < 0)
      || resolution === 'save' && !actionAbilityKeys.includes(record.save)) {
      throw new Error('Review the action type, ability, level, and duration.');
    }
    const name = actionText(record.name, 100);
    if (!name) throw new Error('Enter an action name.');
    const formula = actionText(record.formula, 90);
    const rulingTitle = actionText(record.rulingTitle, 100);
    const ruling = actionText(record.ruling, 450);
    const rulingDate = actionText(record.rulingDate, 10);
    let validRulingDate = !rulingDate;
    if (rulingDate && rulingDatePattern.test(rulingDate)) {
      try { validRulingDate = new Date(`${rulingDate}T00:00:00.000Z`).toISOString().slice(0, 10) === rulingDate; }
      catch { validRulingDate = false; }
    }
    if (!validRulingDate) {
      throw new Error('Enter a valid ruling date.');
    }
    if (formula && !fixedAmount.test(formula)) {
      validateDiceExpression(formula);
      if (resolution === 'attack') validateDiceExpression(criticalFormula(formula));
    }
    ids.add(id);
    return {
      id, kind, name, resolution, ability, proficient: proficient === true, addAbility: addAbility === true,
      level: kind === 'spell' ? level : 0, outcome, formula, condition: actionText(record.condition, 40),
      text: actionText(record.text, 450), ...(resolution === 'save' && { save: record.save }),
      ...(rulingTitle && { rulingTitle }), ...(ruling && { ruling }), ...(rulingDate && { rulingDate }),
      ...(rounds && { rounds }), ...(bonus != null && { bonus }),
    };
  });
}

export function preserveActionRulings(incoming, existing) {
  const next = parseActions(incoming);
  const prior = parseActions(existing);
  const incomingIds = new Set(next.map(({ id }) => id));
  const merged = next.map((item) => {
    const saved = prior.find(({ id }) => id === item.id);
    const { rulingTitle, ruling, rulingDate, ...safeItem } = item;
    return { ...safeItem, ...(saved?.rulingTitle ? { rulingTitle: saved.rulingTitle } : {}), ...(saved?.ruling ? { ruling: saved.ruling } : {}), ...(saved?.rulingDate ? { rulingDate: saved.rulingDate } : {}) };
  });
  merged.push(...prior.filter((item) => (item.ruling || item.rulingTitle || item.rulingDate) && !incomingIds.has(item.id)));
  return JSON.stringify(merged);
}

export const slotKey = (level) => `slot:${level}`;
export const usedSlotKey = (level) => `slot-used:${level}`;
