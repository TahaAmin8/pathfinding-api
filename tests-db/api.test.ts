import request from 'supertest';
import app from '../src/app';
import { sequelize } from '../src/db';
import { GridModel, UpdateRequest, User } from '../src/models';
import { signToken } from '../src/utils/signToken';

// Questi test usano un vero database Postgres (database "pathfinding_test").
// Prima di ogni test le tabelle vengono ricreate e vengono inseriti 3 utenti.

let admin: User, alice: User, bob: User;
const authOf = (user: User) => ({ Authorization: `Bearer ${signToken(user)}` });

// Legge un utente aggiornato dal database
const creditOf = async (user: User) => (await User.findByPk(user.id))!.credit;

// Alice crea un modello 3x3 vuoto e restituisce il suo id
async function createModelForAlice(grid = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]) {
  const res = await request(app).post('/models').set(authOf(alice)).send({ name: 'Test', grid });
  expect(res.status).toBe(201);
  return res.body.model.id as string;
}

beforeAll(async () => {
  await sequelize.authenticate(); // se il database di test non esiste, il test fallisce qui con un messaggio chiaro
});

beforeEach(async () => {
  await sequelize.sync({ force: true });
  admin = await User.create({ email: 'admin@test.it', role: 'admin', credit: 0 });
  alice = await User.create({ email: 'alice@test.it', credit: 100 });
  bob = await User.create({ email: 'bob@test.it', credit: 100 });
});

afterAll(async () => {
  await sequelize.close();
});

describe('creating and executing a model', () => {
  test('creation costs 0.025 per cell and saves the model', async () => {
    const res = await request(app).post('/models').set(authOf(alice)).send({ name: 'A', grid: [[0, 0], [0, 0]] });
    expect(res.status).toBe(201);
    expect(res.body.cost).toBe(0.1); // 4 celle x 0.025
    expect(await creditOf(alice)).toBe(99.9);
  });

  test('not enough credit -> 402 and no model is created', async () => {
    await alice.update({ credit: 0.05 });
    const res = await request(app).post('/models').set(authOf(alice)).send({ name: 'A', grid: [[0, 0], [0, 0]] });
    expect(res.status).toBe(402);
    expect(await GridModel.count()).toBe(0);
    expect(await creditOf(alice)).toBe(0.05);
  });

  test('execute returns path, cost and time, and charges the user', async () => {
    const modelId = await createModelForAlice(); // 3x3 = 0.225 token
    const res = await request(app)
      .post(`/models/${modelId}/execute`)
      .set(authOf(alice))
      .send({ start: { x: 0, y: 0 }, goal: { x: 2, y: 2 } });
    expect(res.status).toBe(200);
    expect(res.body.found).toBe(true);
    expect(res.body.pathCost).toBe(4);
    expect(res.body.timeMs).toBeGreaterThanOrEqual(0);
    expect(res.body.tokensCharged).toBe(0.225);
    expect(await creditOf(alice)).toBe(99.55); // 100 - 0.225 - 0.225
  });

  test('start on an obstacle -> 400 and nothing is charged', async () => {
    const modelId = await createModelForAlice([[1, 0], [0, 0]]);
    const before = await creditOf(alice);
    const res = await request(app).post(`/models/${modelId}/execute`).set(authOf(alice))
      .send({ start: { x: 0, y: 0 }, goal: { x: 1, y: 1 } });
    expect(res.status).toBe(400);
    expect(await creditOf(alice)).toBe(before);
  });
});

describe('updates and approvals', () => {
  test('the owner changes a cell directly (accepted) and the version goes up', async () => {
    const modelId = await createModelForAlice();
    const res = await request(app).post(`/models/${modelId}/updates`).set(authOf(alice))
      .send({ cells: [{ x: 1, y: 1, value: 1 }] });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('accepted');
    expect(res.body.newVersion).toBe(2);
  });

  test('another user makes a pending request; only the owner can approve it', async () => {
    const modelId = await createModelForAlice();
    const created = await request(app).post(`/models/${modelId}/updates`).set(authOf(bob))
      .send({ cells: [{ x: 0, y: 0, value: 1 }] });
    expect(created.body.status).toBe('pending');
    expect(created.body.cost).toBe(0.35);
    const requestId = created.body.requests[0].id;

    const status = await request(app).get(`/models/${modelId}/status`).set(authOf(bob));
    expect(status.body.hasPending).toBe(true);

    // Bob NON è il proprietario: 403
    const byBob = await request(app).post('/updates/decide').set(authOf(bob)).send({ approve: [requestId] });
    expect(byBob.status).toBe(403);

    // Alice vede la richiesta e la approva
    const pending = await request(app).get('/updates/pending').set(authOf(alice));
    expect(pending.body[0].id).toBe(requestId);
    expect(pending.body[0].model.id).toBe(modelId); // il nome della proprietà è "model", non "GridModel"
    const byAlice = await request(app).post('/updates/decide').set(authOf(alice)).send({ approve: [requestId] });
    expect(byAlice.status).toBe(200);

    const model = await GridModel.findByPk(modelId);
    expect(model!.grid[0][0]).toBe(1);
    expect(model!.version).toBe(2);
  });

  test('a rejected request does not change the grid', async () => {
    const modelId = await createModelForAlice();
    const created = await request(app).post(`/models/${modelId}/updates`).set(authOf(bob))
      .send({ cells: [{ x: 0, y: 0, value: 1 }] });
    const requestId = created.body.requests[0].id;
    await request(app).post('/updates/decide').set(authOf(alice)).send({ reject: [requestId] });

    const model = await GridModel.findByPk(modelId);
    expect(model!.grid[0][0]).toBe(0);
    expect(model!.version).toBe(1);
    const history = await request(app).get(`/models/${modelId}/updates?status=rejected`).set(authOf(alice));
    expect(history.body).toHaveLength(1);
  });

  test('deciding the same request twice -> 409', async () => {
    const modelId = await createModelForAlice();
    const created = await request(app).post(`/models/${modelId}/updates`).set(authOf(bob))
      .send({ cells: [{ x: 0, y: 0, value: 1 }] });
    const requestId = created.body.requests[0].id;
    const first = await request(app).post('/updates/decide').set(authOf(alice)).send({ approve: [requestId] });
    const second = await request(app).post('/updates/decide').set(authOf(alice)).send({ reject: [requestId] });
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
  });

  test('history can be filtered by date', async () => {
    const modelId = await createModelForAlice();
    await request(app).post(`/models/${modelId}/updates`).set(authOf(alice)).send({ cells: [{ x: 0, y: 0, value: 1 }] });
    const all = await request(app).get(`/models/${modelId}/updates`).set(authOf(alice));
    expect(all.body).toHaveLength(1);
    const past = await request(app).get(`/models/${modelId}/updates?to=2000-01-01`).set(authOf(alice));
    expect(past.body).toHaveLength(0);
    const wrongOrder = await request(app).get(`/models/${modelId}/updates?from=2030-01-01&to=2020-01-01`).set(authOf(alice));
    expect(wrongOrder.status).toBe(400);
  });
});

describe('credit and admin', () => {
  test('admin recharges a user; a normal user cannot; an admin with credit 0 can', async () => {
    const byUser = await request(app).post('/admin/recharge').set(authOf(bob)).send({ email: 'alice@test.it', credit: 5 });
    expect(byUser.status).toBe(403);
    const byAdmin = await request(app).post('/admin/recharge').set(authOf(admin)).send({ email: 'alice@test.it', credit: 5 });
    expect(byAdmin.status).toBe(200);
    expect(byAdmin.body.credit).toBe(105);
  });

  test('recharge with a huge or negative amount -> 400 (not 500)', async () => {
    const huge = await request(app).post('/admin/recharge').set(authOf(admin)).send({ email: 'alice@test.it', credit: 1e30 });
    expect(huge.status).toBe(400);
    const negative = await request(app).post('/admin/recharge').set(authOf(admin)).send({ email: 'alice@test.it', credit: -5 });
    expect(negative.status).toBe(400);
  });
});

// Questi test mandano molte richieste INSIEME, come succederebbe con tanti utenti reali.
describe('many requests at the same time', () => {
  test('parallel updates of different cells are all applied (no lost update)', async () => {
    const modelId = await createModelForAlice(Array.from({ length: 5 }, () => Array(5).fill(0)));
    const cells = Array.from({ length: 10 }, (_, i) => ({ x: i % 5, y: Math.floor(i / 5), value: 1 }));
    const results = await Promise.all(
      cells.map((cell) => request(app).post(`/models/${modelId}/updates`).set(authOf(alice)).send({ cells: [cell] }))
    );
    expect(results.every((r) => r.status === 201)).toBe(true);

    const model = await GridModel.findByPk(modelId);
    expect(model!.grid.flat().filter((v) => v === 1)).toHaveLength(10); // tutte e 10 le celle
    expect(model!.version).toBe(11);
  });

  test('approving and rejecting the same request at the same time: only one wins', async () => {
    const modelId = await createModelForAlice();
    const created = await request(app).post(`/models/${modelId}/updates`).set(authOf(bob))
      .send({ cells: [{ x: 0, y: 0, value: 1 }] });
    const requestId = created.body.requests[0].id;

    const [a, b] = await Promise.all([
      request(app).post('/updates/decide').set(authOf(alice)).send({ approve: [requestId] }),
      request(app).post('/updates/decide').set(authOf(alice)).send({ reject: [requestId] }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);

    // Lo stato finale e la griglia devono essere coerenti tra loro
    const saved = await UpdateRequest.findByPk(requestId);
    const model = await GridModel.findByPk(modelId);
    expect(model!.grid[0][0]).toBe(saved!.status === 'accepted' ? 1 : 0);
  });

  test('parallel executes cannot spend more credit than the user has', async () => {
    const modelId = await createModelForAlice();
    await bob.update({ credit: 0.3 }); // basta per UNA sola esecuzione da 0.225
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app).post(`/models/${modelId}/execute`).set(authOf(bob)).send({ start: { x: 0, y: 0 }, goal: { x: 2, y: 2 } })
      )
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await creditOf(bob)).toBe(0.075);
  });

  test('recharges and executes at the same time: no credit is lost', async () => {
    const modelId = await createModelForAlice([[0, 0], [0, 0]]); // costo 0.1
    const jobs: Promise<request.Response>[] = [];
    for (let i = 0; i < 10; i++) {
      jobs.push(request(app).post(`/models/${modelId}/execute`).set(authOf(bob)).send({ start: { x: 0, y: 0 }, goal: { x: 1, y: 1 } }));
      jobs.push(request(app).post('/admin/recharge').set(authOf(admin)).send({ email: 'bob@test.it', credit: 1 }));
    }
    await Promise.all(jobs);
    expect(await creditOf(bob)).toBe(109); // 100 + 10 ricariche - 10 esecuzioni da 0.1
  });
});
