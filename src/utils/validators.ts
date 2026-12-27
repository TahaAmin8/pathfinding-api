import { ErrorFactory } from './HttpError';
import { DEFAULT_OPTIONS, GridOptions, HEURISTICS } from './pathfinding';

export const MAX_SIZE = 50; // griglia massima 50x50
export const MAX_NAME_LENGTH = 100; // lunghezza massima del nome di un modello
const MAX_IDS = 500; // massimo di id in una singola richiesta "decide"
const MAX_INT = 2147483647; // il numero più grande che sta in una colonna INTEGER del database

const isInt = (n: unknown): n is number => Number.isInteger(n);

// Controlla che la griglia sia una matrice rettangolare di 0 / 1
export function validateGrid(grid: unknown): asserts grid is number[][] {
  if (!Array.isArray(grid) || grid.length === 0 || grid.length > MAX_SIZE)
    throw ErrorFactory.badRequest(`La griglia deve avere da 1 a ${MAX_SIZE} righe`);
  const width = Array.isArray(grid[0]) ? grid[0].length : 0;
  if (width === 0 || width > MAX_SIZE)
    throw ErrorFactory.badRequest(`La griglia deve avere da 1 a ${MAX_SIZE} colonne`);
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== width)
      throw ErrorFactory.badRequest('Tutte le righe devono avere la stessa lunghezza');
    if (!row.every((v) => v === 0 || v === 1))
      throw ErrorFactory.badRequest('Le celle possono valere solo 0 o 1');
  }
}

// Il nome deve essere un testo non vuoto e non troppo lungo (la colonna del database accetta max 255 caratteri)
export function validateName(name: unknown): asserts name is string {
  if (typeof name !== 'string' || !name.trim()) throw ErrorFactory.badRequest('name obbligatorio');
  if (name.trim().length > MAX_NAME_LENGTH)
    throw ErrorFactory.badRequest(`name può avere al massimo ${MAX_NAME_LENGTH} caratteri`);
}

// Controlla un punto {x, y} dentro la griglia
export function validatePoint(p: any, grid: number[][], label: string): void {
  if (!p || !isInt(p.x) || !isInt(p.y))
    throw ErrorFactory.badRequest(`${label} deve essere {x, y} con numeri interi`);
  if (p.y < 0 || p.y >= grid.length || p.x < 0 || p.x >= grid[0].length)
    throw ErrorFactory.badRequest(`${label} è fuori dalla griglia`);
}

// Controlla la lista di celle da aggiornare: [{x, y, value}]
export function validateCells(cells: any, grid: number[][]): void {
  if (!Array.isArray(cells) || cells.length === 0)
    throw ErrorFactory.badRequest('cells deve essere un array non vuoto');
  const seen = new Set<string>();
  for (const c of cells) {
    validatePoint(c, grid, 'Ogni cella');
    if (c.value !== 0 && c.value !== 1) throw ErrorFactory.badRequest('value deve essere 0 oppure 1');
    if (grid[c.y][c.x] === c.value)
      throw ErrorFactory.badRequest(`La cella (${c.x},${c.y}) ha già valore ${c.value}`);
    const key = `${c.x},${c.y}`;
    if (seen.has(key)) throw ErrorFactory.badRequest(`Cella (${key}) ripetuta nella richiesta`);
    seen.add(key);
  }
}

// Legge una lista di id di richieste (usata da "approve" e "reject").
// Se il campo manca restituisce una lista vuota.
export function readIdList(value: unknown, fieldName: string): number[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw ErrorFactory.badRequest(`${fieldName} deve essere un array di id`);
  if (value.length > MAX_IDS) throw ErrorFactory.badRequest(`${fieldName} può avere al massimo ${MAX_IDS} id`);
  for (const id of value) {
    if (!isInt(id) || id < 1 || id > MAX_INT)
      throw ErrorFactory.badRequest(`${fieldName} deve contenere solo id interi positivi`);
  }
  return value as number[];
}

// Accetta solo date scritte in formato ISO: 2026-12-31 oppure 2026-12-31T10:30:00Z
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/;

// Controlla una data opzionale della query string.
// Se è solo una data (senza ora) e serve come "fine", la spostiamo a fine giornata,
// così to=2026-12-31 comprende anche tutto il 31 dicembre.
export function parseDate(value: unknown, name: string, endOfDay = false): Date | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !ISO_DATE.test(value))
    throw ErrorFactory.badRequest(`${name} non è una data valida (usa il formato 2026-12-31 oppure 2026-12-31T10:30:00Z)`);
  const date = new Date(value);
  if (isNaN(date.getTime())) throw ErrorFactory.badRequest(`${name} non è una data valida`);
  if (endOfDay && value.length === 10) date.setUTCHours(23, 59, 59, 999);
  return date;
}

// Legge ?limit= e ?offset= (per non restituire liste infinite). Default: i primi 100 risultati.
export function getPaging(query: any): { limit: number; offset: number } {
  const limit = query.limit === undefined ? 100 : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);
  if (!isInt(limit) || limit < 1 || limit > 500) throw ErrorFactory.badRequest('limit deve essere un intero tra 1 e 500');
  if (!isInt(offset) || offset < 0) throw ErrorFactory.badRequest('offset deve essere un intero maggiore o uguale a 0');
  return { limit, offset };
}

// Legge le opzioni di astar-typescript dal body e le completa con i valori di default
export function parseOptions(body: any): GridOptions {
  const o: GridOptions = { ...DEFAULT_OPTIONS };
  for (const key of ['diagonalAllowed', 'includeStartNode', 'includeEndNode', 'allowPathAsCloseAsPossible'] as const) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== 'boolean') throw ErrorFactory.badRequest(`${key} deve essere boolean`);
      o[key] = body[key];
    }
  }
  if (body.heuristic !== undefined) {
    if (!HEURISTICS.includes(body.heuristic))
      throw ErrorFactory.badRequest(`heuristic deve essere uno tra: ${HEURISTICS.join(', ')}`);
    o.heuristic = body.heuristic;
  }
  if (body.weight !== undefined) {
    if (typeof body.weight !== 'number' || !(body.weight > 0) || body.weight > 10)
      throw ErrorFactory.badRequest('weight deve essere un numero tra 0 (escluso) e 10');
    o.weight = body.weight;
  }
  return o;
}
