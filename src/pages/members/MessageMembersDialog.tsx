import { useCallback, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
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
import { toast } from "@/hooks/use-toast";
import {
  getMemberAnnouncementQuota,
  getMemberAnnouncementRecipientCount,
  sendMemberAnnouncement,
  type MemberAnnouncement,
  type MemberAnnouncementOwnerType,
  type MemberAnnouncementQuota,
} from "@/services/graphql/memberAnnouncements";
import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  announcementErrorCode,
  announcementErrorKey,
  parseIso,
  sendsLeft,
} from "@/lib/memberAnnouncements";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ownerType: MemberAnnouncementOwnerType;
  ownerId: string;
  onSent: (announcement: MemberAnnouncement) => void;
}

export function MessageMembersDialog({ open, onOpenChange, ownerType, ownerId, onSent }: Props) {
  const { t, i18n } = useTranslation();
  const uid = useId();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sendEmail, setSendEmail] = useState(false);
  const [quota, setQuota] = useState<MemberAnnouncementQuota | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [infoFailed, setInfoFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  // Quota and the audience size are read once per opening, never per keystroke.
  const loadInfo = useCallback(async () => {
    setInfoLoading(true);
    setInfoFailed(false);
    const [q, c] = await Promise.allSettled([
      getMemberAnnouncementQuota(ownerType, ownerId),
      getMemberAnnouncementRecipientCount(ownerType, ownerId),
    ]);
    setQuota(q.status === "fulfilled" ? q.value : null);
    setCount(c.status === "fulfilled" ? c.value : null);
    setInfoFailed(q.status === "rejected" || c.status === "rejected");
    setInfoLoading(false);
  }, [ownerType, ownerId]);

  useEffect(() => {
    if (!open) return;
    setErrorKey(null);
    void loadInfo();
  }, [open, loadInfo]);

  const left = quota ? sendsLeft(quota) : null;
  const exhausted = left === 0;
  const nextAt = parseIso(quota?.nextAvailableAt);
  const trimmedTitle = title.trim();
  const trimmedBody = body.trim();
  const noAudience = count === 0;
  const canSend = !sending && !exhausted && !noAudience && trimmedTitle.length > 0 && trimmedBody.length > 0;

  const handleOpenChange = (next: boolean) => {
    if (sending) return;
    onOpenChange(next);
  };

  const handleSend = async () => {
    if (!canSend) return;
    setSending(true);
    setErrorKey(null);
    try {
      const sent = await sendMemberAnnouncement({
        ownerType,
        ownerId,
        title: trimmedTitle,
        body: trimmedBody,
        sendEmail,
      });
      toast({
        title: t("memberAnnouncements.sentTitle"),
        description: t("memberAnnouncements.sentDescription", { count: sent.recipientCount }),
      });
      setTitle("");
      setBody("");
      setSendEmail(false);
      onSent(sent);
      onOpenChange(false);
    } catch (err) {
      setErrorKey(announcementErrorKey(err));
      // The window or audience changed under us: show the real numbers again.
      const code = announcementErrorCode(err);
      if (code === "MEMBER_ANNOUNCEMENT_LIMIT_REACHED" || code === "MEMBER_ANNOUNCEMENT_NO_RECIPIENTS") {
        void loadInfo();
      }
    } finally {
      setSending(false);
    }
  };

  const titleId = `${uid}-title`;
  const bodyId = `${uid}-body`;
  const emailId = `${uid}-email`;
  const errorId = `${uid}-error`;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("memberAnnouncements.dialogTitle")}</DialogTitle>
          <DialogDescription>{t("memberAnnouncements.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={titleId}>{t("memberAnnouncements.titleLabel")}</Label>
            <Input
              id={titleId}
              value={title}
              maxLength={ANNOUNCEMENT_TITLE_MAX}
              onChange={(e) => setTitle(e.target.value)}
              aria-describedby={`${titleId}-count`}
              autoComplete="off"
              required
            />
            <p id={`${titleId}-count`} className="text-xs text-muted-foreground text-right">
              {title.length} / {ANNOUNCEMENT_TITLE_MAX}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={bodyId}>{t("memberAnnouncements.bodyLabel")}</Label>
            <Textarea
              id={bodyId}
              value={body}
              maxLength={ANNOUNCEMENT_BODY_MAX}
              rows={6}
              onChange={(e) => setBody(e.target.value)}
              aria-describedby={`${bodyId}-count`}
              required
            />
            <p id={`${bodyId}-count`} className="text-xs text-muted-foreground text-right">
              {body.length} / {ANNOUNCEMENT_BODY_MAX}
            </p>
          </div>

          <div className="flex items-start gap-2">
            <Checkbox
              id={emailId}
              checked={sendEmail}
              onCheckedChange={(v) => setSendEmail(v === true)}
              aria-describedby={`${emailId}-note`}
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <Label htmlFor={emailId}>{t("memberAnnouncements.alsoEmail")}</Label>
              <p id={`${emailId}-note`} className="text-xs text-muted-foreground">
                {t("memberAnnouncements.emailNote")}
              </p>
            </div>
          </div>

          <div className="rounded-md bg-muted px-3 py-2 text-sm space-y-1" aria-live="polite">
            {infoLoading ? (
              <p className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                {t("common.loading")}
              </p>
            ) : (
              <>
                {count !== null && (
                  <p className="font-medium">
                    {count === 0
                      ? t("memberAnnouncements.noAudience")
                      : t("memberAnnouncements.willReach", { count })}
                  </p>
                )}
                {quota && !exhausted && (
                  <p className="text-muted-foreground">
                    {quota.windowDays === 7
                      ? t("memberAnnouncements.quotaLeftWeek", { left, limit: quota.limit })
                      : t("memberAnnouncements.quotaLeftDays", { left, limit: quota.limit, days: quota.windowDays })}
                  </p>
                )}
                {quota && exhausted && (
                  <p className="text-destructive">
                    {nextAt
                      ? t("memberAnnouncements.quotaUsedUntil", {
                          limit: quota.limit,
                          when: nextAt.toLocaleString(i18n.language, { dateStyle: "long", timeStyle: "short" }),
                        })
                      : t("memberAnnouncements.quotaUsed", { limit: quota.limit })}
                  </p>
                )}
                {infoFailed && (
                  <p className="text-muted-foreground">
                    {t("memberAnnouncements.infoFailed")}{" "}
                    <button type="button" className="underline" onClick={() => void loadInfo()}>
                      {t("memberAnnouncements.retry")}
                    </button>
                  </p>
                )}
              </>
            )}
          </div>

          {errorKey && (
            <p id={errorId} role="alert" className="text-sm text-destructive">
              {t(errorKey)}
            </p>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={sending}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!canSend} aria-describedby={errorKey ? errorId : undefined}>
              {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              {t("memberAnnouncements.send")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
