import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Loader2,
  Plus,
  Search,
  Shield,
  UserCog,
  X,
  AlertCircle,
  MoreHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  COMMUNITY_ADMIN_TYPES,
  roleTypeLabel,
  type AdminRoleTypeOption,
} from "@/constants/adminPermissions";
import { useAuthStore } from "@/stores/authStore";
import { filterGrantableRoleTypes } from "@/lib/adminAccess";
import { COMMUNITY_ADMIN_ROLE, COMMUNITY_SCOPE, getNormalizedRoles } from "@/services/authentication/adminTokenClaims";
import { DeactivateAdminDialog } from "@/pages/roles/DeactivateAdminDialog";
import { ResetTwoFactorDialog } from "@/pages/roles/ResetTwoFactorDialog";
import {
  listAdmins,
  createAdmin,
  getAdminById,
  getRoleDefinitions,
  assignAdminRole,
  revokeAdminRole,
  updateAdminStatus,
  type AdminAccount,
  type AdminRoleAssignment,
  type RoleDefinition,
  type CreateAdminInput,
} from "@/services/graphql/admin-management";
import { graphqlErrorMessage, safeServerMessage } from "@/lib/graphqlErrors";

interface AdminsTabProps {
  communityId: string;
  /**
   * Creating admins, assigning / revoking roles and (de)activating accounts.
   * Built-in admins only — a custom role (even with roles.manage) sees the
   * list read-only, matching the backend.
   */
  canManageAccounts?: boolean;
}

/**
 * Human-readable name for a single role assignment. Custom-role assignments
 * carry a `roleDefinitionId`; resolve it against the loaded role definitions and
 * show the custom role's name instead of the raw "CUSTOM" role type.
 */
function assignmentRoleName(
  r: AdminRoleAssignment,
  roleDefs: RoleDefinition[],
): string {
  if (r.roleDefinitionId) {
    const def = roleDefs.find((d) => d.id === r.roleDefinitionId);
    if (def) return def.name;
  }
  return roleTypeLabel(r.roleType);
}

/** True when the admin has at least one role scoped to this community. */
function hasRoleHere(admin: AdminAccount, communityId: string): boolean {
  return admin.roles.some(
    (r) => r.scopeType === "COMMUNITY" && r.scopeId === communityId,
  );
}

/**
 * Built-in role types. An admin whose roles here are CUSTOM and none of these
 * is a custom-role admin (the backend reads it the same way); admin-service
 * labels such an account MODERATOR, which would misdescribe it in the list.
 */
const BUILT_IN_ROLE_TYPES = new Set(["SYSTEM_ADMIN", "SUPER_ADMIN", "COMMUNITY_ADMIN", "ASSOCIATION_ADMIN", "MODERATOR"]);

function isCustomRoleOnly(roles: AdminRoleAssignment[]): boolean {
  const types = roles.map((r) => String(r.roleType ?? "").toUpperCase());
  return types.includes("CUSTOM") && !types.some((t) => BUILT_IN_ROLE_TYPES.has(t));
}

/** Merge an admin into the list, replacing any existing entry with the same id. */
function upsertAdmin(list: AdminAccount[], admin: AdminAccount): AdminAccount[] {
  const idx = list.findIndex((a) => a.id === admin.id);
  if (idx === -1) return [admin, ...list];
  const next = [...list];
  // A single-admin lookup does not carry the two-step method: keep what the list said.
  next[idx] = { ...admin, twoFactorMethod: admin.twoFactorMethod ?? list[idx].twoFactorMethod };
  return next;
}

export function AdminsTab({ communityId, canManageAccounts = true }: AdminsTabProps) {
  const { t } = useTranslation();
  const authAdmin = useAuthStore((s) => s.admin);
  const claims = useAuthStore((s) => s.claims);
  // Only roles the server lets this admin give: strictly below their own.
  const roleTypes = filterGrantableRoleTypes(COMMUNITY_ADMIN_TYPES, claims, authAdmin);

  const [admins, setAdmins] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);

  const [lookupId, setLookupId] = useState("");
  const [lookingUp, setLookingUp] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<AdminAccount | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminAccount | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<AdminAccount | null>(null);

  // Only a signed-in community owner may reset another admin's two-step verification
  // (the server re-checks); never one's own row.
  const isCommunityOwner = getNormalizedRoles(claims).includes(COMMUNITY_ADMIN_ROLE);
  const ownId = authAdmin?.id ?? claims?.sub ?? claims?.userId ?? "";
  const canResetFor = (a: AdminAccount) =>
    isCommunityOwner && a.id !== ownId && !!a.twoFactorMethod && a.twoFactorMethod !== "NONE";

  // Role definitions for this community. Used to (a) offer custom roles in the
  // create and assign dialogs and (b) resolve custom-role names when displaying
  // assignments.
  const [roleDefs, setRoleDefs] = useState<RoleDefinition[]>([]);
  const customRoles = useMemo(() => roleDefs.filter((r) => !r.isSystem), [roleDefs]);
  const taken = takenBuiltInRoles(admins, communityId);

  // The server limits this community's own admins to its list, so an admin in it
  // with no role left is one of theirs. The platform team gets everybody's.
  const listIsOurs = claims?.scopeType === COMMUNITY_SCOPE && claims?.scopeId === communityId;

  const fetchAdmins = async () => {
    if (!communityId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await listAdmins({ limit: 100 });
      const scoped = (res.admins ?? []).filter(
        (a) => hasRoleHere(a, communityId) || (listIsOurs && a.roles.length === 0),
      );
      setAdmins(scoped);
    } catch (err) {
      // listAdmins may be unavailable to community admins — degrade gracefully
      // to the manual "look up by ID" + session-created flow rather than blocking.
      setError(graphqlErrorMessage(err, t("rolesAdmins.errors.loadAdmins")));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAdmins();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [communityId]);

  useEffect(() => {
    if (!communityId) return;
    let active = true;
    void (async () => {
      try {
        const res = await getRoleDefinitions("COMMUNITY", communityId);
        if (!active) return;
        // Strict scope isolation: only surface roles belonging to THIS community.
        setRoleDefs(
          (res.roles ?? []).filter(
            (r) => r.scopeType === "COMMUNITY" && r.scopeId === communityId,
          ),
        );
      } catch {
        /* best-effort: custom roles simply won't be offered */
      }
    })();
    return () => {
      active = false;
    };
  }, [communityId]);

  const refreshAdmin = async (adminId: string) => {
    try {
      const res = await getAdminById(adminId);
      if (res.success && res.admin) {
        setAdmins((prev) => upsertAdmin(prev, res.admin as AdminAccount));
      }
    } catch {
      /* best-effort refresh */
    }
  };

  const patchAdmin = (adminId: string, patch: Partial<AdminAccount>) =>
    setAdmins((prev) => prev.map((a) => (a.id === adminId ? { ...a, ...patch } : a)));

  const handleLookup = async () => {
    const id = lookupId.trim();
    if (!id) return;
    setLookingUp(true);
    try {
      const res = await getAdminById(id);
      if (res.success && res.admin) {
        setAdmins((prev) => upsertAdmin(prev, res.admin as AdminAccount));
        setLookupId("");
      } else {
        toast.error(safeServerMessage(res.message, t("rolesAdmins.errors.lookup")));
      }
    } catch (err) {
      toast.error(graphqlErrorMessage(err, t("rolesAdmins.errors.lookup")));
    } finally {
      setLookingUp(false);
    }
  };

  const handleRevoke = async (admin: AdminAccount, assignmentId: string) => {
    setRowBusy(admin.id);
    try {
      const res = await revokeAdminRole(assignmentId);
      if (res.success) {
        toast.success(safeServerMessage(res.message, t("rolesAdmins.admins.roleRevoked")));
        patchAdmin(admin.id, { roles: admin.roles.filter((r) => r.id !== assignmentId) });
        await refreshAdmin(admin.id);
      } else {
        toast.error(safeServerMessage(res.message, t("rolesAdmins.errors.revoke")));
      }
    } catch (err) {
      toast.error(graphqlErrorMessage(err, t("rolesAdmins.errors.revoke")));
    } finally {
      setRowBusy(null);
    }
  };

  const handleActivate = async (admin: AdminAccount) => {
    setRowBusy(admin.id);
    try {
      const res = await updateAdminStatus({ adminId: admin.id, status: "ACTIVE" });
      if (res.success) {
        toast.success(t("rolesAdmins.admins.statusUpdated"));
        patchAdmin(admin.id, { status: "ACTIVE" });
      } else {
        toast.error(safeServerMessage(res.message, t("rolesAdmins.errors.status")));
      }
    } catch (err) {
      toast.error(graphqlErrorMessage(err, t("rolesAdmins.errors.status")));
    } finally {
      setRowBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {t("rolesAdmins.admins.description")}
        </p>
        {canManageAccounts ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            {t("rolesAdmins.admins.create")}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">{t("rolesAdmins.admins.readOnly")}</p>
        )}
      </div>

      {/* Manual lookup by ID — fallback path when no scoped list is available */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative sm:flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={t("rolesAdmins.admins.lookupPlaceholder")}
            className="pl-10"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleLookup();
            }}
          />
        </div>
        <Button
          variant="outline"
          onClick={handleLookup}
          disabled={lookingUp || !lookupId.trim()}
        >
          {lookingUp && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          {t("rolesAdmins.admins.lookup")}
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-destructive text-sm p-3 rounded-lg bg-destructive/10">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          {t("common.loading")}
        </div>
      ) : admins.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <UserCog className="h-10 w-10 text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground max-w-md">
              {t("rolesAdmins.admins.empty")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="rounded-xl border border-border bg-card shadow-card overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("rolesAdmins.admins.columns.admin")}</TableHead>
                <TableHead className="w-40">
                  {t("rolesAdmins.admins.columns.type")}
                </TableHead>
                <TableHead>{t("rolesAdmins.admins.columns.roles")}</TableHead>
                <TableHead className="w-24">
                  {t("rolesAdmins.admins.columns.status")}
                </TableHead>
                <TableHead className="w-28">
                  {t("rolesAdmins.admins.columns.twoStep")}
                </TableHead>
                <TableHead className="w-16" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {admins.map((admin) => {
                const communityRoles = admin.roles.filter(
                  (r) => r.scopeType === "COMMUNITY" && r.scopeId === communityId,
                );
                const isActive = admin.status?.toLowerCase() === "active";
                return (
                  <TableRow key={admin.id} className="group">
                    <TableCell>
                      <div className="flex flex-col min-w-0">
                        {/* Admin/user ids are never displayed. */}
                        <span className="text-sm font-medium text-foreground truncate">
                          {admin.email}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {admin.roles.length > 0 && (
                        <Badge variant="secondary">
                          {isCustomRoleOnly(communityRoles)
                            ? t("rolesAdmins.admins.customRoleType")
                            : roleTypeLabel(admin.adminType)}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {communityRoles.length === 0 ? (
                          <span className="text-xs text-muted-foreground">
                            {t("rolesAdmins.admins.noRoles")}
                          </span>
                        ) : (
                          communityRoles.map((r) => (
                            <Badge
                              key={r.id}
                              variant="outline"
                              className="font-normal gap-1"
                            >
                              {assignmentRoleName(r, roleDefs)}
                              {canManageAccounts && (
                              <button
                                type="button"
                                aria-label={t("rolesAdmins.admins.revoke")}
                                className="ml-0.5 hover:text-destructive disabled:opacity-50"
                                disabled={rowBusy === admin.id}
                                onClick={() => handleRevoke(admin, r.id)}
                              >
                                <X className="h-3 w-3" />
                              </button>
                              )}
                            </Badge>
                          ))
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={isActive ? "default" : "secondary"}>
                        {admin.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {admin.twoFactorMethod ? (
                        <Badge variant={admin.twoFactorMethod === "NONE" ? "secondary" : "outline"}>
                          {admin.twoFactorMethod === "NONE"
                            ? t("rolesAdmins.admins.twoStepOff")
                            : t("rolesAdmins.admins.twoStepOn")}
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {(canManageAccounts || canResetFor(admin)) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-foreground"
                            disabled={rowBusy === admin.id}
                          >
                            {rowBusy === admin.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <MoreHorizontal className="h-4 w-4" />
                            )}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {canResetFor(admin) && (
                            <DropdownMenuItem
                              onClick={() => setResetTarget(admin)}
                              className="text-foreground"
                            >
                              <Shield className="h-4 w-4 mr-2" />
                              {t("rolesAdmins.admins.resetTwoStep")}
                            </DropdownMenuItem>
                          )}
                          {canManageAccounts && (
                          <DropdownMenuItem
                            onClick={() => setAssignTarget(admin)}
                            className="text-foreground"
                          >
                            <Shield className="h-4 w-4 mr-2" />
                            {t("rolesAdmins.admins.assignRole")}
                          </DropdownMenuItem>
                          )}
                          {canManageAccounts && admin.id !== ownId && (
                          <DropdownMenuItem
                            onClick={() => (isActive ? setDeactivateTarget(admin) : void handleActivate(admin))}
                            className="text-foreground"
                          >
                            <UserCog className="h-4 w-4 mr-2" />
                            {isActive
                              ? t("rolesAdmins.admins.deactivate")
                              : t("rolesAdmins.admins.activate")}
                          </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <CreateAdminDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        communityId={communityId}
        roleTypes={roleTypes}
        customRoles={customRoles}
        taken={taken}
        onCreated={(admin) => setAdmins((prev) => upsertAdmin(prev, admin))}
      />

      <DeactivateAdminDialog
        target={deactivateTarget}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
        onDeactivated={(adminId) => patchAdmin(adminId, { status: "SUSPENDED" })}
      />

      <ResetTwoFactorDialog
        target={resetTarget ? { id: resetTarget.id, email: resetTarget.email } : null}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
        onReset={(adminId, method) => {
          patchAdmin(adminId, { twoFactorMethod: method });
          toast.success(t("adminSecurity.reset.done"));
        }}
      />

      <AssignRoleDialog
        admin={assignTarget}
        communityId={communityId}
        roleTypes={roleTypes}
        customRoles={customRoles}
        taken={taken}
        onOpenChange={(open) => {
          if (!open) setAssignTarget(null);
        }}
        onAssigned={(adminId) => refreshAdmin(adminId)}
      />
    </div>
  );
}

// The role pickers encode each choice as "builtin:<roleType>" or
// "custom:<roleDefinitionId>" so a single <Select> can offer both kinds while
// keeping them unambiguous on submit.
const BUILTIN_PREFIX = "builtin:";
const CUSTOM_PREFIX = "custom:";

/**
 * admin-service's admin password rule (`assertAdminPasswordPolicy`): at least
 * 12 characters, no character-class rule. It also refuses passwords found in
 * known breaches — only the server can check that, and its message says so.
 */
export const ADMIN_PASSWORD_MIN_LENGTH = 12;

export function isAdminPasswordLongEnough(password: string): boolean {
  return password.length >= ADMIN_PASSWORD_MIN_LENGTH;
}

/** Picker value of a role assignment. */
const assignmentValue = (r: AdminRoleAssignment) =>
  r.roleDefinitionId ? `${CUSTOM_PREFIX}${r.roleDefinitionId}` : `${BUILTIN_PREFIX}${r.roleType}`;

/** Picker values of the roles `admin` already holds here; the server refuses them a second time. */
function heldRoleValues(admin: AdminAccount | null, scopeId: string): Set<string> {
  return new Set(
    (admin?.roles ?? [])
      .filter((r) => r.scopeType === "COMMUNITY" && r.scopeId === scopeId)
      .map(assignmentValue),
  );
}

/** Built-in roles somebody here already has: the server allows one holder each. */
function takenBuiltInRoles(admins: AdminAccount[], scopeId: string): Set<string> {
  return new Set(
    admins.flatMap((a) => [...heldRoleValues(a, scopeId)]).filter((v) => v.startsWith(BUILTIN_PREFIX)),
  );
}

/** Picker values that can be chosen, built-in roles first. */
function selectableRoles(
  roleTypes: AdminRoleTypeOption[],
  customRoles: RoleDefinition[],
  unavailable: ReadonlySet<string>,
): string[] {
  return [
    ...roleTypes.map((r) => `${BUILTIN_PREFIX}${r.value}`),
    ...customRoles.map((r) => `${CUSTOM_PREFIX}${r.id}`),
  ].filter((v) => !unavailable.has(v));
}

const NONE: ReadonlySet<string> = new Set();

/**
 * The createAdmin input for a picker selection. A custom role sends its
 * `roleDefinitionId` (the new admin then holds only that role; adminType is
 * ignored for role purposes); a built-in type sends exactly what it always did.
 */
export function buildCreateAdminInput(params: {
  email: string;
  password: string;
  selection: string;
  communityId: string;
}): CreateAdminInput {
  const base = {
    email: params.email.trim(),
    password: params.password,
    scopeType: "COMMUNITY",
    scopeId: params.communityId,
  };
  if (params.selection.startsWith(CUSTOM_PREFIX)) {
    return { ...base, adminType: "CUSTOM", roleDefinitionId: params.selection.slice(CUSTOM_PREFIX.length) };
  }
  return { ...base, adminType: params.selection.slice(BUILTIN_PREFIX.length) };
}

/** The two groups of a role picker: built-in roles, then this community's custom roles. */
function RoleOptions({
  roleTypes,
  customRoles,
  taken,
  held = NONE,
}: {
  roleTypes: AdminRoleTypeOption[];
  customRoles: RoleDefinition[];
  /** Built-in roles somebody already holds: shown as such, not selectable. */
  taken: ReadonlySet<string>;
  /** Roles the admin already has: shown, not selectable. */
  held?: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  return (
    <>
      {roleTypes.length > 0 && (
        <SelectGroup>
          <SelectLabel>{t("rolesAdmins.admins.roleGroups.builtIn")}</SelectLabel>
          {roleTypes.map((r) => {
            const value = `${BUILTIN_PREFIX}${r.value}`;
            return (
              <SelectItem key={value} value={value} disabled={taken.has(value) || held.has(value)}>
                {taken.has(value) ? t("rolesAdmins.admins.roleTaken", { role: r.label }) : r.label}
              </SelectItem>
            );
          })}
        </SelectGroup>
      )}
      {customRoles.length > 0 && (
        <SelectGroup>
          <SelectLabel>{t("rolesAdmins.admins.roleGroups.custom")}</SelectLabel>
          {customRoles.map((r) => (
            <SelectItem
              key={`${CUSTOM_PREFIX}${r.id}`}
              value={`${CUSTOM_PREFIX}${r.id}`}
              disabled={held.has(`${CUSTOM_PREFIX}${r.id}`)}
            >
              {r.name}
            </SelectItem>
          ))}
        </SelectGroup>
      )}
    </>
  );
}

interface CreateAdminDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  communityId: string;
  roleTypes: AdminRoleTypeOption[];
  /** This community's custom (non-system) role definitions. */
  customRoles: RoleDefinition[];
  /** Built-in roles somebody here already holds (picker values). */
  taken?: ReadonlySet<string>;
  onCreated: (admin: AdminAccount) => void;
}

export function CreateAdminDialog({
  open,
  onOpenChange,
  communityId,
  roleTypes,
  customRoles,
  taken = NONE,
  onCreated,
}: CreateAdminDialogProps) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // The picked role, else the first one that can be given (roles may load after the dialog opens).
  const [picked, setPicked] = useState("");
  const offered = selectableRoles(roleTypes, customRoles, taken);
  const selection = offered.includes(picked) ? picked : (offered[0] ?? "");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Reset when the dialog opens — only then, so typing is never wiped by a
  // parent re-render (e.g. the custom roles finishing loading).
  useEffect(() => {
    if (!open) return;
    setEmail("");
    setPassword("");
    setPicked("");
    setFormError(null);
  }, [open]);

  const handleSubmit = async () => {
    if (!email.trim()) {
      setFormError(t("rolesAdmins.admins.form.emailRequired"));
      return;
    }
    if (!isAdminPasswordLongEnough(password)) {
      setFormError(t("rolesAdmins.admins.form.passwordRequired", { min: ADMIN_PASSWORD_MIN_LENGTH }));
      return;
    }
    if (!selection) {
      setFormError(t("rolesAdmins.admins.form.typeRequired"));
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      const res = await createAdmin(buildCreateAdminInput({ email, password, selection, communityId }));
      if (res.success && res.admin) {
        toast.success(safeServerMessage(res.message, t("rolesAdmins.admins.form.created")));
        onCreated(res.admin);
        onOpenChange(false);
      } else {
        toast.error(safeServerMessage(res.message, t("rolesAdmins.errors.createAdmin")));
      }
    } catch (err) {
      toast.error(graphqlErrorMessage(err, t("rolesAdmins.errors.createAdmin")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("rolesAdmins.admins.form.title")}</DialogTitle>
          <DialogDescription>
            {t("rolesAdmins.admins.form.subtitle")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="admin-email">
              {t("rolesAdmins.admins.form.email")}
            </Label>
            <Input
              id="admin-email"
              type="email"
              value={email}
              placeholder="admin@example.com"
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="admin-password">
              {t("rolesAdmins.admins.form.password")}
            </Label>
            <Input
              id="admin-password"
              type="password"
              autoComplete="new-password"
              minLength={ADMIN_PASSWORD_MIN_LENGTH}
              value={password}
              placeholder="••••••••••••"
              aria-describedby="admin-password-hint"
              onChange={(e) => setPassword(e.target.value)}
            />
            <p id="admin-password-hint" className="text-xs text-muted-foreground">
              {t("rolesAdmins.admins.form.passwordHint", { min: ADMIN_PASSWORD_MIN_LENGTH })}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="admin-role">{t("rolesAdmins.admins.form.type")}</Label>
            <Select value={selection} onValueChange={setPicked}>
              <SelectTrigger id="admin-role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <RoleOptions roleTypes={roleTypes} customRoles={customRoles} taken={taken} />
              </SelectContent>
            </Select>
            {customRoles.length === 0 && (
              <p className="text-xs text-muted-foreground">
                {t("rolesAdmins.admins.form.noCustomRoles")}
              </p>
            )}
          </div>

          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={saving || !selection}
          >
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t("rolesAdmins.admins.form.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface AssignRoleDialogProps {
  admin: AdminAccount | null;
  communityId: string;
  roleTypes: AdminRoleTypeOption[];
  customRoles: RoleDefinition[];
  /** Built-in roles somebody here already holds (picker values). */
  taken?: ReadonlySet<string>;
  onOpenChange: (open: boolean) => void;
  onAssigned: (adminId: string) => void;
}

export function AssignRoleDialog({
  admin,
  communityId,
  roleTypes,
  customRoles,
  taken = NONE,
  onOpenChange,
  onAssigned,
}: AssignRoleDialogProps) {
  const { t } = useTranslation();
  const held = heldRoleValues(admin, communityId);
  const offered = selectableRoles(roleTypes, customRoles, new Set([...held, ...taken]));
  // The picked value, else the first role that can be given to this admin.
  const [picked, setPicked] = useState("");
  const selection = offered.includes(picked) ? picked : (offered[0] ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPicked("");
  }, [admin]);

  const handleSubmit = async () => {
    if (!admin || !selection) return;
    setSaving(true);
    try {
      // Send EITHER a built-in roleType OR a custom roleDefinitionId — never both.
      const base = {
        adminId: admin.id,
        scopeType: "COMMUNITY",
        scopeId: communityId,
      };
      const input = selection.startsWith(CUSTOM_PREFIX)
        ? { ...base, roleDefinitionId: selection.slice(CUSTOM_PREFIX.length) }
        : { ...base, roleType: selection.slice(BUILTIN_PREFIX.length) };
      const res = await assignAdminRole(input);
      if (res.success) {
        toast.success(safeServerMessage(res.message, t("rolesAdmins.admins.roleAssigned")));
        onAssigned(admin.id);
        onOpenChange(false);
      } else {
        toast.error(safeServerMessage(res.message, t("rolesAdmins.errors.assign")));
      }
    } catch (err) {
      toast.error(graphqlErrorMessage(err, t("rolesAdmins.errors.assign")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!admin} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("rolesAdmins.admins.assignForm.title")}</DialogTitle>
          <DialogDescription>
            {admin?.email
              ? t("rolesAdmins.admins.assignForm.subtitle", { email: admin.email })
              : t("rolesAdmins.admins.assignForm.title")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 py-2">
          <Label>{t("rolesAdmins.admins.assignForm.role")}</Label>
          <Select value={selection} onValueChange={setPicked}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <RoleOptions roleTypes={roleTypes} customRoles={customRoles} taken={taken} held={held} />
            </SelectContent>
          </Select>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={saving || !selection}
          >
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t("rolesAdmins.admins.assignForm.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
