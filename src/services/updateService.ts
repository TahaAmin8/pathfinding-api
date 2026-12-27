import { Op, Transaction } from 'sequelize';
import { sequelize } from '../db';
import { GridModel, UpdateRequest, User } from '../models';
import { ErrorFactory } from '../utils/HttpError';
import { updateCost } from '../utils/costs';
import { getPaging, parseDate, readIdList, validateCells } from '../utils/validators';
import { charge } from './creditService';
import { getModelOr404 } from './modelService';

type Cell = { x: number; y: number; value: number };

// Scrive le celle nella griglia del modello.
// La versione sale di 1 solo se almeno una cella è davvero cambiata. Restituisce true/false.
async function applyCells(model: GridModel, cells: Cell[], t: Transaction): Promise<boolean> {
  const newGrid = model.grid.map((row) => [...row]); // copia: Sequelize deve vedere un nuovo oggetto per salvare il JSON
  let changed = false;
  for (const cell of cells) {
    if (newGrid[cell.y][cell.x] !== cell.value) {
      newGrid[cell.y][cell.x] = cell.value;
      changed = true;
    }
  }
  if (changed) {
    model.grid = newGrid;
    model.version += 1;
    await model.save({ transaction: t });
  }
  return changed;
}

// Richiesta di aggiornamento di una o più celle
export async function requestUpdate(user: User, modelId: string, body: any) {
  const cells = body?.cells;

  // Tutto avviene DENTRO la transazione, e il modello viene bloccato subito.
  // Così, se arrivano due richieste insieme, la seconda aspetta la prima e legge la griglia già aggiornata.
  return sequelize.transaction(async (t) => {
    const model = await getModelOr404(modelId, t);
    validateCells(cells, model.grid); // controllo sulla griglia aggiornata

    const cost = updateCost(cells.length);
    const remaining = await charge(user.id, cost, t); // paga chi fa la richiesta

    // Proprietario -> modifica subito (accepted). Altri -> pending: decide il proprietario.
    const isOwner = model.ownerId === user.id;
    const status = isOwner ? 'accepted' : 'pending';
    const rows = await UpdateRequest.bulkCreate(
      cells.map((c: Cell) => ({ modelId, requesterId: user.id, x: c.x, y: c.y, value: c.value, status })),
      { transaction: t }
    );
    if (isOwner) await applyCells(model, cells, t);

    return { status, requests: rows, cost, remainingCredit: remaining, newVersion: model.version };
  });
}

// Richieste pending sui modelli creati dall'utente (con ?limit= e ?offset=)
export async function listPending(user: User, query: any) {
  const { limit, offset } = getPaging(query);
  return UpdateRequest.findAll({
    where: { status: 'pending' },
    include: [{ model: GridModel, as: 'model', where: { ownerId: user.id }, attributes: ['id', 'name'] }],
    order: [['createdAt', 'ASC']],
    limit,
    offset,
  });
}

// Approva / rifiuta richieste (anche più di una): body = { approve: [id...], reject: [id...] }
export async function decide(user: User, body: any) {
  const approveIds = readIdList(body?.approve, 'approve');
  const rejectIds = readIdList(body?.reject, 'reject');
  const allIds = [...approveIds, ...rejectIds];
  if (allIds.length === 0) throw ErrorFactory.badRequest('Servono approve e/o reject con almeno un id');
  if (new Set(allIds).size !== allIds.length) throw ErrorFactory.badRequest('Un id non può comparire due volte');

  await sequelize.transaction(async (t) => {
    // 1) Blocco le richieste: se due persone (o due click) decidono la stessa richiesta insieme,
    //    la seconda aspetta, poi vede che non è più pending e riceve un errore 409.
    const requests = await UpdateRequest.findAll({
      where: { id: { [Op.in]: allIds } },
      order: [['id', 'ASC']], // sempre lo stesso ordine => niente blocchi incrociati (deadlock)
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (requests.length !== allIds.length) throw ErrorFactory.notFound('Una o più richieste non esistono');

    // 2) Blocco anche i modelli coinvolti (di nuovo in ordine di id)
    const modelIds = [...new Set(requests.map((r) => r.modelId))];
    const models = await GridModel.findAll({
      where: { id: { [Op.in]: modelIds } },
      order: [['id', 'ASC']],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    // 3) Controlli (fatti DOPO il blocco, quindi sono affidabili)
    for (const request of requests) {
      const model = models.find((m) => m.id === request.modelId);
      if (!model || model.ownerId !== user.id)
        throw ErrorFactory.forbidden(`Non sei il proprietario del modello della richiesta ${request.id}`);
      if (request.status !== 'pending')
        throw ErrorFactory.conflict(`La richiesta ${request.id} è già stata decisa`);
    }

    // 4) Applico le celle approvate, modello per modello (in ordine di id richiesta: risultato sempre uguale)
    for (const model of models) {
      const approvedCells = requests.filter((r) => r.modelId === model.id && approveIds.includes(r.id));
      await applyCells(model, approvedCells, t);
    }

    // 5) Salvo il nuovo stato delle richieste
    if (approveIds.length > 0)
      await UpdateRequest.update({ status: 'accepted' }, { where: { id: { [Op.in]: approveIds } }, transaction: t });
    if (rejectIds.length > 0)
      await UpdateRequest.update({ status: 'rejected' }, { where: { id: { [Op.in]: rejectIds } }, transaction: t });
  });

  return { approved: approveIds, rejected: rejectIds };
}

// Storico aggiornamenti con filtri opzionali: ?from=...&to=...&status=accepted|rejected&limit=...&offset=...
export async function history(modelId: string, query: any) {
  await getModelOr404(modelId);
  const from = parseDate(query.from, 'from');
  const to = parseDate(query.to, 'to', true); // true = se è solo una data, vale fino a fine giornata
  if (from && to && from > to) throw ErrorFactory.badRequest('from non può essere dopo to');

  const { status } = query;
  if (status !== undefined && status !== 'accepted' && status !== 'rejected')
    throw ErrorFactory.badRequest('status deve essere accepted oppure rejected');
  const { limit, offset } = getPaging(query);

  const where: any = { modelId, status: status ?? { [Op.in]: ['accepted', 'rejected'] } };
  if (from && to) where.updatedAt = { [Op.between]: [from, to] };
  else if (from) where.updatedAt = { [Op.gte]: from };
  else if (to) where.updatedAt = { [Op.lte]: to };

  return UpdateRequest.findAll({ where, order: [['updatedAt', 'ASC']], limit, offset });
}
