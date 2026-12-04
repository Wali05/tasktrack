import { Router } from "express";
import { suggestionRateLimit } from "../../middleware/rateLimit.js";
import { timeLogsController } from "../timeLogs/timeLogs.controller.js";
import { tasksController } from "./tasks.controller.js";

/** Mounted at /api/tasks behind requireAuth. */
export const tasksRouter = Router();

tasksRouter.get("/", tasksController.list);
tasksRouter.post("/", tasksController.create);
tasksRouter.post("/suggest", suggestionRateLimit, tasksController.suggest);
tasksRouter.get("/:id", tasksController.get);
tasksRouter.patch("/:id", tasksController.update);
tasksRouter.delete("/:id", tasksController.delete);

// Time tracking scoped to a task
tasksRouter.post("/:id/timer/start", timeLogsController.start);
tasksRouter.post("/:id/timer/stop", timeLogsController.stop);
tasksRouter.get("/:id/time-logs", timeLogsController.listForTask);
