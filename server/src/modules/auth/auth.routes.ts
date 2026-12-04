import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import { authController } from "./auth.controller.js";

export const authRouter = Router();

authRouter.post("/signup", authController.signup);
authRouter.post("/login", authController.login);
authRouter.post("/logout", authController.logout); // idempotent: 204 even without a session
authRouter.get("/me", requireAuth, authController.me);
