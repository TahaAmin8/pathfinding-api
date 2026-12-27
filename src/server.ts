import app from './app';
import { sequelize } from './db';
import './models'; // registra i modelli prima del sync

const port = Number(process.env.PORT) || 3000;

async function start() {
  // Senza chiave pubblica nessun token potrebbe essere verificato: meglio fermarsi subito con un messaggio chiaro
  if (!process.env.PUBLIC_KEY) {
    console.error('PUBLIC_KEY mancante: controlla il file .env');
    process.exit(1);
  }

  await sequelize.sync(); // crea le tabelle se non esistono
  const server = app.listen(port, () => console.log(`Server in ascolto su http://localhost:${port}`));

  // Quando Docker (o Ctrl+C) ferma il server, chiudiamo bene la connessione al database
  const shutdown = () => {
    server.close(async () => {
      await sequelize.close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((e) => {
  console.error('Impossibile avviare il server:', e);
  process.exit(1);
});
