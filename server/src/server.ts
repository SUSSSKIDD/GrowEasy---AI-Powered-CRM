import app from "./app";
import { env } from "./config/env";
import { logger } from "./utils/logger";
import { startSqsWorker, stopSqsWorker } from "./services/jobs/sqs-worker";

const server = app.listen(env.PORT, () => {
  logger.info(`🚀 GrowEasy CSV Importer Backend running on port ${env.PORT} in ${env.NODE_ENV} mode`);
  
  // Start the background SQS polling loop
  startSqsWorker().catch((err) => {
    logger.error({ err: err.message }, "Failed to start background SQS worker");
  });
});

process.on("SIGTERM", () => {
  logger.info("SIGTERM signal received. Shutting down gracefully...");
  stopSqsWorker();
  server.close(() => {
    logger.info("HTTP server closed.");
  });
});
