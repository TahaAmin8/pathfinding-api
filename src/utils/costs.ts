// Costi in token (come da specifiche)
export const COST_PER_CELL_MODEL = 0.025; // creazione ed esecuzione del modello
export const COST_PER_CELL_UPDATE = 0.35; // aggiornamento di una cella

// Limiti per la ricarica (la colonna del database è DECIMAL(12,3): numeri troppo grandi la farebbero andare in errore)
export const MAX_RECHARGE = 100000; // massimo per una singola ricarica
export const MAX_CREDIT = 10000000; // massimo credito che un utente può avere

// Arrotonda a 3 decimali per evitare errori tipo 0.1 + 0.2 = 0.30000000000000004
export const round = (n: number) => Math.round(n * 1000) / 1000;

export const modelCost = (grid: number[][]) =>
  round(COST_PER_CELL_MODEL * grid.length * grid[0].length);

export const updateCost = (numCells: number) => round(COST_PER_CELL_UPDATE * numCells);
