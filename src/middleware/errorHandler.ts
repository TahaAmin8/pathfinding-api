import { NextFunction, Request, Response } from 'express';
import { ErrorFactory, HttpError } from '../utils/HttpError';

// Rotta non trovata
export const notFound = (_req: Request, _res: Response, next: NextFunction) =>
  next(ErrorFactory.notFound('Rotta non trovata'));

// Unico punto dove gli errori diventano risposte HTTP
export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  // Errori che lanciamo noi (400, 401, 403, 404, ...)
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // Errori di express.json(): JSON scritto male oppure body troppo grande
  if (err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Il body non è un JSON valido' });
    return;
  }
  if (err.type === 'entity.too.large') {
    res.status(413).json({ error: 'Il body è troppo grande' });
    return;
  }
  // Qualsiasi altro errore è un nostro bug: lo scriviamo nel log ma non mostriamo i dettagli al client
  console.error(err);
  res.status(500).json({ error: 'Errore interno del server' });
}

// Evita il try/catch in ogni controller: ogni errore va a errorHandler
export const asyncHandler =
  (fn: (req: Request, res: Response) => Promise<any>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);
