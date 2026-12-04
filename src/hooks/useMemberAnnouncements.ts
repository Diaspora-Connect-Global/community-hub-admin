import { useCallback, useEffect, useRef, useState } from "react";
import {
  getMemberAnnouncements,
  type MemberAnnouncement,
  type MemberAnnouncementOwnerType,
} from "@/services/graphql/memberAnnouncements";
import { announcementErrorKey } from "@/lib/memberAnnouncements";

const PAGE_SIZE = 20;

/** Sent-messages history for one owner, keyset-paged ("Load more" on nextCursor). */
export function useMemberAnnouncements(ownerType: MemberAnnouncementOwnerType, ownerId: string) {
  const [items, setItems] = useState<MemberAnnouncement[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  // Guards against a slow response for a previous owner/refresh landing late.
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    if (!ownerId) return;
    const id = ++requestId.current;
    setLoading(true);
    setErrorKey(null);
    try {
      const page = await getMemberAnnouncements(ownerType, ownerId, { limit: PAGE_SIZE });
      if (id !== requestId.current) return;
      setItems(page.items);
      setNextCursor(page.nextCursor);
    } catch (err) {
      if (id !== requestId.current) return;
      setErrorKey(announcementErrorKey(err));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [ownerType, ownerId]);

  const loadMore = useCallback(async () => {
    if (!ownerId || !nextCursor || loadingMore) return;
    const id = requestId.current;
    setLoadingMore(true);
    setErrorKey(null);
    try {
      const page = await getMemberAnnouncements(ownerType, ownerId, { limit: PAGE_SIZE, cursor: nextCursor });
      if (id !== requestId.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map((a) => a.id));
        return [...prev, ...page.items.filter((a) => !seen.has(a.id))];
      });
      setNextCursor(page.nextCursor);
    } catch (err) {
      if (id === requestId.current) setErrorKey(announcementErrorKey(err));
    } finally {
      setLoadingMore(false);
    }
  }, [ownerType, ownerId, nextCursor, loadingMore]);

  useEffect(() => {
    void refresh();
    return () => {
      requestId.current++;
    };
  }, [refresh]);

  return { items, nextCursor, loading, loadingMore, errorKey, refresh, loadMore };
}
