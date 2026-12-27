// Inserisce i dati demo e stampa i JWT da usare in Postman.
// - "npm run seed":        se il database ha già dei dati NON fa nulla (così non cancella per sbaglio)
// - "npm run seed:reset":  cancella tutto e ricrea i dati demo
import { sequelize } from './db';
import { GridModel, UpdateRequest, User } from './models';
import { signToken } from './utils/signToken';
import { DEFAULT_OPTIONS } from './utils/pathfinding';

const forceReset = process.argv.includes('--force');

async function seed() {
  await sequelize.sync(); // crea le tabelle se non esistono
  if (!forceReset && (await User.count()) > 0) {
    console.log('Il database contiene già dei dati: seed saltato. Per ricrearli usa "npm run seed:reset".');
    return;
  }
  await sequelize.sync({ force: true }); // ATTENZIONE: cancella i dati esistenti

  const admin = await User.create({ email: 'admin@example.com', role: 'admin', credit: 100 });
  const alice = await User.create({ email: 'alice@example.com', role: 'user', credit: 100 });
  const bob = await User.create({ email: 'bob@example.com', role: 'user', credit: 100 });
  // utenti per provare gli errori: credito esaurito (-> 401) e credito quasi finito (-> 402)
  const nocredit = await User.create({ email: 'nocredit@example.com', role: 'user', credit: 0 });
  const poor = await User.create({ email: 'poor@example.com', role: 'user', credit: 0.1 });

  // 3 modelli diversi, ognuno con 2 versioni (la versione 2 nasce da un aggiornamento accettato)
  const demo = [
    { owner: alice, name: 'Magazzino', cell: { x: 1, y: 0, value: 1 }, grid: [[0,0,0,0],[0,1,1,0],[0,0,0,0],[1,0,1,0]],
      options: { diagonalAllowed: true, heuristic: 'Octile' } },
    { owner: alice, name: 'Quartiere',  cell: { x: 2, y: 1, value: 1 }, grid: [[0,1,0],[0,0,0],[0,1,0]],
      options: { diagonalAllowed: false, heuristic: 'Manhattan' } },
    { owner: bob,   name: 'Parco',      cell: { x: 0, y: 2, value: 1 }, grid: [[0,0,0,0,0],[0,1,0,1,0],[0,0,0,0,0]],
      options: { diagonalAllowed: true, heuristic: 'Euclidean', weight: 1.5 } },
  ];
  for (const d of demo) {
    const model = await GridModel.create({ ownerId: d.owner.id, name: d.name, grid: d.grid, options: { ...DEFAULT_OPTIONS, ...d.options } as any });
    const grid = d.grid.map((r) => [...r]);
    grid[d.cell.y][d.cell.x] = d.cell.value;
    model.grid = grid;
    model.version = 2;
    await model.save();
    await UpdateRequest.create({ modelId: model.id, requesterId: d.owner.id, ...d.cell, status: 'accepted' });
    console.log(`Modello "${d.name}" -> id ${model.id}`);
  }

  // una richiesta pending: Bob chiede di modificare un modello di Alice
  const aliceModel = await GridModel.findOne({ where: { ownerId: alice.id } });
  await UpdateRequest.create({ modelId: aliceModel!.id, requesterId: bob.id, x: 0, y: 3, value: 0, status: 'pending' });

  for (const u of [admin, alice, bob, nocredit, poor]) console.log(`\nJWT ${u.email} (${u.role}):\n${signToken(u)}`);
}

seed()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => sequelize.close());
