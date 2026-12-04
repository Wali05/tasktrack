import cookieParser from "cookie-parser";
import express, { Router, type Express } from "express";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";

export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  const api = Router();
  api.use("/health", healthRouter);
  api.use("/auth", authRouter);
  // Future protected routers mount here with requireAuth, e.g.:
  //   api.use("/tasks", requireAuth, tasksRouter);

  app.use("/api", api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
