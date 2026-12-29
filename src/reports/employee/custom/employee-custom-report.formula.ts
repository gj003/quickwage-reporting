import { BadRequestException } from '@nestjs/common';
import {
  MAX_FORMULA_LENGTH,
  type CustomReportFormulaNode,
} from './dto/employee-custom-report.dto.js';

/**
 * Formulas say how a report's numbered conditions combine: "(1 AND 2) OR 3".
 * They hold only numbers, AND, OR and brackets; AND binds tighter than OR. The
 * text never reaches SQL: it's parsed into a tree whose numbers are replaced by
 * the conditions' own SQL.
 */

const fail = (message: string) => new BadRequestException(`Formula: ${message}`);

/** The tree of a formula; 400 when it isn't one. */
export function parseFormula(formula: string): CustomReportFormulaNode {
  const tokens = formula.toUpperCase().match(/\d+|[A-Z]+|\S/g) ?? [];
  let at = 0;

  const operand = (): CustomReportFormulaNode => {
    const token = tokens[at++];
    if (token === undefined) throw fail('a condition number is missing at the end.');
    if (/^\d+$/.test(token)) return Number(token);
    if (token !== '(') throw fail(`expected a condition number or "(" but found "${token}".`);
    const inner = chain('OR');
    if (tokens[at++] !== ')') throw fail('a closing bracket is missing.');
    return inner;
  };
  const chain = (operator: 'AND' | 'OR'): CustomReportFormulaNode => {
    const next = () => (operator === 'OR' ? chain('AND') : operand());
    const items = [next()];
    while (tokens[at] === operator) {
      at++;
      items.push(next());
    }
    return items.length === 1 ? items[0] : { operator, items };
  };

  const tree = chain('OR');
  if (at < tokens.length) throw fail(`expected AND or OR but found "${tokens[at]}".`);
  return tree;
}

/** A formula tree as text, with each condition number written by `leaf`. Groups are bracketed. */
export function formatFormula(
  node: CustomReportFormulaNode,
  leaf: (position: number) => string = String,
): string {
  if (typeof node === 'number') return leaf(node);
  return node.items
    .map((item) => {
      const text = formatFormula(item, leaf);
      return typeof item === 'number' ? text : `(${text})`;
    })
    .join(` ${node.operator} `);
}

const positions = (node: CustomReportFormulaNode): number[] =>
  typeof node === 'number' ? [node] : node.items.flatMap(positions);

/** The formula in its stored form; 400 unless it uses every condition and no others. */
export function resolveFormula(formula: string, conditionCount: number): string {
  const tree = parseFormula(formula);
  const used = new Set(positions(tree));
  const unknown = [...used].find((position) => position < 1 || position > conditionCount);
  if (unknown !== undefined) throw fail(`there is no condition ${unknown}.`);
  // A condition left out would silently have no effect.
  for (let position = 1; position <= conditionCount; position++)
    if (!used.has(position)) throw fail(`condition ${position} isn't used.`);
  const text = formatFormula(tree);
  if (text.length > MAX_FORMULA_LENGTH) throw fail(`use at most ${MAX_FORMULA_LENGTH} characters.`);
  return text;
}
