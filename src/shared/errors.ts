export type ErrorCode =
  "BAD_REQUEST" | "NOT_FOUND" | "INTERNAL_ERROR" | "INVALID_CSV_HEADER";

export interface InvalidCsvHeaderDetails {
  missing: string[];
  duplicated: string[];
  expected: readonly string[];
  received: string[];
}

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    // new.target is the subclass being built, so name is "NotFoundError", etc.
    this.name = new.target.name;
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found") {
    super(404, "NOT_FOUND", message);
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, "BAD_REQUEST", message, details);
  }
}

export class InvalidCsvHeaderError extends AppError {
  constructor(preset: string, details: InvalidCsvHeaderDetails) {
    super(
      400,
      "INVALID_CSV_HEADER",
      buildHeaderMessage(preset, details),
      details,
    );
  }
}

function buildHeaderMessage(
  preset: string,
  details: InvalidCsvHeaderDetails,
): string {
  if (details.received.length === 0) {
    return `The file has no header row. Preset "${preset}" expects the columns: ${details.expected.join(", ")}.`;
  }

  const problems: string[] = [];

  if (details.missing.length > 0) {
    problems.push(`Missing columns: ${details.missing.join(", ")}.`);
  }

  if (details.duplicated.length > 0) {
    problems.push(`Duplicated columns: ${details.duplicated.join(", ")}.`);
  }

  return `Invalid header for preset "${preset}". ${problems.join(" ")}`;
}
