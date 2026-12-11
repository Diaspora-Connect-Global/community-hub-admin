import { useEffect, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  completeTwoFactorLogin,
  resendTwoFactorLoginCode,
  type TwoFactorChallenge,
} from "@/services/authentication/adminAuthService";
import { adminErrorCode, adminSecurityMessage } from "@/lib/adminSecurityErrors";

/** The server's own resend gap (contract: 60 s) until a resend answer says otherwise. */
const INITIAL_RESEND_SECONDS = 60;

interface Props {
  challenge: TwoFactorChallenge;
  /** Called once the code was accepted and the session is stored. */
  onSignedIn: () => void;
  /** Back to the password step; `message` explains why when the challenge is gone. */
  onBack: (message?: string) => void;
}

/** Sign-in step two: a 6-digit code from email or an authenticator app. */
export function TwoFactorLoginStep({ challenge, onSignedIn, onBack }: Props) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailMasked, setEmailMasked] = useState(challenge.emailMasked);
  const [secondsLeft, setSecondsLeft] = useState(
    challenge.method === "EMAIL" ? INITIAL_RESEND_SECONDS : 0,
  );

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = window.setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [secondsLeft]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(trimmed)) {
      setError(t("adminSecurity.errors.codeFormat"));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await completeTwoFactorLogin(challenge.token, trimmed);
      if (result.success) {
        onSignedIn();
        return;
      }
      setError(result.error ?? t("adminSecurity.errors.generic"));
    } catch (err) {
      const errCode = adminErrorCode(err);
      const message = adminSecurityMessage(err);
      if (errCode === "ADMIN_2FA_CODE_EXPIRED" || errCode === "ADMIN_2FA_TOO_MANY_ATTEMPTS") {
        // The challenge is gone: only the password step can start a new one.
        onBack(message);
        return;
      }
      setError(message);
      if (errCode === "ADMIN_2FA_CODE_INVALID") setCode("");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (busy || secondsLeft > 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await resendTwoFactorLoginCode(challenge.token);
      if (result.emailMasked) setEmailMasked(result.emailMasked);
      setSecondsLeft(Math.max(result.retryAfterSeconds, 1));
      setNotice(t("adminSecurity.login.resent"));
    } catch (err) {
      const errCode = adminErrorCode(err);
      const message = adminSecurityMessage(err);
      if (errCode === "ADMIN_2FA_CODE_EXPIRED" || errCode === "ADMIN_2FA_TOO_MANY_ATTEMPTS") {
        onBack(message);
        return;
      }
      if (errCode === "ADMIN_2FA_RESEND_COOLDOWN") setSecondsLeft(INITIAL_RESEND_SECONDS);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const isEmail = challenge.method === "EMAIL";

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="flex items-start gap-3">
        <ShieldCheck aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <p className="text-sm text-muted-foreground">
          {isEmail
            ? t("adminSecurity.login.emailPrompt", { email: emailMasked ?? "" })
            : t("adminSecurity.login.totpPrompt")}
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="admin-2fa-code">{t("adminSecurity.codeLabel")}</Label>
        <Input
          id="admin-2fa-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={busy}
          autoFocus
          aria-invalid={!!error}
          aria-describedby={error ? "admin-2fa-error" : undefined}
          className="text-center text-lg tracking-[0.4em]"
        />
      </div>

      {error && (
        <p id="admin-2fa-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}

      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? (
          <>
            <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />
            {t("adminSecurity.login.verifying")}
          </>
        ) : (
          t("adminSecurity.login.verify")
        )}
      </Button>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onBack()}
          disabled={busy}
          className="text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          {t("adminSecurity.login.back")}
        </button>
        {isEmail && (
          <button
            type="button"
            onClick={() => void resend()}
            disabled={busy || secondsLeft > 0}
            className="text-sm text-primary hover:underline disabled:no-underline disabled:opacity-50"
          >
            {secondsLeft > 0
              ? t("adminSecurity.login.resendIn", { seconds: secondsLeft })
              : t("adminSecurity.login.resend")}
          </button>
        )}
      </div>
    </form>
  );
}
