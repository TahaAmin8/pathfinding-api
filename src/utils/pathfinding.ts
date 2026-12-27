import { AStarFinder } from 'astar-typescript';

export interface Point { x: number; y: number }

export type Heuristic = 'Manhattan' | 'Euclidean' | 'Chebyshev' | 'Octile';
export const HEURISTICS: Heuristic[] = ['Manhattan', 'Euclidean', 'Chebyshev', 'Octile'];

// Opzioni previste dall'interfaccia di astar-typescript (sezione API del pacchetto npm)
export interface GridOptions {
  diagonalAllowed: boolean;
  heuristic: Heuristic;
  weight: number;
  includeStartNode: boolean;
  includeEndNode: boolean;
  allowPathAsCloseAsPossible: boolean;
}

// Valori di default.
// ATTENZIONE: diagonalAllowed è false (la libreria avrebbe true) perché la libreria astar-typescript ha un
// errore nel calcolo del costo dei passi: con le diagonali attive può restituire un percorso NON ottimale
// (a volte un "zig-zag"). Senza diagonali il percorso trovato è ottimale.
export const DEFAULT_OPTIONS: GridOptions = {
  diagonalAllowed: false,
  heuristic: 'Manhattan',
  weight: 1,
  includeStartNode: true,
  includeEndNode: true,
  allowPathAsCloseAsPossible: false,
};

// Pattern Adapter: il resto dell'app non conosce astar-typescript, parla solo con questa funzione.
// Se un giorno cambiamo libreria, si modifica solo questo file.
// Nella libreria 0 = cella libera, 1 = ostacolo (come nel nostro modello).
export function runAStar(grid: number[][], start: Point, goal: Point, opts: Partial<GridOptions> = {}) {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const t0 = process.hrtime.bigint(); // per misurare il tempo di esecuzione

  // Chiedo SEMPRE il percorso completo (start e goal inclusi): serve per calcolare il costo giusto.
  const finder = new AStarFinder({
    grid: { matrix: grid },
    diagonalAllowed: o.diagonalAllowed,
    heuristic: o.heuristic,
    weight: o.weight,
    includeStartNode: true,
    includeEndNode: true,
    allowPathAsCloseAsPossible: o.allowPathAsCloseAsPossible,
  });
  const full: Point[] = finder.findPath(start, goal).map(([x, y]) => ({ x, y }));

  // Costo del percorso ottimo: 1 per ogni passo dritto, radice di 2 per ogni passo in diagonale
  let cost = 0;
  for (let i = 1; i < full.length; i++) {
    const diagonal = full[i].x !== full[i - 1].x && full[i].y !== full[i - 1].y;
    cost += diagonal ? Math.SQRT2 : 1;
  }

  // Applico includeStartNode / includeEndNode solo alla parte restituita
  let path = full;
  if (!o.includeStartNode) path = path.slice(1);
  if (!o.includeEndNode) path = path.slice(0, -1);

  const last = full[full.length - 1];
  const reachedGoal = full.length > 0 && last.x === goal.x && last.y === goal.y;
  const timeMs = Number(process.hrtime.bigint() - t0) / 1e6;

  return {
    found: full.length > 0, // con allowPathAsCloseAsPossible può essere true anche se reachedGoal è false
    reachedGoal,
    path,
    pathCost: full.length > 0 ? Math.round(cost * 1000) / 1000 : null,
    timeMs: Math.round(timeMs * 1000) / 1000,
  };
}
