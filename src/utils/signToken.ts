import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
dotenv.config({ quiet: true });

// Crea un JWT firmato con la chiave PRIVATA (RS256).
// Lo usano solo lo script seed e i test: il server NON ha bisogno della chiave privata,
// perché per controllare i token gli basta la chiave pubblica (vedi middleware/auth.ts).
// Il token contiene solo i dati essenziali dell'utente (id, email, ruolo).
export function signToken(user: { id: number; email: string; role: string }) {
  const privateKey = (process.env.PRIVATE_KEY || '').replace(/\\n/g, '\n');
  if (!privateKey) throw new Error('PRIVATE_KEY mancante nel file .env');

  // "sub" per standard JWT deve essere una stringa, quindi convertiamo l'id
  return jwt.sign({ sub: String(user.id), email: user.email, role: user.role }, privateKey, {
    algorithm: 'RS256',
    expiresIn: '30d',
  });
}
