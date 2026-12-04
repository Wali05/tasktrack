import type { Request, Response } from "express";
import { getAuth } from "../../lib/http.js";
import { parseQuery } from "../../lib/validate.js";
import { summaryQuerySchema } from "./summary.schemas.js";
import { summaryService } from "./summary.service.js";

export const summaryController = {
  /** GET /summary/daily?timezone=Europe/Berlin */
  async daily(req: Request, res: Response): Promise<void> {
    const { timezone } = parseQuery(summaryQuerySchema, req);
    res.json({ summary: await summaryService.daily(getAuth(req).user.id, timezone) });
  },

  /** GET /summary/weekly?timezone=Europe/Berlin */
  async weekly(req: Request, res: Response): Promise<void> {
    const { timezone } = parseQuery(summaryQuerySchema, req);
    res.json({ weekly: await summaryService.weekly(getAuth(req).user.id, timezone) });
  },
};
