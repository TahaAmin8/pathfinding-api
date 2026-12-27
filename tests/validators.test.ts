import { getPaging, parseDate, parseOptions, readIdList, validateCells, validateGrid, validateName, validatePoint } from '../src/utils/validators';
import { modelCost, updateCost } from '../src/utils/costs';

// Questi test non usano il database: controllano solo le funzioni di validazione e di calcolo.

describe('validateGrid', () => {
  test('accepts a rectangular grid of 0 and 1', () => {
    expect(() => validateGrid([[0, 1], [1, 0]])).not.toThrow();
  });
  test('rejects a value that is not 0 or 1', () => {
    expect(() => validateGrid([[0, 2], [1, 0]])).toThrow('0 o 1');
  });
  test('rejects rows with different lengths', () => {
    expect(() => validateGrid([[0, 1], [1]])).toThrow('stessa lunghezza');
  });
  test('rejects an empty grid and a grid that is too big', () => {
    expect(() => validateGrid([])).toThrow();
    const tooBig = Array.from({ length: 51 }, () => [0]);
    expect(() => validateGrid(tooBig)).toThrow('righe');
  });
});

describe('validateName', () => {
  test('accepts a normal name', () => {
    expect(() => validateName('Magazzino')).not.toThrow();
  });
  test('rejects empty names, non-text names and names that are too long', () => {
    expect(() => validateName('   ')).toThrow('obbligatorio');
    expect(() => validateName(123)).toThrow('obbligatorio');
    expect(() => validateName('x'.repeat(101))).toThrow('al massimo');
  });
});

describe('validatePoint and validateCells', () => {
  const grid = [[0, 1], [1, 0]];

  test('a point inside the grid is accepted, outside is rejected', () => {
    expect(() => validatePoint({ x: 1, y: 1 }, grid, 'start')).not.toThrow();
    expect(() => validatePoint({ x: 5, y: 0 }, grid, 'start')).toThrow('fuori');
    expect(() => validatePoint({ x: 'a', y: 0 }, grid, 'start')).toThrow('interi');
  });
  test('a cell must really change its value', () => {
    expect(() => validateCells([{ x: 0, y: 0, value: 1 }], grid)).not.toThrow();
    expect(() => validateCells([{ x: 0, y: 0, value: 0 }], grid)).toThrow('già valore');
  });
  test('the same cell cannot appear twice', () => {
    const cells = [{ x: 0, y: 0, value: 1 }, { x: 0, y: 0, value: 1 }];
    expect(() => validateCells(cells, grid)).toThrow('ripetuta');
  });
  test('an empty list is rejected', () => {
    expect(() => validateCells([], grid)).toThrow('non vuoto');
  });
});

describe('readIdList', () => {
  test('missing field gives an empty list', () => {
    expect(readIdList(undefined, 'approve')).toEqual([]);
  });
  test('accepts a list of positive integers', () => {
    expect(readIdList([1, 2, 3], 'approve')).toEqual([1, 2, 3]);
  });
  test('rejects an object, text ids, zero and huge numbers', () => {
    expect(() => readIdList({}, 'approve')).toThrow('array');
    expect(() => readIdList(['1'], 'approve')).toThrow('interi');
    expect(() => readIdList([0], 'approve')).toThrow('interi');
    expect(() => readIdList([99999999999], 'approve')).toThrow('interi');
  });
});

describe('parseDate', () => {
  test('accepts ISO dates', () => {
    expect(parseDate('2026-12-31', 'from')).toBeInstanceOf(Date);
    expect(parseDate('2026-12-31T10:30:00Z', 'from')).toBeInstanceOf(Date);
    expect(parseDate(undefined, 'from')).toBeUndefined();
  });
  test('rejects things that are not ISO dates', () => {
    expect(() => parseDate('1', 'from')).toThrow('non è una data valida');
    expect(() => parseDate('ieri', 'from')).toThrow('non è una data valida');
    expect(() => parseDate('2026-13-45', 'from')).toThrow('non è una data valida');
  });
  test('an end date without time lasts until the end of that day', () => {
    const end = parseDate('2026-12-31', 'to', true)!;
    expect(end.toISOString()).toBe('2026-12-31T23:59:59.999Z');
  });
});

describe('getPaging', () => {
  test('defaults to the first 100 results', () => {
    expect(getPaging({})).toEqual({ limit: 100, offset: 0 });
  });
  test('rejects wrong values', () => {
    expect(() => getPaging({ limit: '0' })).toThrow('limit');
    expect(() => getPaging({ limit: '501' })).toThrow('limit');
    expect(() => getPaging({ offset: '-1' })).toThrow('offset');
    expect(() => getPaging({ limit: 'abc' })).toThrow('limit');
  });
});

describe('parseOptions (options of astar-typescript)', () => {
  test('diagonals are OFF by default', () => {
    expect(parseOptions({})).toMatchObject({ diagonalAllowed: false, heuristic: 'Manhattan', weight: 1 });
  });
  test('rejects an unknown heuristic, a negative weight and a non-boolean flag', () => {
    expect(() => parseOptions({ heuristic: 'Foo' })).toThrow('heuristic');
    expect(() => parseOptions({ weight: -1 })).toThrow('weight');
    expect(() => parseOptions({ diagonalAllowed: 'si' })).toThrow('boolean');
  });
});

describe('costs', () => {
  test('model cost = 0.025 x number of cells', () => {
    expect(modelCost([[0, 0, 0, 0], [0, 0, 0, 0]])).toBe(0.2); // 8 celle
  });
  test('update cost = 0.35 x number of cells', () => {
    expect(updateCost(3)).toBe(1.05);
  });
});
