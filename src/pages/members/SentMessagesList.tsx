import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, Mail } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { MemberAnnouncement } from "@/services/graphql/memberAnnouncements";
import { parseIso } from "@/lib/memberAnnouncements";

interface Props {
  items: MemberAnnouncement[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  errorKey: string | null;
  onLoadMore: () => void;
  onRetry: () => void;
}

function Row({ item }: { item: MemberAnnouncement }) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const sent = parseIso(item.sentAt);
  const long = item.body.length > 160 || item.body.includes("\n");
  return (
    <li className="rounded-lg border p-3 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="font-medium break-words min-w-0">{item.title}</h3>
        <Badge variant="secondary">{t("memberAnnouncements.recipients", { count: item.recipientCount })}</Badge>
        {item.sendEmail && (
          <Badge variant="outline" className="gap-1">
            <Mail className="h-3 w-3" aria-hidden="true" />
            {t("memberAnnouncements.emailBadge")}
          </Badge>
        )}
      </div>
      {/* Plain text only: React escapes it, newlines are kept by whitespace-pre-wrap. */}
      <p className={`text-sm text-muted-foreground whitespace-pre-wrap break-words ${expanded ? "" : "line-clamp-2"}`}>
        {item.body}
      </p>
      {long && (
        <button
          type="button"
          className="text-xs underline text-muted-foreground"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? t("memberAnnouncements.showLess") : t("memberAnnouncements.showMore")}
        </button>
      )}
      <p className="text-xs text-muted-foreground">
        {sent ? (
          <time dateTime={sent.toISOString()}>
            {sent.toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })}
          </time>
        ) : (
          "—"
        )}
        {" · "}
        {item.sentByName
          ? t("memberAnnouncements.sentBy", { name: item.sentByName })
          : t("memberAnnouncements.sentByRemoved")}
      </p>
    </li>
  );
}

export function SentMessagesList({ items, loading, loadingMore, hasMore, errorKey, onLoadMore, onRetry }: Props) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="sent-messages-heading" className="space-y-3">
      <h2 id="sent-messages-heading" className="text-lg font-display font-semibold text-foreground">
        {t("memberAnnouncements.sentHeading")}
      </h2>

      {errorKey && (
        <p role="alert" className="text-sm text-destructive">
          {t(errorKey)}{" "}
          <button type="button" className="underline" onClick={onRetry}>
            {t("memberAnnouncements.retry")}
          </button>
        </p>
      )}

      {loading && items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {t("common.loading")}
        </p>
      ) : items.length === 0 ? (
        !errorKey && <p className="text-sm text-muted-foreground">{t("memberAnnouncements.noneSent")}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((a) => (
            <Row key={a.id} item={a} />
          ))}
        </ul>
      )}

      {hasMore && (
        <Button variant="outline" size="sm" onClick={onLoadMore} disabled={loadingMore}>
          {loadingMore && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
          {t("memberAnnouncements.loadMore")}
        </Button>
      )}
    </section>
  );
}
