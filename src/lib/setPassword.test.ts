import { describe, it, expect, vi } from "vitest";
import { GraphQLRequestError } from "@/services/graphql/client";
import {
  passwordIssue,
  readSetPasswordParams,
  requestCode,
  submitNewPassword,
  type SetPasswordApi,
} from "./setPassword";

const GOOD = "Correct-Horse-9-Battery";
const api = (over: Partial<SetPasswordApi> = {}): SetPasswordApi => ({
  requestReset: vi.fn().mockResolvedValue(true),
  resetPassword: vi.fn().mockResolvedValue(true),
  ...over,
});
/** A refusal as the client throws it: a GraphQL error carrying extensions.code. */
const refused = (code: string) => new GraphQLRequestError([{ message: "x", extensions: { code } }]);
const input = { email: "a@b.co", code: "123456", password: GOOD, confirm: GOOD };

describe("passwordIssue", () => {
  it("applies the backend strength rule", () => {
    expect(passwordIssue("Short1!")).toBe("errTooShort");
    expect(passwordIssue("a".repeat(129))).toBe("errTooLong");
    expect(passwordIssue("lowercase-only-123")).toBe("errUpper");
    expect(passwordIssue("UPPERCASE-ONLY-123")).toBe("errLower");
    expect(passwordIssue("No-Digits-Here-Ok")).toBe("errNumber");
    expect(passwordIssue("NoSymbolsHere123")).toBe("errSpecial");
    expect(passwordIssue(GOOD)).toBeNull();
  });
});

describe("readSetPasswordParams", () => {
  it("reads and bounds email and code, tolerating absence", () => {
    expect(readSetPasswordParams("")).toEqual({ email: "", code: "" });
    expect(readSetPasswordParams("?email=a%40b.co&code=%20123456")).toEqual({ email: "a@b.co", code: "123456" });
    expect(readSetPasswordParams(`?code=${"9".repeat(100)}`).code).toHaveLength(32);
  });
});

describe("requestCode", () => {
  it("rejects a bad email without calling the API", async () => {
    const a = api();
    expect(await requestCode("nope", a)).toEqual({ ok: false, error: "errEmail" });
    expect(a.requestReset).not.toHaveBeenCalled();
  });
  it("asks the admin-only reset and reports a thrown error as errSend (RATE_LIMITED as its own message)", async () => {
    const a = api();
    expect(await requestCode(" a@b.co ", a)).toEqual({ ok: true });
    expect(a.requestReset).toHaveBeenCalledWith("a@b.co");
    const thrown = api({ requestReset: vi.fn().mockRejectedValue(new Error("net")) });
    expect(await requestCode("a@b.co", thrown)).toEqual({ ok: false, error: "errSend" });
    const limited = api({ requestReset: vi.fn().mockRejectedValue(refused("RATE_LIMITED")) });
    expect(await requestCode("a@b.co", limited)).toEqual({ ok: false, error: "errRateLimited" });
  });
});

describe("submitNewPassword", () => {
  it("validates before calling the API: missing code, weak password, mismatch", async () => {
    const a = api();
    expect(await submitNewPassword({ ...input, code: " " }, a)).toEqual({ ok: false, error: "errCode" });
    expect(await submitNewPassword({ ...input, password: "short", confirm: "short" }, a)).toEqual({
      ok: false,
      error: "errTooShort",
    });
    expect(await submitNewPassword({ ...input, confirm: GOOD + "x" }, a)).toEqual({ ok: false, error: "errMismatch" });
    expect(a.resetPassword).not.toHaveBeenCalled();
  });
  it("sends the trimmed code and the password to resetAdminPassword on success", async () => {
    const a = api();
    expect(await submitNewPassword({ ...input, code: " 123456 " }, a)).toEqual({ ok: true });
    expect(a.resetPassword).toHaveBeenCalledWith({ email: "a@b.co", code: "123456", newPassword: GOOD });
  });
  it("maps the refusal codes, and anything else, to a message", async () => {
    const fail = (code: string) => api({ resetPassword: vi.fn().mockRejectedValue(refused(code)) });
    expect(await submitNewPassword(input, fail("ADMIN_RESET_CODE_INVALID"))).toEqual({ ok: false, error: "errInvalidCode" });
    expect(await submitNewPassword(input, fail("ADMIN_PASSWORD_WEAK"))).toEqual({ ok: false, error: "errWeak" });
    expect(await submitNewPassword(input, fail("RATE_LIMITED"))).toEqual({ ok: false, error: "errRateLimited" });
    expect(await submitNewPassword(input, fail("SOMETHING_ELSE"))).toEqual({ ok: false, error: "errGeneric" });
    const thrown = api({ resetPassword: vi.fn().mockRejectedValue(new Error("net")) });
    expect(await submitNewPassword(input, thrown)).toEqual({ ok: false, error: "errGeneric" });
    const falsy = api({ resetPassword: vi.fn().mockResolvedValue(false) });
    expect(await submitNewPassword(input, falsy)).toEqual({ ok: false, error: "errGeneric" });
  });
});
