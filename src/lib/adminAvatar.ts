export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Checked before anything is requested from the server. */
export function avatarFileProblem(file: { type: string; size: number }): "badType" | "tooBig" | null {
  if (!(AVATAR_TYPES as readonly string[]).includes(file.type)) return "badType";
  if (file.size > AVATAR_MAX_BYTES) return "tooBig";
  return null;
}
