import { runAStar } from '../src/utils/pathfinding';

// Griglia di prova: un muro con un solo passaggio a destra
//   0 0 0
//   1 1 0
//   0 0 0
const grid = [
  [0, 0, 0],
  [1, 1, 0],
  [0, 0, 0],
];

describe('A* without diagonals', () => {
  test('goes around the wall: 6 steps', () => {
    const result = runAStar(grid, { x: 0, y: 0 }, { x: 0, y: 2 });
    expect(result.found).toBe(true);
    expect(result.reachedGoal).toBe(true);
    expect(result.pathCost).toBe(6);
    expect(result.path[0]).toEqual({ x: 0, y: 0 });
    expect(result.path[result.path.length - 1]).toEqual({ x: 0, y: 2 });
  });

  test('returns found=false when the goal cannot be reached', () => {
    const blocked = [[0, 1, 0], [1, 1, 1], [0, 1, 0]];
    const result = runAStar(blocked, { x: 0, y: 0 }, { x: 2, y: 2 });
    expect(result.found).toBe(false);
    expect(result.path).toEqual([]);
    expect(result.pathCost).toBeNull();
  });

  test('start equal to goal costs 0', () => {
    const result = runAStar(grid, { x: 0, y: 0 }, { x: 0, y: 0 });
    expect(result.pathCost).toBe(0);
  });

  test('returns the time in milliseconds', () => {
    const result = runAStar(grid, { x: 0, y: 0 }, { x: 2, y: 2 });
    expect(result.timeMs).toBeGreaterThanOrEqual(0);
  });
});

describe('A* options', () => {
  const emptyGrid = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

  test('diagonal moves cost the square root of 2', () => {
    const result = runAStar(emptyGrid, { x: 0, y: 0 }, { x: 1, y: 1 }, { diagonalAllowed: true });
    expect(result.pathCost).toBeCloseTo(Math.SQRT2, 3);
  });

  test('without diagonals the same trip costs 2', () => {
    const result = runAStar(emptyGrid, { x: 0, y: 0 }, { x: 1, y: 1 }, { diagonalAllowed: false });
    expect(result.pathCost).toBe(2);
  });

  test('includeStartNode=false and includeEndNode=false remove the two ends but the cost stays the same', () => {
    const full = runAStar(emptyGrid, { x: 0, y: 0 }, { x: 2, y: 0 });
    const cut = runAStar(emptyGrid, { x: 0, y: 0 }, { x: 2, y: 0 }, { includeStartNode: false, includeEndNode: false });
    expect(full.path).toHaveLength(3);
    expect(cut.path).toEqual([{ x: 1, y: 0 }]);
    expect(cut.pathCost).toBe(full.pathCost);
  });
});
