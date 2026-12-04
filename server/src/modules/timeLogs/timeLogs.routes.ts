import { Router } from "express";
import { timeLogsController } from "./timeLogs.controller.js";

/** Mounted at /api/time-logs behind requireAuth. */
export const timeLogsRouter = Router();
timeLogsRouter.patch("/:id", timeLogsController.update);
timeLogsRouter.delete("/:id", timeLogsController.delete);

/** Mounted at /api/timer behind requireAuth. */
export const timerRouter = Router();
timerRouter.get("/current", timeLogsController.current);
