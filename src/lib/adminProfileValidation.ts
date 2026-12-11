/** Client-side checks that mirror the server's admin profile rules (the server stays the authority). */
export const PROFILE_LIMITS = { bio: 500, location: 100, url: 255 } as const;

export type ProfileFieldError =
  | "bioTooLong"
  | "locationTooLong"
  | "urlTooLong"
  | "urlHttps"
  | "linkedinHost"
  | "xHost";

const LINKEDIN_HOSTS = ["linkedin.com", "www.linkedin.com"];
const X_HOSTS = ["x.com", "www.x.com", "twitter.com", "www.twitter.com"];

/** Empty is valid (it clears the field). */
export function urlProblem(raw: string, hosts?: string[], hostError?: ProfileFieldError): ProfileFieldError | null {
  const value = raw.trim();
  if (!value) return null;
  if (value.length > PROFILE_LIMITS.url) return "urlTooLong";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "urlHttps";
  }
  if (url.protocol !== "https:" || url.username || url.password) return "urlHttps";
  if (hosts && !hosts.includes(url.hostname.toLowerCase())) return hostError ?? "urlHttps";
  return null;
}

export interface WorkDetails {
  bio: string;
  location: string;
  websiteUrl: string;
  linkedinUrl: string;
  xUrl: string;
}

/** The first problem found, as `{ field, error }`, or null when everything is acceptable. */
export function validateWorkDetails(d: WorkDetails): { field: keyof WorkDetails; error: ProfileFieldError } | null {
  if (d.bio.trim().length > PROFILE_LIMITS.bio) return { field: "bio", error: "bioTooLong" };
  if (d.location.trim().length > PROFILE_LIMITS.location) return { field: "location", error: "locationTooLong" };
  const web = urlProblem(d.websiteUrl);
  if (web) return { field: "websiteUrl", error: web };
  const li = urlProblem(d.linkedinUrl, LINKEDIN_HOSTS, "linkedinHost");
  if (li) return { field: "linkedinUrl", error: li };
  const x = urlProblem(d.xUrl, X_HOSTS, "xHost");
  if (x) return { field: "xUrl", error: x };
  return null;
}
