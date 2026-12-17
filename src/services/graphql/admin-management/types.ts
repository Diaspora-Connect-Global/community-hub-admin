// TypeScript types for the Admin Management service

export interface AdminRoleAssignment {
  id: string;
  roleType: string;
  scopeType: string;
  scopeId: string;
  /** Present when this assignment is a CUSTOM role definition rather than a built-in role type. */
  roleDefinitionId?: string | null;
}

export interface AdminAccount {
  id: string;
  email: string;
  status: string;
  adminType: string;
  roles: AdminRoleAssignment[];
  permissions: string[];
  /** "NONE" | "EMAIL" | "TOTP"; only the scoped list carries it. */
  twoFactorMethod?: string | null;
}

export interface GetAdminByIdResponse {
  success: boolean;
  message?: string;
  admin?: AdminAccount;
}

export interface RoleDefinition {
  id: string;
  name: string;
  description?: string;
  scopeType?: string;
  scopeId?: string;
  permissions: string[];
  isSystem: boolean;
}

export interface GetRoleDefinitionsResponse {
  success: boolean;
  message?: string;
  roles: RoleDefinition[];
}

export interface CreateAdminInput {
  email: string;
  password: string;
  /** e.g. "COMMUNITY_ADMIN" | "MODERATOR" */
  adminType: string;
  /** Must be "COMMUNITY" */
  scopeType: string;
  scopeId: string;
  /**
   * A custom role of this community. When set, the new admin holds ONLY this
   * role (CUSTOM, no built-in role) and `adminType` is ignored for role purposes.
   */
  roleDefinitionId?: string;
}

export interface CreateAdminResponse {
  success: boolean;
  message?: string;
  admin?: AdminAccount;
}

export interface UpdateAdminStatusInput {
  adminId: string;
  status: "ACTIVE" | "SUSPENDED";
  /** Required by the server when suspending. */
  reason?: string;
}

export interface AdminCommonResponse {
  success: boolean;
  message?: string;
}

export interface AssignAdminRoleInput {
  adminId: string;
  scopeType: string;
  scopeId: string;
  /** Built-in role type. Send EITHER this OR `roleDefinitionId`, not both. */
  roleType?: string;
  /** Custom role definition id. Send EITHER this OR `roleType`, not both. */
  roleDefinitionId?: string;
}

export interface AssignAdminRoleResponse {
  success: boolean;
  message?: string;
  assignment?: AdminRoleAssignment;
}

export interface CreateRoleDefinitionInput {
  name: string;
  description?: string;
  scopeType: string;
  scopeId: string;
  permissions: string[];
}

export interface ListAdminsResponse {
  admins: AdminAccount[];
  total: number;
  page: number;
  limit: number;
}

export interface UpdateRoleDefinitionInput {
  roleId: string;
  name: string;
  description?: string;
  permissions: string[];
}

/** Permission catalogue + ready-made templates (backend: entityRoleCatalogue). */
export interface EntityRoleCatalogue {
  permissions: Array<{ key: string; module: string }>;
  templates: Array<{ key: string; permissions: string[] }>;
}
