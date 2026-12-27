import { Sequelize } from 'sequelize';
import dotenv from 'dotenv';
dotenv.config({ quiet: true });

// Pattern Singleton: il modulo viene caricato una sola volta, quindi esiste una sola connessione
export const sequelize = new Sequelize(
  process.env.DB_NAME || 'pathfinding',
  process.env.DB_USER || 'postgres',
  process.env.DB_PASS || 'postgres',
  {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 5432,
    dialect: 'postgres',
    logging: false,
  }
);
