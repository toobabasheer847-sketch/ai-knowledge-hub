import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { env } from "./config/env";
import authRouter from "./routes/auth.routes";
import documentsRouter from "./routes/documents.routes";
import healthRouter from "./routes/health.routes";
import { errorHandler } from "./middleware/error-handler";

const app = express();

app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.use("/api", healthRouter);
app.use("/api/auth", authRouter);
app.use("/api/documents", documentsRouter);
app.use(errorHandler);

export default app;
