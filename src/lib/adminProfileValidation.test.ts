import { describe, expect, it } from "vitest";
import { validateWorkDetails, type WorkDetails } from "./adminProfileValidation";
import { avatarFileProblem } from "./adminAvatar";

const ok: WorkDetails = { bio: "", location: "", websiteUrl: "", linkedinUrl: "", xUrl: "" };
const check = (patch: Partial<WorkDetails>) => validateWorkDetails({ ...ok, ...patch });

describe("work details validation (mirrors the server)", () => {
  it("accepts empty values (they clear) and good links", () => {
    expect(check({})).toBeNull();
    expect(
      check({
        bio: "x".repeat(500),
        location: "Accra, Ghana",
        websiteUrl: "https://example.org/about",
        linkedinUrl: "https://www.linkedin.com/in/ada",
        xUrl: "https://twitter.com/ada",
      }),
    ).toBeNull();
    expect(check({ linkedinUrl: "https://linkedin.com/in/ada", xUrl: "https://www.x.com/ada" })).toBeNull();
  });

  it("limits bio, location and link lengths", () => {
    expect(check({ bio: "x".repeat(501) })?.error).toBe("bioTooLong");
    expect(check({ location: "x".repeat(101) })?.error).toBe("locationTooLong");
    expect(check({ websiteUrl: "https://example.org/" + "a".repeat(250) })?.error).toBe("urlTooLong");
  });

  it("allows https links only", () => {
    for (const bad of ["http://example.org", "example.org", "javascript:alert(1)", "https://u:p@example.org"]) {
      expect(check({ websiteUrl: bad })?.error).toBe("urlHttps");
    }
  });

  it("checks the LinkedIn and X hosts", () => {
    expect(check({ linkedinUrl: "https://example.org/in/ada" })?.error).toBe("linkedinHost");
    expect(check({ linkedinUrl: "https://evil-linkedin.com/in/ada" })?.error).toBe("linkedinHost");
    expect(check({ xUrl: "https://example.org/ada" })?.error).toBe("xHost");
    expect(check({ xUrl: "https://notx.com/ada" })?.error).toBe("xHost");
  });
});

describe("avatar file check", () => {
  it("allows jpeg, png and webp up to 5 MB", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      expect(avatarFileProblem({ type, size: 5 * 1024 * 1024 })).toBeNull();
    }
  });
  it("refuses other types and bigger files", () => {
    expect(avatarFileProblem({ type: "image/gif", size: 10 })).toBe("badType");
    expect(avatarFileProblem({ type: "application/pdf", size: 10 })).toBe("badType");
    expect(avatarFileProblem({ type: "image/png", size: 5 * 1024 * 1024 + 1 })).toBe("tooBig");
  });
});
