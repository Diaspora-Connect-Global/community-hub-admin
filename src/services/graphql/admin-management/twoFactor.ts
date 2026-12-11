import { graphqlRequestWithAuth } from "../../authentication/adminAuthService";

export type AdminTwoFactorMethod = "NONE" | "EMAIL" | "TOTP";

export interface AdminTwoFactorStatus {
  method: string;
  totpSetupPending: boolean;
}

export interface AdminTotpSetup {
  /** Base32 secret, shown so the admin can type it in when scanning is not possible. */
  secret: string;
  otpauthUrl: string;
  /** PNG data URL rendered by our own gateway (the secret never goes to a third-party QR service). */
  qrCodeDataUrl: string;
}

export interface AdminTwoFactorCodeSent {
  sent: boolean;
  emailMasked?: string | null;
  retryAfterSeconds: number;
}

const STATUS_FIELDS = `method totpSetupPending`;

export async function getAdminTwoFactorStatus(): Promise<AdminTwoFactorStatus> {
  const data = await graphqlRequestWithAuth<{ adminTwoFactorStatus: AdminTwoFactorStatus }>(`
    query AdminTwoFactorStatus {
      adminTwoFactorStatus { ${STATUS_FIELDS} }
    }
  `);
  return data.adminTwoFactorStatus;
}

export async function startAdminTotpSetup(): Promise<AdminTotpSetup> {
  const data = await graphqlRequestWithAuth<{ startAdminTotpSetup: AdminTotpSetup }>(`
    mutation StartAdminTotpSetup {
      startAdminTotpSetup { secret otpauthUrl qrCodeDataUrl }
    }
  `);
  return data.startAdminTotpSetup;
}

export async function confirmAdminTotpSetup(code: string): Promise<AdminTwoFactorStatus> {
  const data = await graphqlRequestWithAuth<
    { confirmAdminTotpSetup: AdminTwoFactorStatus },
    { code: string }
  >(
    `
    mutation ConfirmAdminTotpSetup($code: String!) {
      confirmAdminTotpSetup(code: $code) { ${STATUS_FIELDS} }
    }
  `,
    { code },
  );
  return data.confirmAdminTotpSetup;
}

/** Sends a code to the admin's own address. `purpose` is "ENABLE" or "DISABLE". */
export async function sendAdminTwoFactorEmailCode(
  purpose: "ENABLE" | "DISABLE",
): Promise<AdminTwoFactorCodeSent> {
  const data = await graphqlRequestWithAuth<
    { sendAdminTwoFactorEmailCode: AdminTwoFactorCodeSent },
    { purpose: string }
  >(
    `
    mutation SendAdminTwoFactorEmailCode($purpose: String!) {
      sendAdminTwoFactorEmailCode(purpose: $purpose) { sent emailMasked retryAfterSeconds }
    }
  `,
    { purpose },
  );
  return data.sendAdminTwoFactorEmailCode;
}

export async function confirmAdminEmailTwoFactor(code: string): Promise<AdminTwoFactorStatus> {
  const data = await graphqlRequestWithAuth<
    { confirmAdminEmailTwoFactor: AdminTwoFactorStatus },
    { code: string }
  >(
    `
    mutation ConfirmAdminEmailTwoFactor($code: String!) {
      confirmAdminEmailTwoFactor(code: $code) { ${STATUS_FIELDS} }
    }
  `,
    { code },
  );
  return data.confirmAdminEmailTwoFactor;
}

export async function disableAdminTwoFactor(
  currentPassword: string,
  code: string,
): Promise<AdminTwoFactorStatus> {
  const data = await graphqlRequestWithAuth<
    { disableAdminTwoFactor: AdminTwoFactorStatus },
    { currentPassword: string; code: string }
  >(
    `
    mutation DisableAdminTwoFactor($currentPassword: String!, $code: String!) {
      disableAdminTwoFactor(currentPassword: $currentPassword, code: $code) { ${STATUS_FIELDS} }
    }
  `,
    { currentPassword, code },
  );
  return data.disableAdminTwoFactor;
}

/**
 * An org owner clears another admin's two-step verification (the admin sets it up again).
 * The server decides who may; it answers ADMIN_NOT_FOUND for every refusal that could leak existence.
 */
export async function resetAdminTwoFactor(adminId: string, reason?: string): Promise<AdminTwoFactorStatus> {
  const data = await graphqlRequestWithAuth<
    { resetAdminTwoFactor: AdminTwoFactorStatus },
    { adminId: string; reason?: string }
  >(
    `
    mutation ResetAdminTwoFactor($adminId: ID!, $reason: String) {
      resetAdminTwoFactor(adminId: $adminId, reason: $reason) { ${STATUS_FIELDS} }
    }
  `,
    { adminId, reason },
  );
  return data.resetAdminTwoFactor;
}
