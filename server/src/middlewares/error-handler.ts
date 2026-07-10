import { Request, Response, NextFunction } from "express";
import { AppError } from "../utils/error";
import { logger } from "../utils/logger";

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const requestId = req.headers["x-request-id"] || `req_${Date.now()}`;

  if (err instanceof AppError) {
    logger.warn(
      { code: err.code, status: err.status, message: err.message, requestId },
      "Client request error"
    );
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        requestId,
      },
    });
    return;
  }

  logger.error(
    { err: err.message, stack: err.stack, requestId },
    "Internal server error"
  );
  
  res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred. Please try again later.",
      requestId,
    },
  });
}
