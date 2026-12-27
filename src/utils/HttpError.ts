// Errore con codice HTTP: lo lanciamo ovunque (throw) e lo gestisce il middleware errorHandler
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}

// Pattern Factory: un punto unico dove si costruiscono gli errori, così nel resto
// del codice si scrive `throw ErrorFactory.notFound('...')` invece di ricordare i numeri HTTP.
export const ErrorFactory = {
  badRequest: (msg: string) => new HttpError(400, msg),
  unauthorized: (msg: string) => new HttpError(401, msg),
  paymentRequired: (msg: string) => new HttpError(402, msg), // credito insufficiente
  forbidden: (msg: string) => new HttpError(403, msg),
  notFound: (msg: string) => new HttpError(404, msg),
  conflict: (msg: string) => new HttpError(409, msg), // es. richiesta già decisa da qualcun altro
};
