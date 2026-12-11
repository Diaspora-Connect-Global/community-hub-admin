import { useQuery } from "@tanstack/react-query";
import { signedUploadHeaders } from "@/services/uploadFileToSignedUrl";
import { useState, useCallback } from "react";
import { useToast } from "@/hooks/use-toast";
import {
  getCurrentAdmin,
  getAdminActiveSessions,
  updateAdminProfile,
  updateNotificationPreferences,
  updateAdminPassword,
  requestAdminAvatarUploadUrl,
} from "@/services/graphql/admin-management/profile";
import type {
  AdminProfile,
  AdminSession,
  UpdateAdminProfileInput,
  UpdateNotificationPreferencesInput,
  AdminAvatarUploadUrlResponse,
} from "@/services/graphql/admin-management/profile";
import type { AdminCommonResponse } from "@/services/graphql/admin-management/types";
import { graphqlErrorMessage, graphqlErrorText, safeServerMessage } from "@/lib/graphqlErrors";
import { adminSecurityMessage } from "@/lib/adminSecurityErrors";
import { avatarFileProblem } from "@/lib/adminAvatar";
import i18n from "@/i18n";

// ── Read hooks ────────────────────────────────────────────────────────────────

export interface UseGetCurrentAdminResult {
  profile: AdminProfile | null;
  loading: boolean;
  error: string | null;
  /** Imperatively re-fetches the profile. Alias for React Query's refetch. */
  fetchProfile: () => void;
}

export const useGetCurrentAdmin = (): UseGetCurrentAdminResult => {
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ["admin-profile", "current"],
    queryFn: async (): Promise<AdminProfile> => getCurrentAdmin(),
    staleTime: 30_000,
  });

  return {
    profile: data ?? null,
    loading: isFetching,
    error: graphqlErrorText(error),
    fetchProfile: () => void refetch(),
  };
};

export interface UseGetAdminActiveSessionsResult {
  sessions: AdminSession[];
  loading: boolean;
  error: string | null;
  /** Imperatively re-fetches active sessions. Alias for React Query's refetch. */
  fetchSessions: () => void;
}

export const useGetAdminActiveSessions = (): UseGetAdminActiveSessionsResult => {
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ["admin-active-sessions"],
    queryFn: async (): Promise<AdminSession[]> => getAdminActiveSessions(),
    staleTime: 30_000,
  });

  return {
    sessions: data ?? [],
    loading: isFetching,
    error: graphqlErrorText(error),
    fetchSessions: () => void refetch(),
  };
};

// ── Mutation hooks ────────────────────────────────────────────────────────────
// These remain imperative (useState + useCallback) because they are write
// operations with success toasts; they are not candidates for useQuery.

export interface UseUpdateAdminProfileResult {
  loading: boolean;
  error: string | null;
  saveProfile: (input: UpdateAdminProfileInput) => Promise<AdminCommonResponse>;
}

export const useUpdateAdminProfile = (): UseUpdateAdminProfileResult => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  const saveProfile = useCallback(
    async (input: UpdateAdminProfileInput): Promise<AdminCommonResponse> => {
      setLoading(true);
      setError(null);
      try {
        const result = await updateAdminProfile(input);
        if (result.success) {
          toast({ title: "Success", description: safeServerMessage(result.message, "Profile updated") });
        } else {
          // A refusal that resolved (not thrown) must never look like a save.
          const msg = safeServerMessage(result.message, "Failed to update profile");
          setError(msg);
          toast({ title: "Error", description: msg, variant: "destructive" });
        }
        return result;
      } catch (err) {
        const message = adminSecurityMessage(err, "adminSecurity.errors.profileFailed");
        setError(message);
        toast({ title: "Error", description: message, variant: "destructive" });
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  return { loading, error, saveProfile };
};

export interface UseUpdateNotificationPreferencesResult {
  loading: boolean;
  error: string | null;
  savePreferences: (
    input: UpdateNotificationPreferencesInput,
  ) => Promise<AdminCommonResponse>;
}

export const useUpdateNotificationPreferences =
  (): UseUpdateNotificationPreferencesResult => {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const { toast } = useToast();

    const savePreferences = useCallback(
      async (
        input: UpdateNotificationPreferencesInput,
      ): Promise<AdminCommonResponse> => {
        setLoading(true);
        setError(null);
        try {
          const result = await updateNotificationPreferences(input);
          if (result.success) {
            toast({
              title: "Success",
              description: safeServerMessage(result.message, "Notification preferences saved"),
            });
          }
          return result;
        } catch (err) {
          const message =
            graphqlErrorMessage(err, "Failed to save notification preferences");
          setError(message);
          toast({ title: "Error", description: message, variant: "destructive" });
          throw err;
        } finally {
          setLoading(false);
        }
      },
      [toast],
    );

    return { loading, error, savePreferences };
  };

// ── Password ──────────────────────────────────────────────────────────────────

export interface UseUpdateAdminPasswordResult {
  loading: boolean;
  error: string | null;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AdminCommonResponse>;
}

export const useUpdateAdminPassword = (): UseUpdateAdminPasswordResult => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<AdminCommonResponse> => {
      setLoading(true);
      setError(null);
      try {
        const result = await updateAdminPassword(currentPassword, newPassword);
        if (!result.success) {
          const msg = safeServerMessage(result.message, "Failed to update password");
          setError(msg);
          toast({ title: "Error", description: msg, variant: "destructive" });
        }
        return result;
      } catch (err) {
        const message = adminSecurityMessage(err, "adminSecurity.errors.passwordFailed");
        setError(message);
        toast({ title: "Error", description: message, variant: "destructive" });
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  return { loading, error, changePassword };
};

// ── Avatar upload ─────────────────────────────────────────────────────────────

export interface UploadedAvatar {
  avatarKey: string;
  /** Short-lived signed link, for the preview only. */
  readUrl: string;
}

export interface UseAdminAvatarUploadResult {
  uploading: boolean;
  error: string | null;
  /** Checks the file, requests the link and PUTs the file; null (with a message shown) on any failure. */
  uploadAvatar: (file: File) => Promise<UploadedAvatar | null>;
}

export const useAdminAvatarUpload = (): UseAdminAvatarUploadResult => {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  const fail = useCallback(
    (message: string) => {
      setError(message);
      toast({ title: i18n.t("adminSecurity.photo.failedTitle"), description: message, variant: "destructive" });
    },
    [toast],
  );

  const uploadAvatar = useCallback(
    async (file: File): Promise<UploadedAvatar | null> => {
      setError(null);
      const problem = avatarFileProblem(file);
      if (problem) {
        fail(i18n.t(`adminSecurity.photo.${problem}`));
        return null;
      }
      setUploading(true);
      try {
        const { uploadUrl, readUrl, avatarKey }: AdminAvatarUploadUrlResponse =
          await requestAdminAvatarUploadUrl(file.name, file.type);
        // The URL is signed over the content type (and cache-control when listed): send what it lists.
        const uploadRes = await fetch(uploadUrl, {
          method: "PUT",
          body: file,
          headers: signedUploadHeaders(uploadUrl, file.type),
        });
        if (!uploadRes.ok) {
          fail(i18n.t("adminSecurity.photo.uploadFailed"));
          return null;
        }
        return { avatarKey, readUrl };
      } catch (err) {
        fail(adminSecurityMessage(err, "adminSecurity.photo.uploadFailed"));
        return null;
      } finally {
        setUploading(false);
      }
    },
    [fail],
  );

  return { uploading, error, uploadAvatar };
};
