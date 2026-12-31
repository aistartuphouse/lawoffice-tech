export type AiErrorKind =
  | "config"
  | "credit"
  | "rate_limit"
  | "unavailable"
  | "timeout"
  | "rejected"
  | "declined"
  | "cut_off"
  | "bad_output";

/**
 * Why a request to an AI failed. The message never holds a key, a prompt or
 * anything from a case, so it is safe to log.
 */
export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
    readonly headers?: Headers
  ) {
    super(message);
    this.name = "AiError";
  }
}
