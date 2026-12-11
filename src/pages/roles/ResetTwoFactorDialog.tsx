import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { adminSecurityMessage } from "@/lib/adminSecurityErrors";
import { resetAdminTwoFactor } from "@/services/graphql/admin-management/twoFactor";

export const RESET_REASON_MAX = 500;

interface ResetTwoFactorDialogProps {
  /** The admin whose two-step verification is cleared; its email is shown, its id never. */
  target: { id: string; email: string } | null;
  onOpenChange: (open: boolean) => void;
  /** Called with the new method ("NONE") once the server has cleared it. */
  onReset: (adminId: string, method: string) => void;
}

export function ResetTwoFactorDialog({ target, onOpenChange, onReset }: ResetTwoFactorDialogProps) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = (open: boolean) => {
    if (busy) return;
    if (!open) {
      setReason("");
      setError(null);
    }
    onOpenChange(open);
  };

  const submit = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const status = await resetAdminTwoFactor(target.id, reason.trim() || undefined);
      onReset(target.id, status.method);
      setReason("");
      onOpenChange(false);
    } catch (err) {
      setError(adminSecurityMessage(err, "adminSecurity.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("adminSecurity.reset.title")}</DialogTitle>
          <DialogDescription>
            {t("adminSecurity.reset.body", { email: target?.email ?? "" })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="reset-2fa-reason">{t("adminSecurity.reset.reasonLabel")}</Label>
          <Textarea
            id="reset-2fa-reason"
            rows={3}
            maxLength={RESET_REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={busy}
          />
          <p className="text-xs text-muted-foreground">
            {reason.length}/{RESET_REASON_MAX}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t("adminSecurity.reset.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
