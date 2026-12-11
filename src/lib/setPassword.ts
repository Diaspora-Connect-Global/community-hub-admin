/**
 * Logic for the public "set your password" page that a new administrator reaches
 * from the welcome email.
 *
 * The backend has no token-link flow: the password is set with the admin-only one-time-code
 * reset (`requestAdminPasswordReset(email)` sends the code, `resetAdminPassword(email, code,
 * newPassword)` consumes it). Unlike the shared user reset, it can only ever touch an admin
 * account, even when a user account shares the address.
 *
 * Kept free of React and of any GraphQL client so it can be unit-tested; the page injects
 * the two requests.
 */

import { adminErrorCode } from "@/lib/adminSecurityErrors";

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Same character class auth-service accepts as a "special character".
const SPECIAL_RE = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/;

export type SetPasswordErrorKey =
  | "errEmail"
  | "errCode"
  | "errTooShort"
  | "errTooLong"
  | "errUpper"
  | "errLower"
  | "errNumber"
  | "errSpecial"
  | "errMismatch"
  | "errInvalidCode"
  | "errWeak"
  | "errGeneric"
  | "errRateLimited"
  | "errSend";

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

/** Mirrors auth-service's password strength rule (length 12-128, upper, lower, digit, symbol). */
export function passwordIssue(password: string): SetPasswordErrorKey | null {
  if (password.length < PASSWORD_MIN_LENGTH) return "errTooShort";
  if (password.length > PASSWORD_MAX_LENGTH) return "errTooLong";
  if (!/[A-Z]/.test(password)) return "errUpper";
  if (!/[a-z]/.test(password)) return "errLower";
  if (!/[0-9]/.test(password)) return "errNumber";
  if (!SPECIAL_RE.test(password)) return "errSpecial";
  return null;
}

export interface SetPasswordParams {
  email: string;
  code: string;
}

/** Optional prefill from the link (`?email=` and `?code=`); never trusted beyond prefilling. */
export function readSetPasswordParams(search: string): SetPasswordParams {
  const params = new URLSearchParams(search);
  const clean = (v: string | null, max: number) => (v ?? "").trim().slice(0, max);
  return { email: clean(params.get("email"), 254), code: clean(params.get("code"), 32) };
}

export interface SetPasswordApi {
  /** Always resolves true for a well-formed request (no account enumeration). */
  requestReset: (email: string) => Promise<boolean>;
  /** Resolves true on success; a refusal throws a GraphQL error carrying extensions.code. */
  resetPassword: (input: { email: string; code: string; newPassword: string }) => Promise<boolean>;
}

export type SetPasswordOutcome = { ok: true } | { ok: false; error: SetPasswordErrorKey };

export async function requestCode(email: string, api: SetPasswordApi): Promise<SetPasswordOutcome> {
  if (!isValidEmail(email)) return { ok: false, error: "errEmail" };
  try {
    return (await api.requestReset(email.trim())) ? { ok: true } : { ok: false, error: "errSend" };
  } catch (err) {
    return { ok: false, error: adminErrorCode(err) === "RATE_LIMITED" ? "errRateLimited" : "errSend" };
  }
}

function resetErrorKey(err: unknown): SetPasswordErrorKey {
  switch (adminErrorCode(err)) {
    case "ADMIN_RESET_CODE_INVALID":
      return "errInvalidCode";
    case "ADMIN_PASSWORD_WEAK":
      return "errWeak";
    case "RATE_LIMITED":
      return "errRateLimited";
    default:
      return "errGeneric";
  }
}

export async function submitNewPassword(
  input: { email: string; code: string; password: string; confirm: string },
  api: SetPasswordApi,
): Promise<SetPasswordOutcome> {
  if (!isValidEmail(input.email)) return { ok: false, error: "errEmail" };
  if (!input.code.trim()) return { ok: false, error: "errCode" };
  const issue = passwordIssue(input.password);
  if (issue) return { ok: false, error: issue };
  if (input.password !== input.confirm) return { ok: false, error: "errMismatch" };
  try {
    const done = await api.resetPassword({
      email: input.email.trim(),
      code: input.code.trim(),
      newPassword: input.password,
    });
    return done ? { ok: true } : { ok: false, error: "errGeneric" };
  } catch (err) {
    return { ok: false, error: resetErrorKey(err) };
  }
}
