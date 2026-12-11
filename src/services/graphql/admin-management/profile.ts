import { graphqlRequestWithAuth } from "../../authentication/adminAuthService";
import type { AdminCommonResponse } from "./types";

export interface AdminProfile {
  id: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone?: string;
  /** A fresh, short-lived signed link (or empty). */
  avatarUrl?: string | null;
  bio?: string | null;
  location?: string | null;
  websiteUrl?: string | null;
  linkedinUrl?: string | null;
  xUrl?: string | null;
  twoFactorEnabled: boolean;
  /** "NONE" | "EMAIL" | "TOTP" */
  twoFactorMethod: string;
  notificationPreferences: {
    emailEnabled: boolean;
    pushEnabled: boolean;
    inAppEnabled: boolean;
  };
}

export interface AdminSession {
  sessionId: string;
  device?: string;
  browser?: string;
  ipAddress?: string;
  location?: string;
  lastActive?: string;
  isCurrent: boolean;
}

/** Absent = unchanged, "" = clear. */
export interface UpdateAdminProfileInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  /** The key from requestAdminAvatarUploadUrl; "" removes the photo. */
  avatarKey?: string;
  bio?: string;
  location?: string;
  websiteUrl?: string;
  linkedinUrl?: string;
  xUrl?: string;
}

export interface UpdateNotificationPreferencesInput {
  emailEnabled?: boolean;
  pushEnabled?: boolean;
  smsEnabled?: boolean;
  quietHoursStart?: string;
  quietHoursEnd?: string;
}

export interface AdminAvatarUploadUrlResponse {
  uploadUrl: string;
  readUrl: string;
  avatarKey: string;
}

export async function getCurrentAdmin(): Promise<AdminProfile> {
  const query = `
    query GetCurrentAdmin {
      getCurrentAdmin {
        id
        firstName
        lastName
        email
        phone
        avatarUrl
        bio
        location
        websiteUrl
        linkedinUrl
        xUrl
        twoFactorEnabled
        twoFactorMethod
        notificationPreferences {
          emailEnabled
          pushEnabled
          inAppEnabled
        }
      }
    }
  `;
  const data = await graphqlRequestWithAuth<{ getCurrentAdmin: AdminProfile }>(query);
  return data.getCurrentAdmin;
}

export async function getAdminActiveSessions(): Promise<AdminSession[]> {
  const query = `
    query GetAdminActiveSessions {
      getAdminActiveSessions {
        sessionId
        device
        browser
        ipAddress
        location
        lastActive
        isCurrent
      }
    }
  `;
  const data = await graphqlRequestWithAuth<{ getAdminActiveSessions: AdminSession[] }>(query);
  return data.getAdminActiveSessions;
}

export async function updateAdminProfile(
  input: UpdateAdminProfileInput,
): Promise<AdminCommonResponse> {
  const mutation = `
    mutation UpdateAdminProfile($input: UpdateAdminProfileInput!) {
      updateAdminProfile(input: $input) {
        success
        message
      }
    }
  `;
  const data = await graphqlRequestWithAuth<
    { updateAdminProfile: AdminCommonResponse },
    { input: UpdateAdminProfileInput }
  >(mutation, { input });
  return data.updateAdminProfile;
}

export async function updateNotificationPreferences(
  input: UpdateNotificationPreferencesInput,
): Promise<AdminCommonResponse> {
  const mutation = `
    mutation UpdateNotificationPreferences($input: UpdateNotificationPreferencesInput!) {
      updateNotificationPreferences(input: $input) {
        success
        message
      }
    }
  `;
  const data = await graphqlRequestWithAuth<
    { updateNotificationPreferences: AdminCommonResponse },
    { input: UpdateNotificationPreferencesInput }
  >(mutation, { input });
  return data.updateNotificationPreferences;
}

/** Change the signed-in admin's own password (identity comes from the token). */
export async function updateAdminPassword(
  currentPassword: string,
  newPassword: string,
): Promise<AdminCommonResponse> {
  const mutation = `
    mutation UpdateAdminPassword($currentPassword: String!, $newPassword: String!) {
      updateAdminPassword(currentPassword: $currentPassword, newPassword: $newPassword) {
        success
        message
      }
    }
  `;
  const data = await graphqlRequestWithAuth<
    { updateAdminPassword: AdminCommonResponse },
    { currentPassword: string; newPassword: string }
  >(mutation, { currentPassword, newPassword });
  return data.updateAdminPassword;
}

/** A signed upload link for the admin's own photo (jpeg/png/webp, 5 MB). */
export async function requestAdminAvatarUploadUrl(
  filename: string,
  contentType: string,
): Promise<AdminAvatarUploadUrlResponse> {
  const mutation = `
    mutation RequestAdminAvatarUploadUrl($filename: String!, $contentType: String!) {
      requestAdminAvatarUploadUrl(filename: $filename, contentType: $contentType) {
        uploadUrl
        readUrl
        avatarKey
      }
    }
  `;
  const data = await graphqlRequestWithAuth<
    { requestAdminAvatarUploadUrl: AdminAvatarUploadUrlResponse },
    { filename: string; contentType: string }
  >(mutation, { filename, contentType });
  return data.requestAdminAvatarUploadUrl;
}
