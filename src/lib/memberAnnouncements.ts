import { GraphQLRequestError } from "@/services/graphql/client";

/** Contract limits (title/body are measured after trim on the server). */
export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_BODY_MAX = 2000;

/** `extensions.code` values the gateway answers for member announcements. */
export const ANNOUNCEMENT_ERROR_CODES = [
  "MEMBER_ANNOUNCEMENTS_NOT_ENABLED",
  "MEMBER_ANNOUNCEMENT_NOT_ALLOWED",
  "MEMBER_ANNOUNCEMENT_INVALID",
  "MEMBER_ANNOUNCEMENT_LIMIT_REACHED",
  "MEMBER_ANNOUNCEMENT_NO_RECIPIENTS",
  "MEMBER_ANNOUNCEMENT_UNAVAILABLE",
] as const;

export type AnnouncementErrorCode = (typeof ANNOUNCEMENT_ERROR_CODES)[number];

/** The announcement error code carried by a failed request, if any. */
export function announcementErrorCode(err: unknown): AnnouncementErrorCode | null {
  if (!(err instanceof GraphQLRequestError)) return null;
  for (const e of err.errors) {
    const code = e?.extensions?.code;
    if (typeof code === "string" && (ANNOUNCEMENT_ERROR_CODES as readonly string[]).includes(code)) {
      return code as AnnouncementErrorCode;
    }
  }
  return null;
}

/** i18n key (under `memberAnnouncements.errors`) for any failure; unknown codes get the generic one. */
export function announcementErrorKey(err: unknown): string {
  const code = announcementErrorCode(err);
  return `memberAnnouncements.errors.${code ?? "GENERIC"}`;
}

/** Sends left in the window (never negative). */
export function sendsLeft(quota: { limit: number; used: number }): number {
  return Math.max(0, quota.limit - quota.used);
}

/** Parse an ISO timestamp; null when absent or invalid. */
export function parseIso(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}
