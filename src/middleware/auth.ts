import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { User } from '../models';
import { ErrorFactory } from '../utils/HttpError';
dotenv.config({ quiet: true });

// Aggiungiamo "user" alla Request di Express, così i controller possono leggerlo
declare global {
  namespace Express {
    interface Request { user?: User }
  }
}

// Il server controlla i token con la chiave PUBBLICA.
// Nel .env gli "a capo" sono scritti come testo (\n): li trasformiamo in veri a capo.
const PUBLIC_KEY = (process.env.PUBLIC_KEY || '').replace(/\\n/g, '\n');

// 1) Verifica il JWT (RS256)  2) carica l'utente dal db  3) se i token sono finiti -> 401
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw ErrorFactory.unauthorized('Token mancante');

    let payload: jwt.JwtPayload;
    try {
      // algorithms: ['RS256'] impedisce di usare altri algoritmi (es. "none")
      payload = jwt.verify(header.slice(7), PUBLIC_KEY, { algorithms: ['RS256'] }) as jwt.JwtPayload;
    } catch {
      throw ErrorFactory.unauthorized('Token non valido');
    }

    // Il token deve contenere un id utente valido (numero intero)
    const userId = Number(payload.sub);
    if (!Number.isInteger(userId)) throw ErrorFactory.unauthorized('Token non valido');

    const user = await User.findByPk(userId);
    if (!user) throw ErrorFactory.unauthorized('Utente non trovato');

    // Gli admin passano anche con credito 0: altrimenti un admin senza credito
    // non potrebbe più ricaricare nessuno (nemmeno se stesso).
    if (user.role !== 'admin' && user.credit <= 0) throw ErrorFactory.unauthorized('Token (credito) esauriti');

    req.user = user;
    next();
  } catch (err) {
    next(err); // passa l'errore al middleware errorHandler
  }
}

// Permette il passaggio solo agli admin (il ruolo viene letto dal database, non dal token)
export function isAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'admin') return next(ErrorFactory.forbidden('Solo per admin'));
  next();
}
