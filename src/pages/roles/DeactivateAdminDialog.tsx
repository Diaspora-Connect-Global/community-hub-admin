import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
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
import { updateAdminStatus } from "@/services/graphql/admin-management";
import { graphqlErrorMessage, safeServerMessage } from "@/lib/graphqlErrors";

const REASON_MAX = 500;

interface DeactivateAdminDialogProps {
  /** The admin to deactivate; its email is shown, its id never. */
  target: { id: string; email: string } | null;
  onOpenChange: (open: boolean) => void;
  onDeactivated: (adminId: string) => void;
}

/** Suspends an admin account. The server refuses a suspension without a reason. */
export function DeactivateAdminDialog({ target, onOpenChange, onDeactivated }: DeactivateAdminDialogProps) {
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
    const fallback = t("rolesAdmins.errors.status");
    setBusy(true);
    setError(null);
    try {
      const res = await updateAdminStatus({ adminId: target.id, status: "SUSPENDED", reason: reason.trim() });
      if (!res.success) {
        setError(safeServerMessage(res.message, fallback));
        return;
      }
      toast.success(t("rolesAdmins.admins.statusUpdated"));
      onDeactivated(target.id);
      setReason("");
      onOpenChange(false);
    } catch (err) {
      setError(graphqlErrorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("rolesAdmins.admins.deactivateForm.title")}</DialogTitle>
          <DialogDescription>
            {t("rolesAdmins.admins.deactivateForm.body", { email: target?.email ?? "" })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="deactivate-reason">{t("rolesAdmins.admins.deactivateForm.reason")}</Label>
          <Textarea
            id="deactivate-reason"
            rows={3}
            required
            maxLength={REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={busy}
          />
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
          <Button variant="destructive" onClick={() => void submit()} disabled={busy || !reason.trim()}>
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t("rolesAdmins.admins.deactivate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
