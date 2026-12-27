import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../db';
import { GridOptions } from '../utils/pathfinding';

// ---------- Utente ----------
export class User extends Model {
  declare id: number;
  declare email: string;
  declare role: 'user' | 'admin';
  declare credit: number;
}
User.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    email: { type: DataTypes.STRING, unique: true, allowNull: false },
    // ENUM: il database accetta solo questi due valori
    role: { type: DataTypes.ENUM('user', 'admin'), allowNull: false, defaultValue: 'user' },
    // DECIMAL evita gli errori di arrotondamento dei numeri float (es. 0.1 + 0.2)
    credit: {
      type: DataTypes.DECIMAL(12, 3),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 }, // il credito non può mai diventare negativo
      get() {
        return Number(this.getDataValue('credit')); // Postgres restituisce i DECIMAL come stringa
      },
    },
  },
  { sequelize, tableName: 'users' }
);

// ---------- Modello (griglia) ----------
export class GridModel extends Model {
  declare id: string; // uuid
  declare ownerId: number;
  declare name: string;
  declare grid: number[][];
  declare version: number;
  declare options: GridOptions; // opzioni di astar-typescript (diagonali, euristica, peso...)
}
GridModel.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    ownerId: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING, allowNull: false },
    grid: { type: DataTypes.JSONB, allowNull: false }, // matrice di 0 / 1
    version: { type: DataTypes.INTEGER, defaultValue: 1 }, // sale di 1 a ogni aggiornamento approvato
    options: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  },
  {
    sequelize,
    tableName: 'models',
    indexes: [{ fields: ['ownerId'] }], // rende veloce la ricerca "i miei modelli"
  }
);

// ---------- Richiesta di aggiornamento (una riga = una cella) ----------
export class UpdateRequest extends Model {
  declare id: number;
  declare modelId: string;
  declare requesterId: number;
  declare x: number;
  declare y: number;
  declare value: number;
  declare status: 'pending' | 'accepted' | 'rejected';
  declare updatedAt: Date;
  declare model?: GridModel; // presente solo quando facciamo include del modello
}
UpdateRequest.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    modelId: { type: DataTypes.UUID, allowNull: false },
    requesterId: { type: DataTypes.INTEGER, allowNull: false },
    x: { type: DataTypes.INTEGER, allowNull: false },
    y: { type: DataTypes.INTEGER, allowNull: false },
    value: { type: DataTypes.INTEGER, allowNull: false, validate: { isIn: [[0, 1]] } }, // nuovo valore: 0 o 1
    status: { type: DataTypes.ENUM('pending', 'accepted', 'rejected'), allowNull: false, defaultValue: 'pending' },
  },
  {
    sequelize,
    tableName: 'update_requests',
    // indici per le ricerche più frequenti: per modello+stato e per data
    indexes: [{ fields: ['modelId', 'status'] }, { fields: ['updatedAt'] }],
  }
);

// ---------- Relazioni ----------
User.hasMany(GridModel, { foreignKey: 'ownerId' });
GridModel.belongsTo(User, { foreignKey: 'ownerId' });
GridModel.hasMany(UpdateRequest, { foreignKey: 'modelId' });
// as: 'model' => nel JSON la proprietà si chiama "model" (e non "GridModel")
UpdateRequest.belongsTo(GridModel, { foreignKey: 'modelId', as: 'model' });
