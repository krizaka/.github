/** A guard refused: the deploy stops before anything changes. `guard` names the rule (context, team, indexing, secrets, …). */
export class GuardError extends Error {
  constructor(guard, message) {
    super(`[${guard}] ${message}`);
    this.name = "GuardError";
    this.guard = guard;
  }
}

/** The one line a command ends on when it stops: a guard's refusal, or a failure. */
export const printError = (error) => console.error(error instanceof GuardError ? `REFUSED ${error.message}` : `FAILED ${error.message}`);
