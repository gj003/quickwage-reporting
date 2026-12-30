import { describe, expect, it } from 'vitest';
import { formatFormula, parseFormula, resolveFormula } from './employee-custom-report.formula.js';

describe('custom report formulas', () => {
  it('stores a formula the same way however it was typed', () => {
    expect(resolveFormula('(1 AND 2) OR 3', 3)).toBe('(1 AND 2) OR 3');
    expect(resolveFormula('  1 and 2 or 3 ', 3)).toBe('(1 AND 2) OR 3');
    expect(resolveFormula('((1))AND((2)or(3))', 3)).toBe('1 AND (2 OR 3)');
    expect(resolveFormula('1', 1)).toBe('1');
    const stored = resolveFormula('1 or 2 and (3 or 4 and 1)', 4);
    expect(stored).toBe('1 OR (2 AND (3 OR (4 AND 1)))');
    expect(resolveFormula(stored, 4)).toBe(stored);
  });

  it('works out AND before OR', () => {
    expect(parseFormula('1 OR 2 AND 3')).toEqual({
      operator: 'OR',
      items: [1, { operator: 'AND', items: [2, 3] }],
    });
  });

  it('writes each condition with the given text', () => {
    expect(formatFormula(parseFormula('1 AND (2 OR 1)'), (n) => `c${n}`)).toBe('c1 AND (c2 OR c1)');
  });

  it.each([
    ['', 'missing at the end'],
    ['   ', 'missing at the end'],
    ['1 AND', 'missing at the end'],
    ['AND 1', 'found "AND"'],
    ['1 2', 'found "2"'],
    ['(1 AND 2', 'closing bracket is missing'],
    ['1 AND 2)', 'found ")"'],
    ['()', 'found ")"'],
    ['1 XOR 2', 'found "XOR"'],
    ['NOT 1', 'found "NOT"'],
    ['1 & 2', 'found "&"'],
    ['1; DROP TABLE "user"', 'found ";"'],
    ['1 AND -2', 'found "-"'],
    ['1 AND 3', 'no condition 3'],
    ['0 OR 1 OR 2', 'no condition 0'],
    ['1 AND 99999999999999999999', 'no condition'],
    ['1 AND 1', "condition 2 isn't used"],
  ])('rejects %j', (formula, message) => {
    expect(() => resolveFormula(formula, 2)).toThrow(
      expect.objectContaining({ status: 400, message: expect.stringContaining(message) }),
    );
  });

  it('rejects one that is too long once written out, so what is stored can be sent back', () => {
    const typed = Array.from({ length: 60 }, () => '1&2').join('|');
    const formula = typed.replaceAll('&', ' AND ').replaceAll('|', 'OR');
    expect(() => resolveFormula(formula, 2)).toThrow('at most 500 characters');
  });

  it('survives the deepest brackets a request can hold', () => {
    expect(resolveFormula('('.repeat(249) + '1' + ')'.repeat(249), 1)).toBe('1');
  });
});
