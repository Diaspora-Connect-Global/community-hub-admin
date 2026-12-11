// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const sent: { query: string; variables?: Record<string, unknown> }[] = [];
let status = { method: "NONE", totpSetupPending: false };
const PNG = "data:image/png;base64,iVBORw0KGgo=";

vi.mock("@/services/authentication/adminAuthService", () => ({
  graphqlRequestWithAuth: vi.fn(async (query: string, variables?: Record<string, unknown>) => {
    sent.push({ query, variables });
    if (query.includes("adminTwoFactorStatus")) return { adminTwoFactorStatus: status };
    if (query.includes("startAdminTotpSetup"))
      return { startAdminTotpSetup: { secret: "JBSWY3DPEHPK3PXP", otpauthUrl: "otpauth://x", qrCodeDataUrl: PNG } };
    if (query.includes("confirmAdminTotpSetup"))
      return { confirmAdminTotpSetup: { method: "TOTP", totpSetupPending: false } };
    if (query.includes("sendAdminTwoFactorEmailCode"))
      return { sendAdminTwoFactorEmailCode: { sent: true, emailMasked: "jo***@gmail.com", retryAfterSeconds: 60 } };
    if (query.includes("confirmAdminEmailTwoFactor"))
      return { confirmAdminEmailTwoFactor: { method: "EMAIL", totpSetupPending: false } };
    if (query.includes("disableAdminTwoFactor"))
      return { disableAdminTwoFactor: { method: "NONE", totpSetupPending: false } };
    throw new Error("unexpected operation");
  }),
}));
const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: (...a: unknown[]) => toast(...a) }),
  toast: (...a: unknown[]) => toast(...a),
}));

import i18n from "@/i18n";
import { AdminTwoFactorCard } from "./AdminTwoFactorCard";

beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
  void i18n.changeLanguage("en");
});
beforeEach(() => {
  sent.length = 0;
  toast.mockReset();
  status = { method: "NONE", totpSetupPending: false };
});
afterEach(cleanup);

const ops = () => sent.map((s) => s.query);
const enter = (label: RegExp | string, v: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value: v } });

describe("AdminTwoFactorCard", () => {
  it("never uses the USER two-factor operations", async () => {
    render(<AdminTwoFactorCard initialMethod="NONE" />);
    await screen.findByRole("button", { name: /use an authenticator app/i });
    fireEvent.click(screen.getByRole("button", { name: /use an authenticator app/i }));
    await screen.findByAltText(/qr code/i);
    for (const q of ops()) expect(q).not.toMatch(/\b(enable|verify|disable)TwoFactor\b/);
  });

  it("enables the authenticator app: QR from the gateway, secret + copy, then confirm with the code", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const onChanged = vi.fn();
    render(<AdminTwoFactorCard initialMethod="NONE" onChanged={onChanged} />);
    fireEvent.click(await screen.findByRole("button", { name: /use an authenticator app/i }));
    const img = (await screen.findByAltText(/qr code/i)) as HTMLImageElement;
    expect(img.src).toBe(PNG);
    expect(screen.getByText("JBSWY3DPEHPK3PXP")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^copy$/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("JBSWY3DPEHPK3PXP"));
    expect(screen.getByLabelText(/6-digit code/i).getAttribute("autocomplete")).toBe("one-time-code");
    enter(/6-digit code/i, "654321");
    fireEvent.click(screen.getByRole("button", { name: /confirm and turn on/i }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(sent.find((s) => s.query.includes("confirmAdminTotpSetup"))?.variables).toEqual({ code: "654321" });
    expect(screen.getByTestId("two-factor-method").textContent).toBe("Authenticator app");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Two-factor sign-in is on" }));
  });

  it("enables email codes: sends an ENABLE code, then confirms it", async () => {
    render(<AdminTwoFactorCard initialMethod="NONE" />);
    fireEvent.click(await screen.findByRole("button", { name: /use email codes/i }));
    await screen.findByText(/we sent a code to jo\*\*\*@gmail\.com/i);
    expect(sent.find((s) => s.query.includes("sendAdminTwoFactorEmailCode"))?.variables).toEqual({ purpose: "ENABLE" });
    enter(/6-digit code/i, "111222");
    fireEvent.click(screen.getByRole("button", { name: /confirm and turn on/i }));
    await waitFor(() => expect(screen.getByTestId("two-factor-method").textContent).toBe("Email codes"));
    expect(sent.find((s) => s.query.includes("confirmAdminEmailTwoFactor"))?.variables).toEqual({ code: "111222" });
  });

  it("a wrong code never toasts success", async () => {
    const { graphqlRequestWithAuth } = await import("@/services/authentication/adminAuthService");
    const { GraphQLRequestError } = await import("@/services/graphql/client");
    render(<AdminTwoFactorCard initialMethod="NONE" />);
    fireEvent.click(await screen.findByRole("button", { name: /use an authenticator app/i }));
    await screen.findByAltText(/qr code/i);
    vi.mocked(graphqlRequestWithAuth).mockRejectedValueOnce(
      new GraphQLRequestError([{ message: "x", extensions: { code: "ADMIN_2FA_CODE_INVALID" } }]),
    );
    enter(/6-digit code/i, "000000");
    fireEvent.click(screen.getByRole("button", { name: /confirm and turn on/i }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/not correct/i);
    expect(toast).not.toHaveBeenCalled();
  });

  it("email -> app switch is offered and uses the app setup", async () => {
    status = { method: "EMAIL", totpSetupPending: false };
    render(<AdminTwoFactorCard initialMethod="EMAIL" />);
    fireEvent.click(await screen.findByRole("button", { name: /switch to an authenticator app/i }));
    await screen.findByAltText(/qr code/i);
    expect(ops().some((q) => q.includes("startAdminTotpSetup"))).toBe(true);
  });

  it("turns off EMAIL codes: password + a DISABLE code", async () => {
    status = { method: "EMAIL", totpSetupPending: false };
    render(<AdminTwoFactorCard initialMethod="EMAIL" />);
    fireEvent.click(await screen.findByRole("button", { name: /^turn off$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^send code$/i }));
    await screen.findByText(/we sent a code to jo\*\*\*@gmail\.com/i);
    expect(sent.find((s) => s.query.includes("sendAdminTwoFactorEmailCode"))?.variables).toEqual({ purpose: "DISABLE" });
    enter(/current password/i, "Correct-Horse-9-Battery");
    enter(/6-digit code/i, "222333");
    const turnOff = screen.getAllByRole("button", { name: /^turn off$/i }).pop()!;
    fireEvent.click(turnOff);
    await waitFor(() => expect(screen.getByTestId("two-factor-method").textContent).toBe("Off"));
    expect(sent.find((s) => s.query.includes("disableAdminTwoFactor"))?.variables).toEqual({
      currentPassword: "Correct-Horse-9-Battery",
      code: "222333",
    });
  });

  it("turns off the authenticator app without any email step", async () => {
    status = { method: "TOTP", totpSetupPending: false };
    render(<AdminTwoFactorCard initialMethod="TOTP" />);
    fireEvent.click(await screen.findByRole("button", { name: /^turn off$/i }));
    await screen.findByLabelText(/current password/i);
    expect(screen.queryByRole("button", { name: /^send code$/i })).toBeNull();
    enter(/current password/i, "Correct-Horse-9-Battery");
    enter(/6-digit code/i, "444555");
    fireEvent.click(screen.getAllByRole("button", { name: /^turn off$/i }).pop()!);
    await waitFor(() => expect(screen.getByTestId("two-factor-method").textContent).toBe("Off"));
    expect(ops().some((q) => q.includes("sendAdminTwoFactorEmailCode"))).toBe(false);
  });
});
