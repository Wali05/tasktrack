import { Router } from "express";
import { summaryController } from "./summary.controller.js";

/** Mounted at /api/summary behind requireAuth. */
export const summaryRouter = Router();
summaryRouter.get("/daily", summaryController.daily);
summaryRouter.get("/weekly", summaryController.weekly);
