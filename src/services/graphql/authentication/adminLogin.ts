import { graphqlRequest } from "@/services/graphql/client";
import { ADMIN_ROLE_FRAGMENT, ADMIN_USER_FRAGMENT } from "./fragments";

/** Selection set shared by adminLogin and completeAdminTwoFactorLogin (same response type). */
export const ADMIN_LOGIN_FIELDS = `
      success
      message
      error
      accessToken
      refreshToken
      requiresTwoFactor
      twoFactorMethod
      twoFactorToken
      twoFactorEmailMasked
      admin {
        ...AdminUserInfo
      }
`;

/** AdminLogin mutation: fragments must be defined before the operation that uses them */
const ADMIN_LOGIN_MUTATION = `
  ${ADMIN_ROLE_FRAGMENT}
  ${ADMIN_USER_FRAGMENT}
  mutation AdminLogin($input: AdminLoginInput!) {
    adminLogin(input: $input) {
      ${ADMIN_LOGIN_FIELDS}
    }
  }
`;

export interface AdminRoleInfo {
  id: string;
  name: string;
  scopeType: string;
  permissions: string[];
  description?: string | null;
}

export type AdminScopeType = "PLATFORM" | "GLOBAL" | "COMMUNITY" | "ASSOCIATION";

export interface AdminUserInfo {
  id: string;
  userId: string;
  scopeType: AdminScopeType;
  scopeId: string | null;
  isActive: boolean;
  role: AdminRoleInfo | null;
}

export interface AdminLoginResponse {
  success: boolean;
  message?: string | null;
  error?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  admin?: AdminUserInfo | null;
  /** Password accepted, but a second step is needed: no tokens, no admin in this answer. */
  requiresTwoFactor?: boolean | null;
  /** "EMAIL" or "TOTP". */
  twoFactorMethod?: string | null;
  /** Opaque single-use challenge; only ever sent back to the two-factor mutations. */
  twoFactorToken?: string | null;
  /** Masked address the code was sent to (EMAIL only). */
  twoFactorEmailMasked?: string | null;
}

export interface AdminLoginInput {
  email: string;
  password: string;
}

interface AdminLoginData {
  adminLogin: AdminLoginResponse;
}

export async function adminLoginMutation(
  input: AdminLoginInput,
): Promise<AdminLoginResponse> {
  const data = await graphqlRequest<AdminLoginData, { input: AdminLoginInput }>(
    ADMIN_LOGIN_MUTATION,
    { input },
  );

  return data.adminLogin;
}
