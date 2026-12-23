export const DICE_LIMIT = 100;
const SIDE_LIMIT = 1000;
const MODIFIER_LIMIT = 100000;
const EXPRESSION_LIMIT = 140;
const EXTRA_ROLL_LIMIT = 100;
const ANIMATION_DICE_LIMIT = 12;
const ROLL_MODES = new Set(["normal", "advantage", "disadvantage"]);
const SYNTAX_ERROR = "Enter dice notation such as 2d6 + 3 or d20 + d4.";

export function normalizePlayerColor(value) {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

function parseExpression(input) {
  const expression = String(input ?? "").trim();
  if (!expression) throw new Error(SYNTAX_ERROR);
  if (expression.length > EXPRESSION_LIMIT) {
    throw new Error(`Keep the expression to ${EXPRESSION_LIMIT} characters or fewer.`);
  }

  const termPattern = /\s*([+\-−]?)\s*(?:(\d*)d(\d+)((?:(?:kh|kl|dh|dl|ro|r)\d+|!)*)|(\d+))\s*/giy;
  const terms = [];
  let position = 0;
  let diceCount = 0;

  while (position < expression.length) {
    const match = termPattern.exec(expression);
    if (!match || (terms.length && !match[1])) throw new Error(SYNTAX_ERROR);
    position = termPattern.lastIndex;

    const [, operator, countText, sideText, suffix, modifierText] = match;
    const sign = operator === "-" || operator === "−" ? -1 : 1;
    if (sideText !== undefined) {
      const count = countText === "" ? 1 : Number(countText);
      const sides = Number(sideText);
      if (count < 1 || count + diceCount > DICE_LIMIT) {
        throw new Error(`Roll between 1 and ${DICE_LIMIT} dice at a time.`);
      }
      if (sides < 2 || sides > SIDE_LIMIT) {
        throw new Error(`Use dice with 2 to ${SIDE_LIMIT.toLocaleString()} sides.`);
      }
      diceCount += count;
      const rules = parsePoolRules(suffix.toLowerCase(), count, sides);
      terms.push({ sign, count, sides, rules, notation: `${countText === "" ? "" : count}d${sides}${suffix.toLowerCase()}` });
    } else {
      const value = Number(modifierText);
      if (value > MODIFIER_LIMIT) {
        throw new Error(`Keep each modifier at or below ${MODIFIER_LIMIT.toLocaleString()}.`);
      }
      terms.push({ sign, value });
    }
  }

  if (!diceCount) throw new Error("Include at least one die, such as d20 or 3d8.");
  return { expression, terms };
}

function parsePoolRules(suffix, count, sides) {
  const rules = {};
  for (const [token, operator, raw] of suffix.matchAll(/(kh|kl|dh|dl|ro|r)(\d+)|!/g)) {
    if (token === '!') {
      if (rules.explode) throw new Error('Use one explosion modifier per dice pool.');
      rules.explode = true;
      continue;
    }
    const amount = Number(raw);
    if (operator.startsWith('r')) {
      if (rules.reroll || amount < 1 || amount > sides) throw new Error('Use one valid reroll number per dice pool.');
      rules.reroll = { amount, once: operator === 'ro' };
      continue;
    }
    const keep = operator.startsWith('k');
    if (rules.selection || amount < 1 || amount > count || (!keep && amount === count)) {
      throw new Error('Use one keep or drop modifier that leaves at least one die.');
    }
    rules.selection = { keep, high: operator.endsWith('h'), amount };
  }
  return rules;
}

export function validateDiceExpression(input) {
  parseExpression(input);
}

function applyMode(terms, mode) {
  const diceTerms = terms.filter(term => term.sides !== undefined);
  const [die] = diceTerms;
  const canUseMode = diceTerms.length === 1 && die.sign === 1 && die.count === 1 && die.sides === 20 && !Object.keys(die.rules).length;
  return canUseMode && ROLL_MODES.has(mode) ? mode : "normal";
}

export function previewDice(input, mode) {
  const { terms } = parseExpression(input);
  const extra = applyMode(terms, mode) === "normal" ? 0 : 1;
  return terms.flatMap(term => term.sides === undefined ? [] :
    Array.from({ length: term.count + extra }, () => ({ sides: term.sides }))).slice(0, ANIMATION_DICE_LIMIT);
}

export function evaluateRoll(input, { mode = "normal", random = Math.random } = {}) {
  const { expression, terms } = parseExpression(input);
  const appliedMode = applyMode(terms, mode);
  const rollDie = sides => 1 + Math.min(sides - 1, Math.max(0, Math.floor(random() * sides)));
  let total = 0;
  let extra = 0;
  let diceCount = 0;
  const dice = [];

  function record(sides, values, kept) {
    diceCount += values.length;
    for (const value of values) {
      if (dice.length >= ANIMATION_DICE_LIMIT) break;
      dice.push({ sides, value, kept });
    }
  }

  function rollExtra(sides) {
    if (++extra > EXTRA_ROLL_LIMIT) throw new Error('This pool exceeded the reroll and explosion limit.');
    return rollDie(sides);
  }

  function rollPool(term) {
    const { reroll, explode, selection } = term.rules;
    const dice = Array.from({ length: term.count }, () => {
      const figures = [];
      const faces = [];
      function applyReroll(value) {
        while (reroll && value === reroll.amount) {
          figures.push(`${value}→`);
          value = rollExtra(term.sides);
          if (reroll.once) break;
        }
        return value;
      }
      let value = applyReroll(rollDie(term.sides));
      let subtotal = 0;
      while (explode && value === term.sides) {
        figures.push(`${value}!+`);
        faces.push(value);
        subtotal += value;
        value = applyReroll(rollExtra(term.sides));
      }
      figures.push(String(value));
      faces.push(value);
      return { total: subtotal + value, text: figures.join(''), kept: true, faces };
    });
    if (selection) {
      const sorted = [...dice].sort((a, b) => (selection.high ? b.total - a.total : a.total - b.total));
      const chosen = new Set(sorted.slice(0, selection.amount));
      for (const die of dice) die.kept = chosen.has(die) === selection.keep;
    }
    return dice;
  }

  const detail = terms.map((term, index) => {
    const prefix = term.sign < 0 ? (index ? " − " : "−") : (index ? " + " : "");
    if (term.sides === undefined) {
      total += term.sign * term.value;
      return prefix + term.value;
    }

    if (appliedMode !== "normal") {
      const rolls = [rollDie(term.sides), rollDie(term.sides)];
      const kept = appliedMode === "advantage" ? Math.max(...rolls) : Math.min(...rolls);
      const keptIndex = rolls.indexOf(kept);
      rolls.forEach((value, index) => record(term.sides, [value], index === keptIndex));
      total += kept;
      return `${prefix}${term.notation} [${rolls.join(", ")}] (kept ${kept})`;
    }

    const rolls = rollPool(term);
    for (const die of rolls) record(term.sides, die.faces, die.kept);
    total += term.sign * rolls.reduce((sum, die) => sum + (die.kept ? die.total : 0), 0);
    return `${prefix}${term.notation} [${rolls.map((die) => die.kept ? die.text : `(${die.text} dropped)`).join(", ")}]`;
  }).join("");

  return { expression, total, detail, mode: appliedMode, dice, diceCount };
}

