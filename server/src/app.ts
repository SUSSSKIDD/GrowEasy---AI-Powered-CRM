import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import uploadRoute from "./routes/upload.route";
import importRoute from "./routes/import.route";
import { errorHandler } from "./middlewares/error-handler";
import { env } from "./config/env";

const app = express();

// Security middlewares
app.use(helmet());
app.use(cors());
app.use(express.json());

// Apply rate limiting (e.g. 100 requests per 15 minutes)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: {
    error: {
      code: "TOO_MANY_REQUESTS",
      message: "Too many requests from this IP. Please try again later.",
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/", limiter);

// Wire API routes
app.use("/api/upload", uploadRoute);
app.use("/api/import", importRoute);

// Centralized error middleware
app.use(errorHandler);

export default app;
