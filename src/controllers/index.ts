import { Request, Response } from 'express';
import { recharge } from '../services/creditService';
import * as models from '../services/modelService';
import * as updates from '../services/updateService';

// I controller leggono la richiesta, chiamano il service e rispondono. Niente logica di business qui.
const me = (req: Request) => req.user!; // l'utente è impostato dal middleware authenticate

export const createModel = async (req: Request, res: Response) =>
  res.status(201).json(await models.createModel(me(req), req.body));

export const listMyModels = async (req: Request, res: Response) =>
  res.json(await models.listMine(me(req), req.query));

export const modelStatus = async (req: Request, res: Response) =>
  res.json(await models.getStatus(req.params.id));

export const executeModel = async (req: Request, res: Response) =>
  res.json(await models.execute(me(req), req.params.id, req.body));

export const requestUpdate = async (req: Request, res: Response) =>
  res.status(201).json(await updates.requestUpdate(me(req), req.params.id, req.body));

export const modelHistory = async (req: Request, res: Response) =>
  res.json(await updates.history(req.params.id, req.query));

export const pendingRequests = async (req: Request, res: Response) =>
  res.json(await updates.listPending(me(req), req.query));

export const decideRequests = async (req: Request, res: Response) =>
  res.json(await updates.decide(me(req), req.body));

export const rechargeUser = async (req: Request, res: Response) =>
  res.json(await recharge(req.body?.email, req.body?.credit));
