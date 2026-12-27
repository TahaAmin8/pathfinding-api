import express from 'express';
import { authenticate, isAdmin } from './middleware/auth';
import { asyncHandler, errorHandler, notFound } from './middleware/errorHandler';
import * as c from './controllers';

const app = express();
app.disable('x-powered-by'); // non diciamo a tutti che usiamo Express

// Tutte le rotte richiedono il JWT.
// Il controllo del token viene PRIMA di leggere il body: chi non è autenticato non ci fa lavorare il server.
app.use(authenticate);
app.use(express.json({ limit: '100kb' }));

// ----- Modelli -----
app.post('/models', asyncHandler(c.createModel));                 // crea modello
app.get('/models', asyncHandler(c.listMyModels));                 // i miei modelli
app.get('/models/:id/status', asyncHandler(c.modelStatus));       // ci sono richieste pending?
app.get('/models/:id/updates', asyncHandler(c.modelHistory));     // storico con filtri
app.post('/models/:id/updates', asyncHandler(c.requestUpdate));   // chiedi di cambiare celle
app.post('/models/:id/execute', asyncHandler(c.executeModel));    // esegui A*

// ----- Richieste di aggiornamento -----
app.get('/updates/pending', asyncHandler(c.pendingRequests));     // pending sui miei modelli
app.post('/updates/decide', asyncHandler(c.decideRequests));      // approva / rifiuta (bulk)

// ----- Admin -----
app.post('/admin/recharge', isAdmin, asyncHandler(c.rechargeUser));

// Gli ultimi due middleware gestiscono 404 ed errori
app.use(notFound);
app.use(errorHandler);

export default app;
