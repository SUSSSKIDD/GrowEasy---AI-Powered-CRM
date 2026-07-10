import { logger } from "./logger";

export interface RetryOptions {
  retries?: number;
  minTimeoutMs?: number;
  factor?: number;
  jitter?: boolean;
}

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const retries = options.retries ?? 3;
  const minTimeoutMs = options.minTimeoutMs ?? 1000;
  const factor = options.factor ?? 2;
  const jitter = options.jitter ?? true;

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      attempt++;
      if (attempt > retries) {
        throw error;
      }

      let delay = minTimeoutMs * Math.pow(factor, attempt - 1);
      if (jitter) {
        delay = delay * (0.5 + Math.random() * 0.5);
      }

      logger.warn(
        { attempt, delayMs: Math.round(delay), error: (error as Error).message },
        "Retrying operation due to failure"
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
