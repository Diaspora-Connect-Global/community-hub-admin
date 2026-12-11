import {
  graphqlRequest,
  GraphQLUnauthorizedError,
} from "@/services/graphql/client";
import {
  adminLoginMutation,
  type AdminLoginInput,
  type AdminUserInfo,
} from "@/services/graphql/authentication/adminLogin";
import {
  completeAdminTwoFactorLoginMutation,
  resendAdminTwoFactorLoginCodeMutation,
  type AdminTwoFactorCodeSent,
} from "@/services/graphql/authentication/adminTwoFactorLogin";
import type { AdminLoginResponse } from "@/services/graphql/authentication/adminLogin";
import { adminRefreshTokenMutation } from "@/services/graphql/authentication/adminRefreshToken";
import { useAuthStore, getAccessToken, waitForAuthHydration } from "@/stores/authStore";
import {
  COMMUNITY_SCOPE,
  evaluateCommunityScopeAccess,
  extractClaimsFromAccessToken,
  getNormalizedRoles,
  type AdminJwtClaims,
} from "@/services/authentication/adminTokenClaims";
import { safeServerMessage } from "@/lib/graphqlErrors";
import { clearAllDrafts } from "@/lib/composerDraft";
import { writeStoredActivity } from "@/lib/idleSessionChannel";
import { clearTwoFactorReminderDismissal } from "@/lib/twoFactorReminder";

// Extended JWT payload type — not exported; only used internally for exp/iat access.
type DecodedJwt = AdminJwtClaims & { exp?: number; iat?: number };

/**
 * Derives the absolute expiry timestamp (ms) from the JWT `exp` claim.
 * Subtracts a 60-second buffer so tokens are refreshed before they actually expire.
 * Falls back to 14 minutes from now when `exp` is absent or malformed.
 */
function getExpiresAt(claims: AdminJwtClaims): number {
  const exp = (claims as DecodedJwt).exp;
  if (exp && exp > 0) {
    return exp * 1000 - 60_000;
  }
  return Date.now() + 14 * 60 * 1000;
}

// Module-level promise lock — prevents multiple concurrent callers from each
// firing their own refreshSession() and racing on the same refresh token.
let _refreshPromise: Promise<boolean> | null = null;

export async function getOrRefreshSession(): Promise<boolean> {
  if (!_refreshPromise) {
    _refreshPromise = refreshSession().finally(() => {
      _refreshPromise = null;
    });
  }
  return _refreshPromise;
}

/** The password was right but a second step is needed; hold this only in component state. */
export interface TwoFactorChallenge {
  token: string;
  method: "EMAIL" | "TOTP";
  /** Masked address the code went to (EMAIL only). */
  emailMasked: string | null;
}

export interface LoginResult {
  success: boolean;
  admin: AdminUserInfo | null;
  error?: string | null;
  /** Set instead of tokens when the account has two-step verification. */
  twoFactor?: TwoFactorChallenge;
}

/**
 * Admin login via `adminLogin` (community_admin, association_admin, super_admin).
 * Tokens and admin identity are stored in Zustand and persisted to sessionStorage.
 */
export async function adminLogin(input: AdminLoginInput): Promise<LoginResult> {
  const result = await adminLoginMutation(input);

  if (result.requiresTwoFactor) {
    // No tokens yet: do not touch the stored session.
    if (!result.twoFactorToken) {
      return { success: false, admin: null, error: "Invalid login response." };
    }
    return {
      success: false,
      admin: null,
      twoFactor: {
        token: result.twoFactorToken,
        method: result.twoFactorMethod === "TOTP" ? "TOTP" : "EMAIL",
        emailMasked: result.twoFactorEmailMasked ?? null,
      },
    };
  }

  return finishSignIn(result);
}

/**
 * Second sign-in step. A wrong or expired code throws a GraphQLRequestError (extensions.code);
 * a right one signs in exactly as a password-only sign-in does.
 */
export async function completeTwoFactorLogin(
  twoFactorToken: string,
  code: string,
): Promise<LoginResult> {
  const result = await completeAdminTwoFactorLoginMutation(twoFactorToken, code);
  return finishSignIn(result);
}

export function resendTwoFactorLoginCode(twoFactorToken: string): Promise<AdminTwoFactorCodeSent> {
  return resendAdminTwoFactorLoginCodeMutation(twoFactorToken);
}

/** Stores a token-bearing sign-in answer (shared by the password and two-factor steps). */
async function finishSignIn(result: AdminLoginResponse): Promise<LoginResult> {
  const { setAuth, logout } = useAuthStore.getState();

  if (!result.success) {
    logout();
    return {
      success: false,
      admin: null,
      // The server's own reason, unless it names an id.
      error: safeServerMessage(result.error ?? result.message, "Login failed"),
    };
  }

  const accessToken = result.accessToken ?? null;
  const refreshToken = result.refreshToken ?? null;
  const claims = accessToken ? extractClaimsFromAccessToken(accessToken) : null;
  const selectedCommunityId = claims?.scopeId ?? result.admin?.scopeId ?? null;

  if (!accessToken || !refreshToken || !claims) {
    logout();
    return {
      success: false,
      admin: null,
      error: "Invalid login response. Missing auth tokens.",
    };
  }

  const guardResult = evaluateCommunityScopeAccess({
    claims,
    admin: result.admin ?? null,
    selectedCommunityId,
  });

  if (!guardResult.ok) {
    logout();
    return {
      success: false,
      admin: null,
      error:
        guardResult.reason === "invalid_role"
          ? "This account is not permitted for Community Admin."
          : guardResult.reason === "invalid_scope_type"
            ? `Expected ${COMMUNITY_SCOPE} admin scope for this portal.`
            : guardResult.reason === "missing_scope_id"
              ? "Community-scoped admin token is missing scopeId."
              : "This admin account is not authorized for the selected community scope.",
    };
  }

  clearTwoFactorReminderDismissal(); // a new sign-in may be reminded again
  writeStoredActivity(Date.now()); // a fresh sign-in is activity (a stale value must not sign it straight out)
  setAuth({
    accessToken,
    refreshToken,
    expiresAt: getExpiresAt(claims),
    admin: result.admin ?? null,
    claims,
    selectedCommunityId,
  });

  return {
    success: true,
    admin: result.admin ?? null,
  };
}

/**
 * Refresh session using stored refresh token. Updates store with new access/refresh tokens.
 * Call this when the access token is expired or when you get 401.
 * On failure (invalid/expired refresh token), clears auth and returns false.
 */
export async function refreshSession(): Promise<boolean> {
  const state = useAuthStore.getState();
  const refreshToken = state.refreshToken;
  if (!refreshToken) {
    state.logout();
    return false;
  }

  const result = await adminRefreshTokenMutation({ refreshToken });
  const { setAuth, logout } = useAuthStore.getState();

  if (!result.success || !result.accessToken) {
    logout();
    return false;
  }

  const accessToken = result.accessToken ?? null;
  const claims = accessToken ? extractClaimsFromAccessToken(accessToken) : null;
  const selectedCommunityId = claims?.scopeId ?? useAuthStore.getState().selectedCommunityId ?? null;

  if (!accessToken || !claims) {
    logout();
    return false;
  }

  const guardResult = evaluateCommunityScopeAccess({
    claims,
    admin: useAuthStore.getState().admin,
    selectedCommunityId,
  });
  if (!guardResult.ok) {
    logout();
    return false;
  }

  setAuth({
    accessToken,
    refreshToken: result.refreshToken ?? null,
    expiresAt: getExpiresAt(claims),
    admin: useAuthStore.getState().admin,
    claims,
    selectedCommunityId,
  });

  return true;
}

/**
 * Run an authenticated GraphQL request. Uses current access token; on 401, refreshes
 * and retries once. Use this for all admin-scoped operations (e.g. opportunities).
 */
export async function graphqlRequestWithAuth<TData, TVariables = Record<string, unknown>>(
  query: string,
  variables?: TVariables,
  options?: { signal?: AbortSignal },
): Promise<TData> {
  await waitForAuthHydration();

  // Proactively refresh the token before it expires rather than waiting for a 401
  const expiresAt = useAuthStore.getState().expiresAt;
  if (expiresAt !== null && Date.now() >= expiresAt) {
    const proactiveRefresh = await getOrRefreshSession();
    if (!proactiveRefresh) {
      throw new Error("Session expired. Please sign in again.");
    }
  }

  const token = getAccessToken();
  try {
    return await graphqlRequest<TData, TVariables>(
      query,
      variables,
      token ?? undefined,
      undefined,
      options?.signal,
    );
  } catch (err) {
    if (!(err instanceof GraphQLUnauthorizedError)) {
      throw err;
    }
    const refreshed = await getOrRefreshSession();
    if (!refreshed) {
      throw new Error("Session expired. Please sign in again.");
    }
    return await graphqlRequest<TData, TVariables>(
      query,
      variables,
      getAccessToken() ?? undefined,
      undefined,
      options?.signal,
    );
  }
}

export { useAuthStore, getAccessToken, getRefreshToken } from "@/stores/authStore";

/**
 * Explicit sign-out (the admin chose it): clear auth state and sessionStorage, and delete
 * every post draft in this browser — consoles run on shared office machines. A forced
 * logout (refresh failed, session expired) goes through the store directly and keeps the
 * drafts: they are keyed to this admin, expire after 14 days, and the admin usually
 * signs straight back in.
 */
export function logout(): void {
  clearAllDrafts();
  useAuthStore.getState().logout();
}

export function getAdminTokenRoles(): string[] {
  return getNormalizedRoles(useAuthStore.getState().claims);
}

/** Permissions from `adminLogin` — use to gate UI features */
export function getAdminPermissions(): string[] {
  return useAuthStore.getState().admin?.role?.permissions ?? [];
}

export function adminHasPermission(permission: string): boolean {
  const needle = permission.trim().toLowerCase();
  return getAdminPermissions().some((p) => p.trim().toLowerCase() === needle);
}
