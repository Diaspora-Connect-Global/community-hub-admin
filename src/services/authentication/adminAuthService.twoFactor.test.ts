import { beforeEach, describe, expect, it, vi } from "vitest";

const adminLoginMutation = vi.fn();
const complete = vi.fn();
vi.mock("@/services/graphql/authentication/adminLogin", async (orig) => ({
  ...(await orig<object>()),
  adminLoginMutation: (...a: unknown[]) => adminLoginMutation(...a),
}));
vi.mock("@/services/graphql/authentication/adminTwoFactorLogin", () => ({
  completeAdminTwoFactorLoginMutation: (...a: unknown[]) => complete(...a),
  resendAdminTwoFactorLoginCodeMutation: vi.fn(),
}));

import { useAuthStore } from "@/stores/authStore";
import { adminLogin, completeTwoFactorLogin } from "./adminAuthService";

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const token = `h.${b64({ role: "COMMUNITY_ADMIN", scopeType: "COMMUNITY", scopeId: "c1", exp: 4102444800 })}.s`;
const admin = { id: "x", userId: "y", scopeType: "COMMUNITY", scopeId: "c1", isActive: true, role: null };

beforeEach(() => {
  adminLoginMutation.mockReset();
  complete.mockReset();
  useAuthStore.getState().logout();
});

describe("community sign-in with two-step verification", () => {
  it("stores no session after the password step and hands back the challenge", async () => {
    adminLoginMutation.mockResolvedValue({
      success: true, requiresTwoFactor: true, twoFactorMethod: "TOTP", twoFactorToken: "chal",
    });
    const result = await adminLogin({ email: "a@b.co", password: "pw" });
    expect(result.twoFactor).toEqual({ token: "chal", method: "TOTP", emailMasked: null });
    expect(result.success).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it("the second step signs in exactly as a password-only sign-in does", async () => {
    complete.mockResolvedValue({ success: true, accessToken: token, refreshToken: "r", admin });
    const result = await completeTwoFactorLogin("chal", "123456");
    expect(complete).toHaveBeenCalledWith("chal", "123456");
    expect(result.success).toBe(true);
    const s = useAuthStore.getState();
    expect(s.accessToken).toBe(token);
    expect(s.refreshToken).toBe("r");
    expect(s.selectedCommunityId).toBe("c1");
  });

  it("a refused code rejects and signs nobody in", async () => {
    complete.mockRejectedValue(new Error("refused"));
    await expect(completeTwoFactorLogin("chal", "000000")).rejects.toThrow();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });
});
