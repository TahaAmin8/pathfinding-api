import { Transaction } from 'sequelize';
import { sequelize } from '../db';
import { User } from '../models';
import { ErrorFactory } from '../utils/HttpError';
import { MAX_CREDIT, MAX_RECHARGE, round } from '../utils/costs';

// Sottrae token all'utente. Va chiamata dentro una transazione:
// se qualcosa va storto dopo, l'addebito viene annullato.
export async function charge(userId: number, amount: number, t: Transaction): Promise<number> {
  // lock = blocca la riga finché la transazione non finisce (evita doppi addebiti simultanei)
  const user = await User.findByPk(userId, { transaction: t, lock: t.LOCK.UPDATE });
  if (!user) throw ErrorFactory.notFound('Utente non trovato');
  if (user.credit < amount)
    throw ErrorFactory.paymentRequired(`Credito insufficiente: servono ${amount}, disponibili ${user.credit}`);
  user.credit = round(user.credit - amount);
  await user.save({ transaction: t });
  return user.credit;
}

// Ricarica (solo admin): aggiunge token all'utente con quella mail
export async function recharge(email: unknown, amount: unknown) {
  if (typeof email !== 'string' || !email || email.length > 255) throw ErrorFactory.badRequest('email obbligatoria');
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0)
    throw ErrorFactory.badRequest('credit deve essere un numero > 0');
  if (amount > MAX_RECHARGE) throw ErrorFactory.badRequest(`Una ricarica può essere al massimo ${MAX_RECHARGE}`);

  // Transazione + lock: così una ricarica non si sovrappone a un addebito fatto nello stesso momento
  return sequelize.transaction(async (t) => {
    const user = await User.findOne({ where: { email }, transaction: t, lock: t.LOCK.UPDATE });
    if (!user) throw ErrorFactory.notFound('Utente non trovato');

    const newCredit = round(user.credit + amount);
    if (newCredit > MAX_CREDIT) throw ErrorFactory.badRequest(`Il credito di un utente non può superare ${MAX_CREDIT}`);

    user.credit = newCredit;
    await user.save({ transaction: t });
    return { email: user.email, credit: user.credit };
  });
}
