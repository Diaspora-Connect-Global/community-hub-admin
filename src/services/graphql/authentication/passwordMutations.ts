import { graphqlRequest } from "@/services/graphql/client";

const REQUEST_ADMIN_PASSWORD_RESET = `
  mutation RequestAdminPasswordReset($email: String!) {
    requestAdminPasswordReset(email: $email)
  }
`;

const RESET_ADMIN_PASSWORD = `
  mutation ResetAdminPassword($email: String!, $code: String!, $newPassword: String!) {
    resetAdminPassword(email: $email, code: $code, newPassword: $newPassword)
  }
`;

/**
 * Ask for an admin password-reset code by email. Admin accounts only (never the user account
 * that may share the address). Always answers true, whether or not an admin uses the address,
 * so it cannot be used to find out who is an admin; a throttled caller gets RATE_LIMITED.
 */
export async function requestAdminPasswordResetMutation(email: string): Promise<boolean> {
  const data = await graphqlRequest<{ requestAdminPasswordReset: boolean }, { email: string }>(
    REQUEST_ADMIN_PASSWORD_RESET,
    { email },
  );
  return data.requestAdminPasswordReset === true;
}

/**
 * Complete an admin password reset with the emailed code. A refusal is a GraphQL error whose
 * extensions.code is ADMIN_RESET_CODE_INVALID, ADMIN_PASSWORD_WEAK or RATE_LIMITED.
 */
export async function resetAdminPasswordMutation(input: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<boolean> {
  const data = await graphqlRequest<
    { resetAdminPassword: boolean },
    { email: string; code: string; newPassword: string }
  >(RESET_ADMIN_PASSWORD, input);
  return data.resetAdminPassword === true;
}
