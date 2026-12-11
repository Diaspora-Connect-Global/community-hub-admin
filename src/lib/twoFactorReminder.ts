/**
 * "Remind me later" for the two-step verification recommendation. The flag lives in
 * sessionStorage for the current sign-in and is cleared on every sign-in and sign-out.
 */
const KEY = "admin_2fa_reminder_dismissed";

function store(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function isTwoFactorReminderDismissed(): boolean {
  return store()?.getItem(KEY) === "1";
}

export function dismissTwoFactorReminder(): void {
  try {
    store()?.setItem(KEY, "1");
  } catch {
    /* a blocked storage just means the reminder may show again */
  }
}

export function clearTwoFactorReminderDismissal(): void {
  try {
    store()?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
