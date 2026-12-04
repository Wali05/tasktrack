import type { Request, Response } from "express";
import { getAuth } from "../../lib/http.js";
import { emptyBodySchema, idParamsSchema, parseBody, parseParams } from "../../lib/validate.js";
import { updateTimeLogSchema } from "./timeLogs.schemas.js";
import { timeLogsService } from "./timeLogs.service.js";

export const timeLogsController = {
  /** POST /tasks/:id/timer/start (no body: the server stamps the start time) */
  async start(req: Request, res: Response): Promise<void> {
    const { id } = parseParams(idParamsSchema, req);
    parseBody(emptyBodySchema, req);
    // serverTime lets clients measure their clock offset and show skew-free elapsed time.
    res.status(201).json({ ...(await timeLogsService.start(getAuth(req).user.id, id)), serverTime: new Date() });
  },

  /** POST /tasks/:id/timer/stop (no body: the server stamps the end time) */
  async stop(req: Request, res: Response): Promise<void> {
    const { id } = parseParams(idParamsSchema, req);
    parseBody(emptyBodySchema, req);
    res.json({ timeLog: await timeLogsService.stop(getAuth(req).user.id, id), serverTime: new Date() });
  },

  /** GET /timer/current → { runningTimer: … | null, serverTime } */
  async current(req: Request, res: Response): Promise<void> {
    res.json({ runningTimer: await timeLogsService.current(getAuth(req).user.id), serverTime: new Date() });
  },

  /** GET /tasks/:id/time-logs */
  async listForTask(req: Request, res: Response): Promise<void> {
    const { id } = parseParams(idParamsSchema, req);
    res.json({ timeLogs: await timeLogsService.listForTask(getAuth(req).user.id, id) });
  },

  async update(req: Request, res: Response): Promise<void> {
    const { id } = parseParams(idParamsSchema, req);
    const input = parseBody(updateTimeLogSchema, req);
    res.json({ timeLog: await timeLogsService.update(getAuth(req).user.id, id, input) });
  },

  async delete(req: Request, res: Response): Promise<void> {
    const { id } = parseParams(idParamsSchema, req);
    await timeLogsService.delete(getAuth(req).user.id, id);
    res.status(204).end();
  },
};
