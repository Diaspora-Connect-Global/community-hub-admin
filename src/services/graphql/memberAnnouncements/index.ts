/**
 * Member announcements ("message my members") — one-level messaging from a
 * community or association admin to all ACTIVE members of that one owner.
 * Staff-gated at the gateway; errors carry `extensions.code` (see
 * `@/lib/memberAnnouncements`).
 */
import { graphqlRequestWithAuth } from "@/services/authentication/adminAuthService";

export type MemberAnnouncementOwnerType = "COMMUNITY" | "ASSOCIATION";

export interface MemberAnnouncement {
  id: string;
  ownerType: MemberAnnouncementOwnerType;
  ownerId: string;
  title: string;
  body: string;
  sendEmail: boolean;
  recipientCount: number;
  /** ISO-8601 */
  sentAt: string;
  /** Display name; null once the sender's account is erased. */
  sentByName: string | null;
}

export interface MemberAnnouncementQuota {
  limit: number;
  used: number;
  windowDays: number;
  /** ISO-8601; null while used < limit. */
  nextAvailableAt: string | null;
}

export interface MemberAnnouncementConnection {
  items: MemberAnnouncement[];
  nextCursor: string | null;
}

export interface SendMemberAnnouncementInput {
  ownerType: MemberAnnouncementOwnerType;
  ownerId: string;
  title: string;
  body: string;
  sendEmail?: boolean;
}

const ANNOUNCEMENT_FIELDS = `
  id
  ownerType
  ownerId
  title
  body
  sendEmail
  recipientCount
  sentAt
  sentByName
`;

const SEND_MEMBER_ANNOUNCEMENT = /* GraphQL */ `
  mutation SendMemberAnnouncement($input: SendMemberAnnouncementInput!) {
    sendMemberAnnouncement(input: $input) {
      ${ANNOUNCEMENT_FIELDS}
    }
  }
`;

const MEMBER_ANNOUNCEMENTS = /* GraphQL */ `
  query MemberAnnouncements($ownerType: MemberAnnouncementOwnerType!, $ownerId: ID!, $limit: Int, $cursor: String) {
    memberAnnouncements(ownerType: $ownerType, ownerId: $ownerId, limit: $limit, cursor: $cursor) {
      items {
        ${ANNOUNCEMENT_FIELDS}
      }
      nextCursor
    }
  }
`;

const MEMBER_ANNOUNCEMENT_QUOTA = /* GraphQL */ `
  query MemberAnnouncementQuota($ownerType: MemberAnnouncementOwnerType!, $ownerId: ID!) {
    memberAnnouncementQuota(ownerType: $ownerType, ownerId: $ownerId) {
      limit
      used
      windowDays
      nextAvailableAt
    }
  }
`;

const MEMBER_ANNOUNCEMENT_RECIPIENT_COUNT = /* GraphQL */ `
  query MemberAnnouncementRecipientCount($ownerType: MemberAnnouncementOwnerType!, $ownerId: ID!) {
    memberAnnouncementRecipientCount(ownerType: $ownerType, ownerId: $ownerId)
  }
`;

export async function sendMemberAnnouncement(input: SendMemberAnnouncementInput): Promise<MemberAnnouncement> {
  const data = await graphqlRequestWithAuth<
    { sendMemberAnnouncement: MemberAnnouncement },
    { input: SendMemberAnnouncementInput }
  >(SEND_MEMBER_ANNOUNCEMENT, { input });
  return data.sendMemberAnnouncement;
}

export async function getMemberAnnouncements(
  ownerType: MemberAnnouncementOwnerType,
  ownerId: string,
  options: { limit?: number; cursor?: string | null } = {},
): Promise<MemberAnnouncementConnection> {
  const data = await graphqlRequestWithAuth<
    { memberAnnouncements: MemberAnnouncementConnection },
    { ownerType: MemberAnnouncementOwnerType; ownerId: string; limit?: number; cursor?: string }
  >(MEMBER_ANNOUNCEMENTS, {
    ownerType,
    ownerId,
    limit: options.limit ?? 20,
    cursor: options.cursor ?? undefined,
  });
  return data.memberAnnouncements;
}

export async function getMemberAnnouncementQuota(
  ownerType: MemberAnnouncementOwnerType,
  ownerId: string,
): Promise<MemberAnnouncementQuota> {
  const data = await graphqlRequestWithAuth<
    { memberAnnouncementQuota: MemberAnnouncementQuota },
    { ownerType: MemberAnnouncementOwnerType; ownerId: string }
  >(MEMBER_ANNOUNCEMENT_QUOTA, { ownerType, ownerId });
  return data.memberAnnouncementQuota;
}

export async function getMemberAnnouncementRecipientCount(
  ownerType: MemberAnnouncementOwnerType,
  ownerId: string,
): Promise<number> {
  const data = await graphqlRequestWithAuth<
    { memberAnnouncementRecipientCount: number },
    { ownerType: MemberAnnouncementOwnerType; ownerId: string }
  >(MEMBER_ANNOUNCEMENT_RECIPIENT_COUNT, { ownerType, ownerId });
  return data.memberAnnouncementRecipientCount;
}
