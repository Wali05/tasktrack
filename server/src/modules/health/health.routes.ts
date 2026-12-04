import { Router } from "express";
import { prisma } from "../../db/prisma.js";

export const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", database: "ok" });
  } catch (err) {
    console.error("Health check: database unreachable", err);
    res.status(503).json({ status: "degraded", database: "unreachable" });
  }
});
