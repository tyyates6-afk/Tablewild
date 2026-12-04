const DICE_LIMIT = 100;
const SIDE_LIMIT = 1000;
const MODIFIER_LIMIT = 100000;
const EXPRESSION_LIMIT = 140;
const ROLL_MODES = new Set(["normal", "advantage", "disadvantage"]);
const SYNTAX_ERROR = "Enter dice notation such as 2d6 + 3 or d20 + d4.";

function parseExpression(input) {
  const expression = String(input ?? "").trim();
  if (!expression) throw new Error(SYNTAX_ERROR);
  if (expression.length > EXPRESSION_LIMIT) {
    throw new Error(`Keep the expression to ${EXPRESSION_LIMIT} characters or fewer.`);
  }

  const termPattern = /\s*([+\-−]?)\s*(?:(\d*)d(\d+)|(\d+))\s*/giy;
  const terms = [];
  let position = 0;
  let diceCount = 0;

  while (position < expression.length) {
    const match = termPattern.exec(expression);
    if (!match || (terms.length && !match[1])) throw new Error(SYNTAX_ERROR);
    position = termPattern.lastIndex;

    const [, operator, countText, sideText, modifierText] = match;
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
      terms.push({ sign, count, sides, notation: `${countText === "" ? "" : count}d${sides}` });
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

export function evaluateRoll(input, { mode = "normal", random = Math.random } = {}) {
  const { expression, terms } = parseExpression(input);
  const diceTerms = terms.filter(term => term.sides !== undefined);
  const [die] = diceTerms;
  const canUseMode = diceTerms.length === 1 && die.sign === 1 && die.count === 1 && die.sides === 20;
  const appliedMode = canUseMode && ROLL_MODES.has(mode) ? mode : "normal";
  const rollDie = sides => 1 + Math.min(sides - 1, Math.max(0, Math.floor(random() * sides)));
  let total = 0;

  const detail = terms.map((term, index) => {
    const prefix = term.sign < 0 ? (index ? " − " : "−") : (index ? " + " : "");
    if (term.sides === undefined) {
      total += term.sign * term.value;
      return prefix + term.value;
    }

    if (appliedMode !== "normal") {
      const rolls = [rollDie(term.sides), rollDie(term.sides)];
      const kept = appliedMode === "advantage" ? Math.max(...rolls) : Math.min(...rolls);
      total += kept;
      return `${prefix}${term.notation} [${rolls.join(", ")}] (kept ${kept})`;
    }

    const rolls = Array.from({ length: term.count }, () => rollDie(term.sides));
    total += term.sign * rolls.reduce((sum, value) => sum + value, 0);
    return `${prefix}${term.notation} [${rolls.join(", ")}]`;
  }).join("");

  return { expression, total, detail, mode: appliedMode };
}

