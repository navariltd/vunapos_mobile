/** Local validation metadata; server and configuration errors remain form-level. */
export class ActionFieldError extends Error {
  constructor(public readonly field: string, message: string) { super(message); }
}
export function fieldIssue(validate: () => unknown): ActionFieldError | null {
  try { validate(); return null; }
  catch (error) { return error instanceof ActionFieldError ? error : null; }
}
