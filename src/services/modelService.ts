import { Transaction } from 'sequelize';
import { sequelize } from '../db';
import { GridModel, UpdateRequest, User } from '../models';
import { ErrorFactory } from '../utils/HttpError';
import { modelCost } from '../utils/costs';
import { runAStar } from '../utils/pathfinding';
import { getPaging, parseOptions, validateGrid, validateName, validatePoint } from '../utils/validators';
import { charge } from './creditService';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Cerca un modello per uuid oppure lancia 404.
// Se passiamo una transazione (t), la riga del modello viene BLOCCATA fino alla fine della transazione:
// nessun altro può modificarla nel frattempo.
export async function getModelOr404(id: string, t?: Transaction) {
  if (!UUID_RE.test(id)) throw ErrorFactory.badRequest('id modello non valido (serve un uuid)');
  const model = t
    ? await GridModel.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE })
    : await GridModel.findByPk(id);
  if (!model) throw ErrorFactory.notFound('Modello non trovato');
  return model;
}

// Crea un modello e addebita 0.025 token per cella
export async function createModel(user: User, body: any) {
  // Il body segue l'interfaccia di astar-typescript: grid (= matrix) + opzioni facoltative
  const data = body || {};
  validateName(data.name);
  validateGrid(data.grid);
  const options = parseOptions(data);

  const cost = modelCost(data.grid);
  return sequelize.transaction(async (t) => {
    const remaining = await charge(user.id, cost, t); // se manca credito -> errore e stop
    const model = await GridModel.create(
      { ownerId: user.id, name: data.name.trim(), grid: data.grid, options },
      { transaction: t }
    );
    return { model, cost, remainingCredit: remaining };
  });
}

// Tutti i modelli dell'utente (con ?limit= e ?offset=)
export function listMine(user: User, query: any) {
  const { limit, offset } = getPaging(query);
  return GridModel.findAll({ where: { ownerId: user.id }, order: [['createdAt', 'ASC']], limit, offset });
}

// Stato del modello: ci sono richieste in pending?
export async function getStatus(id: string) {
  const model = await getModelOr404(id);
  const pending = await UpdateRequest.count({ where: { modelId: model.id, status: 'pending' } });
  return { modelId: model.id, version: model.version, hasPending: pending > 0, pendingCount: pending };
}

// Esegue A*: costa come la creazione del modello
export async function execute(user: User, id: string, body: any) {
  const model = await getModelOr404(id);
  const { start, goal } = body || {};
  validatePoint(start, model.grid, 'start');
  validatePoint(goal, model.grid, 'goal');
  if (model.grid[start.y][start.x] === 1) throw ErrorFactory.badRequest('start è su un ostacolo');
  if (model.grid[goal.y][goal.x] === 1) throw ErrorFactory.badRequest('goal è su un ostacolo');

  const cost = modelCost(model.grid);

  // Addebito e calcolo stanno nella stessa transazione:
  // se A* lancia un errore, l'addebito viene annullato e l'utente non perde token.
  const { remaining, result } = await sequelize.transaction(async (t) => {
    const remaining = await charge(user.id, cost, t);
    const result = runAStar(model.grid, start, goal, model.options);
    return { remaining, result };
  });

  const response = {
    modelId: model.id,
    version: model.version,
    start,
    goal,
    ...result,
    tokensCharged: cost,
    remainingCredit: remaining,
  };

  // Avviso onesto: con le diagonali la libreria può non trovare il percorso migliore
  if (model.options.diagonalAllowed) {
    return { ...response, warning: 'Con diagonalAllowed=true la libreria astar-typescript può restituire un percorso non ottimale' };
  }
  return response;
}
