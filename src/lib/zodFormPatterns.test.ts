import { describe, expect, it } from "vitest";
import { z } from "zod";

// Guards the zod 3 -> 4 upgrade: the optional-field patterns the forms rely on
// ("" allowed, custom message surfaced as issue.message).
describe("zod form patterns used by the forms", () => {
  const email = z.string().email("Invalid email").optional().or(z.literal(""));
  const url = z.string().url("Invalid URL").optional().or(z.literal(""));

  it("accepts empty and valid values", () => {
    expect(email.safeParse("").success).toBe(true);
    expect(email.safeParse(undefined).success).toBe(true);
    expect(email.safeParse("a@b.co").success).toBe(true);
    expect(url.safeParse("").success).toBe(true);
    expect(url.safeParse("https://example.com").success).toBe(true);
  });

  it("rejects invalid values with the form's message", () => {
    const e = email.safeParse("nope");
    const u = url.safeParse("not a url");
    expect(e.success).toBe(false);
    expect(u.success).toBe(false);
    expect(JSON.stringify(e.error?.issues)).toContain("Invalid email");
    expect(JSON.stringify(u.error?.issues)).toContain("Invalid URL");
  });

  it("keeps string min/max messages", () => {
    const r = z.string().min(1, "Required").max(3).safeParse("");
    expect(r.success ? "" : r.error.issues[0].message).toBe("Required");
  });
});
