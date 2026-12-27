import { isDevLoginOpen, isTestUserEmail, type DevLoginEnv } from "./dev-gate";

export interface AllowlistEnv extends DevLoginEnv {
  /** ALLOWED_EMAILS: comma separated. */
  allowedEmails: string | undefined;
}

/**
 * Who may have an account and a session (CLAUDE.md architecture rule 10).
 * Missing or empty means nobody. Test users pass only where the dev login works.
 */
export function mayUseKairoscope(email: string, env: AllowlistEnv): boolean {
  const wanted = email.trim().toLowerCase();
  if (!wanted) return false;
  const allowed = (env.allowedEmails ?? "").split(",").map((entry) => entry.trim().toLowerCase());
  if (allowed.includes(wanted)) return true;
  return isDevLoginOpen(env) && isTestUserEmail(wanted);
}
