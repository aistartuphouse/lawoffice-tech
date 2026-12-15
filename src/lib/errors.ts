/**
 * An error whose message is written for end users and is safe to display.
 * Any other error is treated as internal: logged on the server and replaced
 * with a generic message before it reaches the browser.
 */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

export function publicErrorMessage(
  err: unknown,
  fallback: string,
  context: string
): string {
  if (err instanceof UserFacingError) return err.message;
  console.error(`[${context}]`, err);
  return fallback;
}
