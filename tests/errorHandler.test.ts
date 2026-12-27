import request from 'supertest';
import app from '../src/app';
import { GridModel, User } from '../src/models';
import { signToken } from '../src/utils/signToken';

const user = { id: 7, email: 'x@x.it', role: 'user', credit: 10 } as unknown as User;
const auth = () => ({ Authorization: `Bearer ${signToken(user)}` });

describe('error handling', () => {
  beforeEach(() => jest.spyOn(User, 'findByPk').mockResolvedValue(user)); // utente finto
  afterEach(() => jest.restoreAllMocks());

  test('unknown route -> 404', async () => {
    const res = await request(app).get('/nope').set(auth());
    expect(res.status).toBe(404);
  });

  test('broken JSON in the body -> 400 (not 500)', async () => {
    const res = await request(app).post('/models').set(auth()).set('Content-Type', 'application/json').send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/JSON/);
  });

  test('body bigger than 100kb -> 413', async () => {
    const hugeName = 'x'.repeat(200 * 1024);
    const res = await request(app).post('/models').set(auth()).send({ name: hugeName, grid: [[0]] });
    expect(res.status).toBe(413);
  });

  test('invalid data is rejected with 400 before touching the database', async () => {
    const longName = await request(app).post('/models').set(auth()).send({ name: 'x'.repeat(300), grid: [[0]] });
    expect(longName.status).toBe(400);
    const badIds = await request(app).post('/updates/decide').set(auth()).send({ approve: {} });
    expect(badIds.status).toBe(400);
  });

  test('an unexpected error gives a generic 500 without internal details', async () => {
    jest.spyOn(GridModel, 'findAll').mockRejectedValue(new Error('password del database: segreto'));
    jest.spyOn(console, 'error').mockImplementation(() => {}); // non riempire l'output del test
    const res = await request(app).get('/models').set(auth());
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('segreto');
  });
});
