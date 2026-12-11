import { graphqlRequest } from "@/services/graphql/client";
import { ADMIN_ROLE_FRAGMENT, ADMIN_USER_FRAGMENT } from "./fragments";
import { ADMIN_LOGIN_FIELDS, type AdminLoginResponse } from "./adminLogin";

const COMPLETE_ADMIN_TWO_FACTOR_LOGIN = `
  ${ADMIN_ROLE_FRAGMENT}
  ${ADMIN_USER_FRAGMENT}
  mutation CompleteAdminTwoFactorLogin($twoFactorToken: String!, $code: String!) {
    completeAdminTwoFactorLogin(twoFactorToken: $twoFactorToken, code: $code) {
      ${ADMIN_LOGIN_FIELDS}
    }
  }
`;

const RESEND_ADMIN_TWO_FACTOR_LOGIN_CODE = `
  mutation ResendAdminTwoFactorLoginCode($twoFactorToken: String!) {
    resendAdminTwoFactorLoginCode(twoFactorToken: $twoFactorToken) {
      sent
      emailMasked
      retryAfterSeconds
    }
  }
`;

export interface AdminTwoFactorCodeSent {
  sent: boolean;
  emailMasked?: string | null;
  retryAfterSeconds: number;
}

/** Second sign-in step. A refusal arrives as a GraphQLRequestError carrying extensions.code. */
export async function completeAdminTwoFactorLoginMutation(
  twoFactorToken: string,
  code: string,
): Promise<AdminLoginResponse> {
  const data = await graphqlRequest<
    { completeAdminTwoFactorLogin: AdminLoginResponse },
    { twoFactorToken: string; code: string }
  >(COMPLETE_ADMIN_TWO_FACTOR_LOGIN, { twoFactorToken, code });
  return data.completeAdminTwoFactorLogin;
}

export async function resendAdminTwoFactorLoginCodeMutation(
  twoFactorToken: string,
): Promise<AdminTwoFactorCodeSent> {
  const data = await graphqlRequest<
    { resendAdminTwoFactorLoginCode: AdminTwoFactorCodeSent },
    { twoFactorToken: string }
  >(RESEND_ADMIN_TWO_FACTOR_LOGIN_CODE, { twoFactorToken });
  return data.resendAdminTwoFactorLoginCode;
}
