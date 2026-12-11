// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const adminLogin = vi.fn();
const completeTwoFactorLogin = vi.fn();
vi.mock("@/services/authentication/adminAuthService", () => ({
  adminLogin: (...a: unknown[]) => adminLogin(...a),
  completeTwoFactorLogin: (...a: unknown[]) => completeTwoFactorLogin(...a),
  resendTwoFactorLoginCode: vi.fn(),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }));
vi.mock("@/components/ResetPasswordDialog", () => ({ ResetPasswordDialog: () => null }));

import i18n from "@/i18n";
import { GraphQLRequestError } from "@/services/graphql/client";
import Login from "./Login";

beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
  void i18n.changeLanguage("en");
});
beforeEach(() => {
  adminLogin.mockReset();
  completeTwoFactorLogin.mockReset();
  sessionStorage.clear();
});
afterEach(cleanup);

const passwordStep = async () => {
  render(<MemoryRouter><Login /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText("Admin Email"), { target: { value: "ada@example.org" } });
  fireEvent.change(screen.getByLabelText("Admin Password"), { target: { value: "Correct-Horse-9-Battery" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /login to admin dashboard/i }));
  });
};

describe("Login second step", () => {
  it("shows the email code step when adminLogin asks for two-factor, and Back returns to the password", async () => {
    adminLogin.mockResolvedValue({
      success: false, admin: null,
      twoFactor: { token: "t", method: "EMAIL", emailMasked: "ad***@example.org" },
    });
    await passwordStep();
    expect(await screen.findByText("We sent a code to ad***@example.org")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /back to password/i }));
    expect(await screen.findByLabelText("Admin Password")).toBeTruthy();
  });

  it("an expired sign-in lands back on the password step with the reason", async () => {
    adminLogin.mockResolvedValue({
      success: false, admin: null, twoFactor: { token: "t", method: "TOTP", emailMasked: null },
    });
    completeTwoFactorLogin.mockRejectedValue(
      new GraphQLRequestError([{ message: "x", extensions: { code: "ADMIN_2FA_CODE_EXPIRED" } }]),
    );
    await passwordStep();
    fireEvent.change(await screen.findByLabelText(/6-digit code/i), { target: { value: "123456" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /verify and sign in/i }));
    });
    await waitFor(() => expect(screen.getByLabelText("Admin Password")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toMatch(/expired/i);
  });
});
