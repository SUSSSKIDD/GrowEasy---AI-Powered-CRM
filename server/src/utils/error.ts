export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number = 500
  ) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super("VALIDATION_ERROR", message, 400);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super("NOT_FOUND_ERROR", message, 404);
  }
}

export class AiProviderError extends AppError {
  constructor(message: string) {
    super("AI_PROVIDER_ERROR", message, 502);
  }
}

export class FileTooLargeError extends AppError {
  constructor(maxSizeMb: number) {
    super("FILE_TOO_LARGE", `File size exceeds the ${maxSizeMb}MB limit.`, 413);
  }
}
