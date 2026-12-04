import type { Request, Response } from "express";
import { getAuth } from "../../lib/http.js";
import { idParamsSchema, parseBody, parseParams, parseQuery } from "../../lib/validate.js";
import { createTaskSchema, listTasksQuerySchema, suggestTaskSchema, updateTaskSchema } from "./tasks.schemas.js";
import { tasksService } from "./tasks.service.js";

export const tasksController = {
  async list(req: Request, res: Response): Promise<void> {
    const { status } = parseQuery(listTasksQuerySchema, req);
    res.json({ tasks: await tasksService.list(getAuth(req).user.id, status) });
  },

  async get(req: Request, res: Response): Promise<void> {
    const { id } = parseParams(idParamsSchema, req);
    res.json({ task: await tasksService.get(getAuth(req).user.id, id) });
  },

  async create(req: Request, res: Response): Promise<void> {
    const input = parseBody(createTaskSchema, req);
    res.status(201).json({ task: await tasksService.create(getAuth(req).user.id, input) });
  },

  async update(req: Request, res: Response): Promise<void> {
    const { id } = parseParams(idParamsSchema, req);
    const input = parseBody(updateTaskSchema, req);
    res.json({ task: await tasksService.update(getAuth(req).user.id, id, input) });
  },

  async delete(req: Request, res: Response): Promise<void> {
    const { id } = parseParams(idParamsSchema, req);
    await tasksService.delete(getAuth(req).user.id, id);
    res.status(204).end();
  },

  async suggest(req: Request, res: Response): Promise<void> {
    const { naturalLanguageInput } = parseBody(suggestTaskSchema, req);
    res.json({ suggestion: await tasksService.suggest(naturalLanguageInput) });
  },
};
