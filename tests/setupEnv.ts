// Chiavi RS256 temporanee per i test (così i test non dipendono dal file .env)
import { generateKeyPairSync } from 'crypto';
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
process.env.PRIVATE_KEY = privateKey;
process.env.PUBLIC_KEY = publicKey;
