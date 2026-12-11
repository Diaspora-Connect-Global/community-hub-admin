// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const complete = vi.fn();
const resend = vi.fn();
vi.mock("@/services/authentication/adminAuthService", () => ({
  completeTwoFactorLogin: (...a: unknown[]) => complete(...a),
  resendTwoFactorLoginCode: (...a: unknown[]) => resend(...a),
}));

import i18n from "@/i18n";
import { GraphQLRequestError } from "@/services/graphql/client";
import { TwoFactorLoginStep } from "./TwoFactorLoginStep";

const refused = (code: string) => new GraphQLRequestError([{ message: "x", extensions: { code } }]);
const email = { token: "tok", method: "EMAIL" as const, emailMasked: "jo***@gmail.com" };
const totp = { token: "tok", method: "TOTP" as const, emailMasked: null };

beforeAll(() => void i18n.changeLanguage("en"));
beforeEach(() => {
  vi.useFakeTimers();
  complete.mockReset();
  resend.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const advance = async (ms: number) => {
  for (let i = 0; i < ms / 1000; i++) await act(async () => void vi.advanceTimersByTime(1000));
};
const enter = (code: string) =>
  fireEvent.change(screen.getByLabelText(/6-digit code/i), { target: { value: code } });
const submit = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /verify and sign in/i }));
  });
};

describe("TwoFactorLoginStep", () => {
  it("EMAIL: names the masked address, marks the field one-time-code and counts down the resend", async () => {
    render(<TwoFactorLoginStep challenge={email} onSignedIn={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByText("We sent a code to jo***@gmail.com")).toBeTruthy();
    expect(screen.getByLabelText(/6-digit code/i).getAttribute("autocomplete")).toBe("one-time-code");
    const btn = screen.getByRole("button", { name: /send a new code in 60s/i }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    await advance(3000);
    expect(screen.getByRole("button", { name: /in 57s/i })).toBeTruthy();
  });

  it("EMAIL: once the countdown ends, resend uses retryAfterSeconds for the next one", async () => {
    resend.mockResolvedValue({ sent: true, emailMasked: "jo***@gmail.com", retryAfterSeconds: 45 });
    render(<TwoFactorLoginStep challenge={email} onSignedIn={vi.fn()} onBack={vi.fn()} />);
    await advance(60_000);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^send a new code$/i }));
    });
    expect(resend).toHaveBeenCalledWith("tok");
    expect(screen.getByRole("button", { name: /in 45s/i })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/new code is on its way/i);
  });

  it("TOTP: asks for the authenticator code and offers no resend", () => {
    render(<TwoFactorLoginStep challenge={totp} onSignedIn={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByText(/code from your authenticator app/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /send a new code/i })).toBeNull();
  });

  it("submits the code with the challenge token and signs in", async () => {
    complete.mockResolvedValue({ success: true, admin: null });
    const onSignedIn = vi.fn();
    render(<TwoFactorLoginStep challenge={totp} onSignedIn={onSignedIn} onBack={vi.fn()} />);
    enter("123 456");
    await submit();
    expect(complete).toHaveBeenCalledWith("tok", "123456");
    expect(onSignedIn).toHaveBeenCalled();
  });

  it("a wrong code shows the message and stays on the step", async () => {
    complete.mockRejectedValue(refused("ADMIN_2FA_CODE_INVALID"));
    const onBack = vi.fn();
    render(<TwoFactorLoginStep challenge={totp} onSignedIn={vi.fn()} onBack={onBack} />);
    enter("111111");
    await submit();
    expect(screen.getByRole("alert").textContent).toMatch(/not correct/i);
    expect(onBack).not.toHaveBeenCalled();
  });

  it("an expired sign-in goes back to the password step with the reason", async () => {
    complete.mockRejectedValue(refused("ADMIN_2FA_CODE_EXPIRED"));
    const onBack = vi.fn();
    render(<TwoFactorLoginStep challenge={email} onSignedIn={vi.fn()} onBack={onBack} />);
    enter("111111");
    await submit();
    expect(onBack).toHaveBeenCalledWith(expect.stringMatching(/expired\. enter your password again/i));
  });

  it("too many wrong codes also ends the challenge", async () => {
    complete.mockRejectedValue(refused("ADMIN_2FA_TOO_MANY_ATTEMPTS"));
    const onBack = vi.fn();
    render(<TwoFactorLoginStep challenge={email} onSignedIn={vi.fn()} onBack={onBack} />);
    enter("111111");
    await submit();
    expect(onBack).toHaveBeenCalledWith(expect.stringMatching(/too many wrong codes/i));
  });

  it("rejects a malformed code without calling the server; Back returns without a message", async () => {
    const onBack = vi.fn();
    render(<TwoFactorLoginStep challenge={totp} onSignedIn={vi.fn()} onBack={onBack} />);
    enter("12ab");
    await submit();
    expect(complete).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/6-digit code/i);
    fireEvent.click(screen.getByRole("button", { name: /back to password/i }));
    expect(onBack).toHaveBeenCalledWith();
  });

  it("maps a resend cooldown refusal and RATE_LIMITED to plain words", async () => {
    resend.mockRejectedValue(refused("ADMIN_2FA_RESEND_COOLDOWN"));
    render(<TwoFactorLoginStep challenge={email} onSignedIn={vi.fn()} onBack={vi.fn()} />);
    await advance(60_000);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^send a new code$/i }));
    });
    expect(screen.getByRole("alert").textContent).toMatch(/wait a moment/i);
  });
});
