import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Loader2, Mail, Smartphone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { adminErrorCode, adminSecurityMessage } from "@/lib/adminSecurityErrors";
import {
  confirmAdminEmailTwoFactor,
  confirmAdminTotpSetup,
  disableAdminTwoFactor,
  getAdminTwoFactorStatus,
  sendAdminTwoFactorEmailCode,
  startAdminTotpSetup,
  type AdminTotpSetup,
} from "@/services/graphql/admin-management/twoFactor";

type Method = "NONE" | "EMAIL" | "TOTP";
type Mode = "totp" | "email" | "disable" | null;

const normaliseMethod = (m: string | undefined | null): Method =>
  m === "EMAIL" || m === "TOTP" ? m : "NONE";

/** Only a PNG data URL may become an <img src>: the gateway renders it, but never trust a string into a URL. */
const isPngDataUrl = (s: string) => /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s);

interface CodeFieldProps {
  id: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}

function CodeField({ id, value, onChange, disabled }: CodeFieldProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("adminSecurity.codeLabel")}</Label>
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        placeholder="000000"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="text-center text-lg tracking-[0.4em]"
      />
    </div>
  );
}

/** Seconds-left counter that restarts whenever `start` is called. */
function useCountdown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const id = window.setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [left]);
  return { left, start: (s: number) => setLeft(Math.max(s, 1)) };
}

const cleanCode = (v: string) => v.replace(/\s/g, "");
const isCode = (v: string) => /^\d{6}$/.test(v);

interface Props {
  /** Method from the profile query, shown until the status query answers. */
  initialMethod?: string;
  /** Called after any change so the page can refresh its profile. */
  onChanged?: () => void;
}

/**
 * Two-factor management for the signed-in admin: authenticator app or email codes, switch from
 * email to the app, and turn off (current password + a code). Uses the admin operations only.
 */
export function AdminTwoFactorCard({ initialMethod, onChanged }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [method, setMethod] = useState<Method>(normaliseMethod(initialMethod));
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const status = await getAdminTwoFactorStatus();
      setMethod(normaliseMethod(status.method));
      setLoaded(true);
    } catch (err) {
      setLoadError(adminSecurityMessage(err));
      // Keep working from the profile's method when only the status read failed.
      setLoaded(initialMethod !== undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const done = (next: Method, title: string, body: string) => {
    setMethod(next);
    setLoaded(true);
    setMode(null);
    toast({ title, description: body });
    onChanged?.();
  };

  const methodLabel =
    method === "TOTP"
      ? t("adminSecurity.twoFactor.methodApp")
      : method === "EMAIL"
        ? t("adminSecurity.twoFactor.methodEmail")
        : t("adminSecurity.twoFactor.methodOff");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Smartphone aria-hidden="true" className="h-5 w-5" />
          {t("adminSecurity.twoFactor.title")}
        </CardTitle>
        <CardDescription>{t("adminSecurity.twoFactor.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4">
          <div className="space-y-1">
            <p className="font-medium">{t("adminSecurity.twoFactor.statusLabel")}</p>
            <Badge variant={method === "NONE" ? "secondary" : "default"} data-testid="two-factor-method">
              {loaded || method !== "NONE" ? methodLabel : t("adminSecurity.twoFactor.loading")}
            </Badge>
          </div>
          {method !== "NONE" && (
            <Button variant="outline" onClick={() => setMode("disable")}>
              {t("adminSecurity.twoFactor.turnOff")}
            </Button>
          )}
        </div>

        {loadError && (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
            <span>{loadError}</span>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              {t("adminSecurity.retry")}
            </Button>
          </div>
        )}

        {loaded && method !== "TOTP" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode("totp")}
              className="flex items-start gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-muted"
            >
              <Smartphone aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
              <span>
                <span className="block text-sm font-medium">
                  {method === "EMAIL"
                    ? t("adminSecurity.twoFactor.switchToApp")
                    : t("adminSecurity.twoFactor.useApp")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("adminSecurity.twoFactor.appExplain")}
                </span>
              </span>
            </button>
            {method === "NONE" && (
              <button
                type="button"
                onClick={() => setMode("email")}
                className="flex items-start gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-muted"
              >
                <Mail aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
                <span>
                  <span className="block text-sm font-medium">{t("adminSecurity.twoFactor.useEmail")}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t("adminSecurity.twoFactor.emailExplain")}
                  </span>
                </span>
              </button>
            )}
          </div>
        )}
      </CardContent>

      <TotpSetupDialog
        open={mode === "totp"}
        onClose={() => setMode(null)}
        onDone={() =>
          done("TOTP", t("adminSecurity.twoFactor.enabledTitle"), t("adminSecurity.twoFactor.enabledApp"))
        }
      />
      <EmailSetupDialog
        open={mode === "email"}
        onClose={() => setMode(null)}
        onDone={() =>
          done("EMAIL", t("adminSecurity.twoFactor.enabledTitle"), t("adminSecurity.twoFactor.enabledEmail"))
        }
      />
      <DisableDialog
        open={mode === "disable"}
        method={method}
        onClose={() => setMode(null)}
        onDone={() =>
          done("NONE", t("adminSecurity.twoFactor.disabledTitle"), t("adminSecurity.twoFactor.disabledBody"))
        }
      />
    </Card>
  );
}

// ── Authenticator app ────────────────────────────────────────────────────────

function TotpSetupDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [setup, setSetup] = useState<AdminTotpSetup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSetup(null);
    setCode("");
    setError(null);
    setCopied(false);
    setBusy(true);
    startAdminTotpSetup()
      .then((s) => !cancelled && setSetup(s))
      .catch((err) => !cancelled && setError(adminSecurityMessage(err)))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
  }, [open]);

  const copy = async () => {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      setCopied(true);
    } catch {
      setError(t("adminSecurity.twoFactor.copyFailed"));
    }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = cleanCode(code);
    if (!isCode(clean)) return setError(t("adminSecurity.errors.codeFormat"));
    setBusy(true);
    setError(null);
    try {
      const status = await confirmAdminTotpSetup(clean);
      if (status.method !== "TOTP") throw new Error("not enabled");
      setSetup(null);
      onDone();
    } catch (err) {
      setError(adminSecurityMessage(err));
      if (adminErrorCode(err) === "ADMIN_2FA_CODE_INVALID") setCode("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("adminSecurity.twoFactor.appTitle")}</DialogTitle>
          <DialogDescription>{t("adminSecurity.twoFactor.appSteps")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={confirm} className="space-y-4" noValidate>
          {busy && !setup && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              {t("adminSecurity.twoFactor.preparing")}
            </p>
          )}
          {setup && (
            <>
              <div className="flex justify-center">
                {isPngDataUrl(setup.qrCodeDataUrl) && (
                  <img
                    src={setup.qrCodeDataUrl}
                    alt={t("adminSecurity.twoFactor.qrAlt")}
                    className="h-48 w-48 rounded border bg-white p-1"
                  />
                )}
              </div>
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">{t("adminSecurity.twoFactor.secretHelp")}</p>
                <div className="flex items-center gap-2">
                  <code
                    className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 text-sm"
                    aria-label={t("adminSecurity.twoFactor.secretLabel")}
                  >
                    {setup.secret}
                  </code>
                  <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
                    {copied ? (
                      <Check aria-hidden="true" className="mr-1 h-4 w-4" />
                    ) : (
                      <Copy aria-hidden="true" className="mr-1 h-4 w-4" />
                    )}
                    {copied ? t("adminSecurity.twoFactor.copied") : t("adminSecurity.twoFactor.copy")}
                  </Button>
                </div>
              </div>
              <CodeField id="totp-setup-code" value={code} onChange={setCode} disabled={busy} />
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy || !setup}>
              {busy && setup ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" /> : null}
              {t("adminSecurity.twoFactor.confirmEnable")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Email codes ──────────────────────────────────────────────────────────────

function EmailSetupDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [masked, setMasked] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cooldown = useCountdown();

  const send = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await sendAdminTwoFactorEmailCode("ENABLE");
      setMasked(r.emailMasked ?? null);
      setSent(true);
      cooldown.start(r.retryAfterSeconds);
    } catch (err) {
      setError(adminSecurityMessage(err));
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    setMasked(null);
    setSent(false);
    setCode("");
    setError(null);
    void send();
  }, [open, send]);

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = cleanCode(code);
    if (!isCode(clean)) return setError(t("adminSecurity.errors.codeFormat"));
    setBusy(true);
    setError(null);
    try {
      const status = await confirmAdminEmailTwoFactor(clean);
      if (status.method !== "EMAIL") throw new Error("not enabled");
      onDone();
    } catch (err) {
      setError(adminSecurityMessage(err));
      if (adminErrorCode(err) === "ADMIN_2FA_CODE_INVALID") setCode("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("adminSecurity.twoFactor.emailTitle")}</DialogTitle>
          <DialogDescription>
            {sent
              ? t("adminSecurity.twoFactor.emailSent", { email: masked ?? "" })
              : t("adminSecurity.twoFactor.emailSending")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={confirm} className="space-y-4" noValidate>
          <CodeField id="email-setup-code" value={code} onChange={setCode} disabled={busy || !sent} />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy || cooldown.left > 0}
            className="text-sm text-primary hover:underline disabled:no-underline disabled:opacity-50"
          >
            {cooldown.left > 0
              ? t("adminSecurity.login.resendIn", { seconds: cooldown.left })
              : t("adminSecurity.login.resend")}
          </button>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy || !sent}>
              {t("adminSecurity.twoFactor.confirmEnable")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Turn off ─────────────────────────────────────────────────────────────────

function DisableDialog({
  open,
  method,
  onClose,
  onDone,
}: {
  open: boolean;
  method: Method;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [masked, setMasked] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cooldown = useCountdown();

  useEffect(() => {
    if (!open) return;
    setPassword("");
    setCode("");
    setMasked(null);
    setSent(false);
    setError(null);
  }, [open]);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await sendAdminTwoFactorEmailCode("DISABLE");
      setMasked(r.emailMasked ?? null);
      setSent(true);
      cooldown.start(r.retryAfterSeconds);
    } catch (err) {
      setError(adminSecurityMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = cleanCode(code);
    if (!password) return setError(t("adminSecurity.errors.passwordRequired"));
    if (!isCode(clean)) return setError(t("adminSecurity.errors.codeFormat"));
    setBusy(true);
    setError(null);
    try {
      const status = await disableAdminTwoFactor(password, clean);
      if (status.method !== "NONE") throw new Error("not disabled");
      setPassword("");
      onDone();
    } catch (err) {
      setError(adminSecurityMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("adminSecurity.twoFactor.disableTitle")}</DialogTitle>
          <DialogDescription>
            {method === "EMAIL"
              ? t("adminSecurity.twoFactor.disableEmailHelp")
              : t("adminSecurity.twoFactor.disableAppHelp")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="disable-2fa-password">{t("adminSecurity.currentPassword")}</Label>
            <Input
              id="disable-2fa-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
          </div>
          {method === "EMAIL" && (
            <div className="space-y-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void send()}
                disabled={busy || cooldown.left > 0}
              >
                {cooldown.left > 0
                  ? t("adminSecurity.login.resendIn", { seconds: cooldown.left })
                  : sent
                    ? t("adminSecurity.login.resend")
                    : t("adminSecurity.twoFactor.sendCode")}
              </Button>
              {sent && (
                <p role="status" className="text-xs text-muted-foreground">
                  {t("adminSecurity.twoFactor.emailSent", { email: masked ?? "" })}
                </p>
              )}
            </div>
          )}
          <CodeField id="disable-2fa-code" value={code} onChange={setCode} disabled={busy} />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={busy}>
              {busy ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" /> : null}
              {t("adminSecurity.twoFactor.turnOff")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
