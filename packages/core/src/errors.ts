/** Stable error codes so the CLI and MCP server can map failures to clear messages. */
export type CareerPilotErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'SENSITIVE_DATA'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_STATE'
  | 'UNSAFE_PATH'
  | 'NOT_INTERACTIVE'
  | 'ENVIRONMENT';

export class CareerPilotError extends Error {
  readonly code: CareerPilotErrorCode;
  readonly details: readonly string[];

  constructor(code: CareerPilotErrorCode, message: string, details: readonly string[] = []) {
    super(message);
    this.name = 'CareerPilotError';
    this.code = code;
    this.details = details;
  }
}

export function isCareerPilotError(value: unknown): value is CareerPilotError {
  return value instanceof CareerPilotError;
}
