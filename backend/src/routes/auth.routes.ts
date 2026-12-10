import { Router } from "express";
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
} from "../controllers/auth.controller";
import { requireAuthentication } from "../middleware/authenticate";

const authRouter = Router();

authRouter.post("/register", registerUser);
authRouter.post("/login", loginUser);
authRouter.get("/me", requireAuthentication, getCurrentUser);
authRouter.post("/logout", logoutUser);

export default authRouter;
