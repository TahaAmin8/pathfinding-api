import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { User } from '../src/models';
import { signToken } from '../src/utils/signToken';

// Questi test usano un utente "finto" (mock): non serve il database.
const fakeUser = (role: 'user' | 'admin', credit: number) =>
  ({ id: 7, email: 'x@x.it', role, credit } as unknown as User);

// Fa credere al server che nel database esista questo utente
const mockUserInDatabase = (user: User) => jest.spyOn(User, 'findByPk').mockResolvedValue(user);

describe('authentication middleware (JWT RS256)', () => {
  afterEach(() => jest.restoreAllMocks());

  test('no token -> 401', async () => {
    const res = await request(app).get('/models');
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/Token mancante/);
  });

  test('token signed with the wrong key and algorithm -> 401', async () => {
    const badToken = jwt.sign({ sub: '7' }, 'segreto-sbagliato'); // HS256, non RS256
    const res = await request(app).get('/models').set('Authorization', `Bearer ${badToken}`);
    expect(res.status).toBe(401);
  });

  test('token with algorithm "none" -> 401', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: '1', role: 'admin' })).toString('base64url');
    const res = await request(app).get('/models').set('Authorization', `Bearer ${header}.${payload}.`);
    expect(res.status).toBe(401);
  });

  test('expired token -> 401', async () => {
    const privateKey = process.env.PRIVATE_KEY as string;
    const expired = jwt.sign({ sub: '7' }, privateKey, { algorithm: 'RS256', expiresIn: -10 });
    const res = await request(app).get('/models').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
  });

  test('valid signature but no "sub" (user id) -> 401', async () => {
    const privateKey = process.env.PRIVATE_KEY as string;
    const noSub = jwt.sign({ email: 'a@a.it' }, privateKey, { algorithm: 'RS256' });
    const res = await request(app).get('/models').set('Authorization', `Bearer ${noSub}`);
    expect(res.status).toBe(401);
  });

  test('normal user with credit 0 -> 401', async () => {
    const user = fakeUser('user', 0);
    mockUserInDatabase(user);
    const res = await request(app).get('/models').set('Authorization', `Bearer ${signToken(user)}`);
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/esauriti/);
  });

  test('admin with credit 0 is NOT blocked (so he can still recharge users)', async () => {
    const admin = fakeUser('admin', 0);
    mockUserInDatabase(admin);
    // /nope non esiste: se arriviamo al 404 vuol dire che l'autenticazione è passata
    const res = await request(app).get('/nope').set('Authorization', `Bearer ${signToken(admin)}`);
    expect(res.status).toBe(404);
  });

  test('normal user on an admin route -> 403', async () => {
    const user = fakeUser('user', 10);
    mockUserInDatabase(user);
    const res = await request(app)
      .post('/admin/recharge')
      .set('Authorization', `Bearer ${signToken(user)}`)
      .send({ email: 'a@a.it', credit: 5 });
    expect(res.status).toBe(403);
  });

  test('the JWT contains only the user metadata', () => {
    const payload = jwt.decode(signToken(fakeUser('user', 10))) as any;
    expect(Object.keys(payload).sort()).toEqual(['email', 'exp', 'iat', 'role', 'sub']);
    expect(typeof payload.sub).toBe('string'); // per standard "sub" è una stringa
  });
});
