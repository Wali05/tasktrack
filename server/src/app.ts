import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Router, type Express } from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { requireTrustedOrigin } from "./middleware/originCheck.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";

export function createApp(): Express {
  const app = express();

  // Number of trusted reverse proxies, so req.ip (used by rate limits) is the real client.
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(helmet());
  // In production the client normally reaches us same-origin via a Vercel rewrite, but
  // allow direct credentialed calls from the configured client origin(s) only.
  app.use(cors({ origin: env.CLIENT_ORIGINS, credentials: true, maxAge: 600 }));
  app.use(requireTrustedOrigin(env.CLIENT_ORIGINS));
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
