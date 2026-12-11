import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuthStore } from "@/stores/authStore";
import { getAdminTwoFactorStatus } from "@/services/graphql/admin-management/twoFactor";
import { dismissTwoFactorReminder, isTwoFactorReminderDismissed } from "@/lib/twoFactorReminder";

/** Where "Turn on two-step verification" goes: Profile, Security tab, two-factor card in view. */
export const TWO_FACTOR_SETTINGS_PATH = "/profile?tab=security&section=two-factor";

/**
 * Once per sign-in session, recommends two-step verification to an admin who has none.
 * Mount it only inside the signed-in area: it never shows on /login or /set-password,
 * never during the sign-in code step (no session exists yet), and not when the status
 * cannot be read. Not shown on Profile itself (the admin is already where it points);
 * it is not marked as seen there, so it shows on the next page.
 */
export function TwoFactorRecommendationModal() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const onProfile = useLocation().pathname === "/profile";
  const signedIn = useAuthStore((s) => !!s.accessToken);
  const subject = useAuthStore((s) => s.claims?.sub ?? s.claims?.userId ?? "");
  const [dismissed, setDismissed] = useState(isTwoFactorReminderDismissed);

  const { data } = useQuery({
    queryKey: ["admin-two-factor-status", subject],
    queryFn: getAdminTwoFactorStatus,
    enabled: signedIn && !dismissed,
    retry: false,
    staleTime: 5 * 60_000,
  });

  const open = signedIn && !dismissed && !onProfile && data?.method === "NONE";

  const remindLater = () => {
    dismissTwoFactorReminder();
    setDismissed(true);
  };

  const turnOn = () => {
    remindLater();
    navigate(TWO_FACTOR_SETTINGS_PATH);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && remindLater()}>
      <DialogContent>
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full surface-brand">
            <ShieldCheck className="h-5 w-5 text-text-white" aria-hidden="true" />
          </div>
          <DialogTitle>{t("adminSecurity.recommend.title")}</DialogTitle>
          <DialogDescription>{t("adminSecurity.recommend.body")}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={remindLater}>
            {t("adminSecurity.recommend.later")}
          </Button>
          <Button onClick={turnOn}>{t("adminSecurity.recommend.turnOn")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
