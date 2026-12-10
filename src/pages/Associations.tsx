import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "@/stores/authStore";
import { useToast } from "@/hooks/use-toast";
import {
  AlertCircle,
  Building2,
  Eye,
  Link2,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Unlink2,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { JoinPolicyBanner } from "@/components/JoinPolicyBanner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card, CardContent } from "@/components/ui/card";
import {
  approveAssociationMembership,
  createAssociation,
  getAssociation,
  getAssociationMembers,
  getAssociationStats,
  getPendingMembershipRequests,
  inviteAssociationMember,
  linkAssociation,
  listAssociationTypes,
  rejectAssociationMembership,
  removeAssociationMember,
  searchAssociations,
  unlinkAssociation,
  updateAssociation,
} from "@/services/graphql/associations";
import type {
  AssociationDetail,
  AssociationJoinPolicy,
  AssociationMember,
  AssociationPendingRequest,
  AssociationStats,
  AssociationTypeDefinition,
  AssociationVisibility,
} from "@/services/graphql/associations";
import { getCommunity, getCommunityAssociations } from "@/services/graphql/community";
import { AssociationLinkRequests } from "@/pages/associations/AssociationLinkRequests";
import { useMemberLabels } from "@/hooks/useMemberLabels";
import { userLabel } from "@/lib/userLabel";
import { PersonPicker } from "@/components/pickers/PersonPicker";
import { inviteOutcome } from "@/lib/inviteOutcome";
import type { PersonSearchResult } from "@/services/peopleSearchService";
import { graphqlErrorMessage } from "@/lib/graphqlErrors";

// Selectable access policies (PAID is managed where price can be set, not here).
const JOIN_POLICIES: AssociationJoinPolicy[] = ["OPEN", "APPROVAL", "INVITE_ONLY"];
const JOIN_POLICY_LABELS: Record<AssociationJoinPolicy, string> = {
  OPEN: "Open — anyone can join",
  APPROVAL: "Approval required — admin approves each request",
  INVITE_ONLY: "Invite only — join by invitation",
  PAID: "Paid — payment required to join",
};
const VISIBILITY_OPTIONS: AssociationVisibility[] = ["PUBLIC", "PRIVATE"];

interface AssociationFormState {
  name: string;
  description: string;
  associationTypeId: string;
  joinPolicy: AssociationJoinPolicy;
  visibility: AssociationVisibility;
  adminEmail: string;
  adminPassword: string;
}

const initialCreateForm: AssociationFormState = {
  name: "",
  description: "",
  associationTypeId: "",
  joinPolicy: "OPEN",
  visibility: "PUBLIC",
  adminEmail: "",
  adminPassword: "",
};

const initialEditForm = {
  name: "",
  description: "",
  joinPolicy: "OPEN" as AssociationJoinPolicy,
  visibility: "PUBLIC" as AssociationVisibility,
};

function normalizeVisibility(value?: string): AssociationVisibility {
  return (value ?? "PUBLIC").toUpperCase() === "PRIVATE" ? "PRIVATE" : "PUBLIC";
}

const KNOWN_JOIN_POLICIES: readonly AssociationJoinPolicy[] = ["OPEN", "APPROVAL", "INVITE_ONLY", "PAID"];

/** A list row's join policy, or null (shown as "—") when it is missing or unrecognised. */
function toJoinPolicy(value?: string | null): AssociationJoinPolicy | null {
  const v = (value ?? "").trim().toUpperCase();
  return (KNOWN_JOIN_POLICIES as readonly string[]).includes(v) ? (v as AssociationJoinPolicy) : null;
}

function getInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/**
 * A row of the associations table. The community's linked-association list
 * comes from one list query; its join policy and creation date are nullable
 * here so a row the server sent without them shows "—" rather than a guess.
 */
type AssociationRow = Omit<AssociationDetail, "joinPolicy" | "createdAt"> & {
  joinPolicy: AssociationJoinPolicy | null;
  createdAt: string | null;
};

const DETAIL_MEMBERS_PAGE_SIZE = 20;
const DETAIL_PENDING_PAGE_SIZE = 20;

export default function Associations() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const admin = useAuthStore((state) => state.admin);
  const scopeId = admin?.scopeId ?? "";
  const scopeType = admin?.scopeType ?? null;

  const [associations, setAssociations] = useState<AssociationRow[]>([]);
  const [associationTypes, setAssociationTypes] = useState<AssociationTypeDefinition[]>([]);
  const [currentCommunityName, setCurrentCommunityName] = useState<string>("your community");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);

  const [createForm, setCreateForm] = useState<AssociationFormState>(initialCreateForm);
  const [editForm, setEditForm] = useState(initialEditForm);

  const [selectedAssociationId, setSelectedAssociationId] = useState<string | null>(null);
  const [selectedAssociation, setSelectedAssociation] = useState<AssociationRow | null>(null);
  const [detailStats, setDetailStats] = useState<AssociationStats | null>(null);
  const [detailMembers, setDetailMembers] = useState<AssociationMember[]>([]);
  const [detailPending, setDetailPending] = useState<AssociationPendingRequest[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  // Pagination for the association-detail member + pending lists (rosters cap at 200/page).
  const [membersPage, setMembersPage] = useState(1);
  const [membersHasMore, setMembersHasMore] = useState(false);
  const [loadingMoreMembers, setLoadingMoreMembers] = useState(false);
  const [pendingOffset, setPendingOffset] = useState(0);
  const [pendingHasMore, setPendingHasMore] = useState(false);
  const [loadingMorePending, setLoadingMorePending] = useState(false);
  const [invitee, setInvitee] = useState<PersonSearchResult | null>(null);
  const [inviting, setInviting] = useState(false);
  // Linked-association members arrive as bare user ids — resolve them against
  // that association's membership; ids are never displayed.
  const detailMemberLabels = useMemberLabels(
    detailMembers.map((m) => m.userId),
    { id: selectedAssociationId, entityType: "ASSOCIATION" },
  );

  const [linkSearch, setLinkSearch] = useState("");
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkResults, setLinkResults] = useState<AssociationDetail[]>([]);

  const canCreate = scopeType === "COMMUNITY" || scopeType === "PLATFORM";
  const canLinkCommunity = scopeType === "COMMUNITY" && Boolean(scopeId);

  const fetchAssociations = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      if (scopeType === "ASSOCIATION" && scopeId) {
        const detail = await getAssociation(scopeId);
        setAssociations([detail]);
      } else if (scopeType === "COMMUNITY" && scopeId) {
        // One list query for every linked association (no per-association fetch);
        // the detail view loads the full record when an association is opened.
        const [community, linkedAssociations] = await Promise.all([
          getCommunity(scopeId).catch(() => null),
          getCommunityAssociations(scopeId),
        ]);

        if (community?.name) {
          setCurrentCommunityName(community.name);
        }

        setAssociations(
          linkedAssociations.map(
            (association): AssociationRow => ({
              id: association.id,
              name: association.name,
              description: association.description ?? null,
              joinPolicy: toJoinPolicy(association.joinPolicy),
              visibility: normalizeVisibility(association.visibility),
              defaultGroupId: "",
              memberCount: association.memberCount ?? 0,
              avatarUrl: association.avatarUrl ?? null,
              createdAt: association.createdAt || null,
              updatedAt: association.updatedAt ?? null,
            }),
          ),
        );
      } else if (scopeType === "PLATFORM") {
        const results = await searchAssociations({ page: 1, limit: 50 });
        const detailedAssociations = await Promise.all(
          results.associations.map((association) => getAssociation(association.id)),
        );
        setAssociations(detailedAssociations);
      } else {
        setAssociations([]);
      }
    } catch (err) {
      setError(graphqlErrorMessage(err, "Failed to load associations"));
    } finally {
      setLoading(false);
    }
  }, [scopeId, scopeType]);

  const fetchAssociationTypes = useCallback(async () => {
    try {
      const types = await listAssociationTypes();
      setAssociationTypes(types);
      setCreateForm((prev) => ({
        ...prev,
        associationTypeId: prev.associationTypeId || types[0]?.id || "",
      }));
    } catch {
      setAssociationTypes([]);
    }
  }, []);

  useEffect(() => {
    void Promise.all([fetchAssociations(), fetchAssociationTypes()]);
  }, [fetchAssociations, fetchAssociationTypes]);

  const loadAssociationDetail = useCallback(async (associationId: string) => {
    setDetailLoading(true);
    try {
      const [detail, stats, members, pending] = await Promise.all([
        getAssociation(associationId),
        getAssociationStats(associationId).catch(() => null),
        getAssociationMembers(associationId, 1, DETAIL_MEMBERS_PAGE_SIZE, "ACTIVE").catch(
          () => ({ members: [], total: 0, page: 1, hasMore: false }),
        ),
        getPendingMembershipRequests(
          associationId,
          "ASSOCIATION",
          DETAIL_PENDING_PAGE_SIZE,
          0,
        ).catch(() => ({ requests: [], total: 0, hasMore: false })),
      ]);

      setSelectedAssociationId(associationId);
      setSelectedAssociation(detail);
      setInvitee(null);
      setDetailStats(stats);
      setDetailMembers(members.members);
      setDetailPending(pending.requests);
      setMembersPage(1);
      setMembersHasMore(
        members.hasMore ?? members.members.length === DETAIL_MEMBERS_PAGE_SIZE,
      );
      setPendingOffset(pending.requests.length);
      setPendingHasMore(
        pending.hasMore ?? pending.requests.length === DETAIL_PENDING_PAGE_SIZE,
      );
      setEditForm({
        name: detail.name,
        description: detail.description ?? "",
        joinPolicy: detail.joinPolicy,
        visibility: detail.visibility,
      });
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to load association details"),
        variant: "destructive",
      });
    } finally {
      setDetailLoading(false);
    }
  }, [toast]);

  const loadMoreMembers = useCallback(async () => {
    if (!selectedAssociationId || loadingMoreMembers) return;
    setLoadingMoreMembers(true);
    try {
      const nextPage = membersPage + 1;
      const res = await getAssociationMembers(
        selectedAssociationId,
        nextPage,
        DETAIL_MEMBERS_PAGE_SIZE,
        "ACTIVE",
      );
      setDetailMembers((prev) => {
        const seen = new Set(prev.map((m) => m.userId));
        return [...prev, ...res.members.filter((m) => !seen.has(m.userId))];
      });
      setMembersPage(nextPage);
      setMembersHasMore(res.hasMore ?? res.members.length === DETAIL_MEMBERS_PAGE_SIZE);
    } catch {
      // non-fatal
    } finally {
      setLoadingMoreMembers(false);
    }
  }, [selectedAssociationId, membersPage, loadingMoreMembers]);

  const loadMorePending = useCallback(async () => {
    if (!selectedAssociationId || loadingMorePending) return;
    setLoadingMorePending(true);
    try {
      const res = await getPendingMembershipRequests(
        selectedAssociationId,
        "ASSOCIATION",
        DETAIL_PENDING_PAGE_SIZE,
        pendingOffset,
      );
      setDetailPending((prev) => {
        const seen = new Set(prev.map((r) => r.userId));
        return [...prev, ...res.requests.filter((r) => !seen.has(r.userId))];
      });
      setPendingOffset((prev) => prev + res.requests.length);
      setPendingHasMore(res.hasMore ?? res.requests.length === DETAIL_PENDING_PAGE_SIZE);
    } catch {
      // non-fatal
    } finally {
      setLoadingMorePending(false);
    }
  }, [selectedAssociationId, pendingOffset, loadingMorePending]);

  const filteredAssociations = useMemo(() => {
    if (!searchQuery.trim()) return associations;
    const query = searchQuery.toLowerCase();
    return associations.filter((association) =>
      association.name.toLowerCase().includes(query) ||
      (association.description ?? "").toLowerCase().includes(query) ||
      (association.joinPolicy ?? "").toLowerCase().includes(query),
    );
  }, [associations, searchQuery]);

  const resetCreateForm = () => {
    setCreateForm({
      ...initialCreateForm,
      associationTypeId: associationTypes[0]?.id ?? "",
    });
  };

  const handleCreate = async () => {
    if (!createForm.name.trim() || !createForm.associationTypeId) {
      toast({
        title: "Validation",
        description: "Name and association type are required.",
        variant: "destructive",
      });
      return;
    }

    if ((createForm.adminEmail && !createForm.adminPassword) || (!createForm.adminEmail && createForm.adminPassword)) {
      toast({
        title: "Validation",
        description: "Association admin email and password must both be provided.",
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      const created = await createAssociation({
        name: createForm.name.trim(),
        description: createForm.description.trim() || undefined,
        associationTypeId: createForm.associationTypeId,
        joinPolicy: createForm.joinPolicy,
        visibility: createForm.visibility,
        communityIds: canLinkCommunity ? [scopeId] : undefined,
        associationAdmins: createForm.adminEmail
          ? [{ email: createForm.adminEmail.trim(), password: createForm.adminPassword }]
          : undefined,
      });

      toast({
        title: "Association created",
        description: created.defaultGroupId ? "Its default group was created." : undefined,
      });
      setCreateOpen(false);
      resetCreateForm();
      await fetchAssociations();
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to create association"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!selectedAssociationId) return;

    setSubmitting(true);
    try {
      await updateAssociation({
        id: selectedAssociationId,
        name: editForm.name.trim() || undefined,
        description: editForm.description.trim() || undefined,
        // A paid association can't have its price set here, so don't overwrite its
        // policy — that would silently drop paid status. PAID isn't selectable anyway.
        joinPolicy: editForm.joinPolicy === "PAID" ? undefined : editForm.joinPolicy,
        visibility: editForm.visibility,
      });

      toast({ title: "Association updated", description: "Changes saved successfully." });
      setEditOpen(false);
      await fetchAssociations();
      await loadAssociationDetail(selectedAssociationId);
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to update association"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSearchLinkableAssociations = async () => {
    setLinkLoading(true);
    try {
      const results = await searchAssociations({
        query: linkSearch.trim() || undefined,
        page: 1,
        limit: 20,
      });

      const existingIds = new Set(associations.map((association) => association.id));
      const details = await Promise.all(
        results.associations
          .filter((association) => !existingIds.has(association.id))
          .map((association) => getAssociation(association.id)),
      );
      setLinkResults(details);
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to search associations"),
        variant: "destructive",
      });
    } finally {
      setLinkLoading(false);
    }
  };

  const handleLinkAssociation = async (associationId: string) => {
    if (!scopeId) return;
    setSubmitting(true);
    try {
      await linkAssociation({ associationId, communityId: scopeId });
      toast({ title: "Linked", description: `Association linked to ${currentCommunityName}.` });
      await fetchAssociations();
      await handleSearchLinkableAssociations();
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to link association"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlinkAssociation = async () => {
    if (!scopeId || !selectedAssociationId) return;
    setSubmitting(true);
    try {
      await unlinkAssociation({ associationId: selectedAssociationId, communityId: scopeId });
      toast({ title: "Unlinked", description: "Association unlinked from your community." });
      setUnlinkOpen(false);
      setDetailOpen(false);
      setSelectedAssociation(null);
      await fetchAssociations();
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to unlink association"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveRequest = async (userId: string) => {
    if (!selectedAssociationId) return;
    try {
      await approveAssociationMembership({
        entityId: selectedAssociationId,
        entityType: "ASSOCIATION",
        userId,
      });
      toast({ title: "Approved", description: "Membership request approved." });
      await loadAssociationDetail(selectedAssociationId);
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to approve membership"),
        variant: "destructive",
      });
    }
  };

  const handleRejectRequest = async (userId: string) => {
    if (!selectedAssociationId) return;
    try {
      await rejectAssociationMembership({
        entityId: selectedAssociationId,
        entityType: "ASSOCIATION",
        userId,
        reason: "Declined by admin",
      });
      toast({ title: "Rejected", description: "Membership request rejected." });
      await loadAssociationDetail(selectedAssociationId);
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to reject membership"),
        variant: "destructive",
      });
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!selectedAssociationId) return;
    try {
      await removeAssociationMember({
        entityId: selectedAssociationId,
        entityType: "ASSOCIATION",
        userId,
        reason: "Removed by admin from association panel",
      });
      toast({ title: "Removed", description: "Member removed from the association." });
      await loadAssociationDetail(selectedAssociationId);
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to remove member"),
        variant: "destructive",
      });
    }
  };

  const handleInviteMember = async () => {
    if (!selectedAssociationId || !invitee || inviting) return;
    const name = userLabel(
      { name: invitee.displayName, username: invitee.username },
      t("common.unknownUser"),
    );
    setInviting(true);
    try {
      const result = await inviteAssociationMember({
        entityId: selectedAssociationId,
        entityType: "ASSOCIATION",
        userId: invitee.id,
      });
      // "Already a member" / "already asked to join" come back as normal replies.
      const outcome = inviteOutcome(result?.status);
      toast({
        title: t(`associations.invite.${outcome}Title`),
        description: t(`associations.invite.${outcome}Desc`, { name }),
      });
      setInvitee(null);
    } catch (err) {
      toast({
        title: t("associations.invite.failed"),
        description: graphqlErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setInviting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-foreground">Associations</h1>
          <p className="text-muted-foreground">
            {scopeType === "ASSOCIATION"
              ? "Manage the association scoped to your admin account."
              : `Manage associations linked to ${currentCommunityName}.`}
          </p>
        </div>
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2">
          {canLinkCommunity && (
            <Button variant="outline" onClick={() => setLinkOpen(true)}>
              <Link2 className="mr-2 h-4 w-4" />
              Link Existing
            </Button>
          )}
          {canCreate && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Create Association
            </Button>
          )}
        </div>
      </div>

      {canLinkCommunity && (
        <AssociationLinkRequests communityId={scopeId} onLinked={fetchAssociations} />
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="relative sm:max-w-md sm:flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-10"
            placeholder="Search associations..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="mr-2 h-6 w-6 animate-spin" />
          Loading associations…
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 py-4 text-destructive">
          <AlertCircle className="h-5 w-5" />
          <span>{error}</span>
          <Button variant="ghost" size="sm" onClick={() => void fetchAssociations()}>
            Retry
          </Button>
        </div>
      )}

      {!loading && !error && (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Visibility</TableHead>
                <TableHead>Join Policy</TableHead>
                <TableHead>Members</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="w-16"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredAssociations.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-12 text-center text-muted-foreground">
                    No associations found.
                  </TableCell>
                </TableRow>
              )}
              {filteredAssociations.map((association) => (
                <TableRow key={association.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar className="h-10 w-10">
                        <AvatarImage src={association.avatarUrl ?? undefined} />
                        <AvatarFallback className="bg-primary/10 text-primary">
                          {getInitials(association.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div>
                        <p className="font-medium text-foreground">{association.name}</p>
                        <p className="line-clamp-1 max-w-[320px] text-xs text-muted-foreground">
                          {association.description ?? "No description"}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{association.visibility}</Badge>
                  </TableCell>
                  <TableCell>
                    {association.joinPolicy ? (
                      <Badge variant="secondary">{association.joinPolicy}</Badge>
                    ) : (
                      <span className="text-sm text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Users className="h-4 w-4" />
                      <span>{association.memberCount}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {association.createdAt ? new Date(association.createdAt).toLocaleDateString() : "—"}
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => {
                            void loadAssociationDetail(association.id);
                            setDetailOpen(true);
                          }}
                        >
                          <Eye className="mr-2 h-4 w-4" />View Details
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            void loadAssociationDetail(association.id);
                            setEditOpen(true);
                          }}
                        >
                          <Pencil className="mr-2 h-4 w-4" />Edit
                        </DropdownMenuItem>
                        {canLinkCommunity && (
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => {
                              setSelectedAssociationId(association.id);
                              setSelectedAssociation(association);
                              setUnlinkOpen(true);
                            }}
                          >
                            <Unlink2 className="mr-2 h-4 w-4" />Unlink from Community
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>Create Association</DialogTitle>
            <DialogDescription>
              Community admins can create associations in their scope and optionally seed an association admin account.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
            <div className="space-y-2">
              <Label>Name *</Label>
              <Input
                value={createForm.name}
                onChange={(e) => setCreateForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Ghana Engineers Network"
              />
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea
                rows={4}
                value={createForm.description}
                onChange={(e) => setCreateForm((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Describe the association..."
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Association Type *</Label>
                <Select
                  value={createForm.associationTypeId}
                  onValueChange={(value) => setCreateForm((prev) => ({ ...prev, associationTypeId: value }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {associationTypes.map((type) => (
                      <SelectItem key={type.id} value={type.id}>
                        {type.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Visibility</Label>
                <Select
                  value={createForm.visibility}
                  onValueChange={(value) => setCreateForm((prev) => ({ ...prev, visibility: value as AssociationVisibility }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VISIBILITY_OPTIONS.map((visibility) => (
                      <SelectItem key={visibility} value={visibility}>
                        {visibility}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Join Policy</Label>
              <Select
                value={createForm.joinPolicy}
                onValueChange={(value) => setCreateForm((prev) => ({ ...prev, joinPolicy: value as AssociationJoinPolicy }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {JOIN_POLICIES.map((policy) => (
                    <SelectItem key={policy} value={policy}>{JOIN_POLICY_LABELS[policy]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Card>
              <CardContent className="space-y-4 pt-6">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <UserPlus className="h-4 w-4" />
                  Optional Association Admin Account
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Admin Email</Label>
                    <Input
                      type="email"
                      value={createForm.adminEmail}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, adminEmail: e.target.value }))}
                      placeholder="assoc.admin@example.com"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Admin Password</Label>
                    <Input
                      type="password"
                      value={createForm.adminPassword}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, adminPassword: e.target.value }))}
                      placeholder="SecurePass123!"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create Association
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-[620px]">
          <DialogHeader>
            <DialogTitle>Edit Association</DialogTitle>
            <DialogDescription>Update the association details in your current scope.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input
                value={editForm.name}
                onChange={(e) => setEditForm((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea
                rows={4}
                value={editForm.description}
                onChange={(e) => setEditForm((prev) => ({ ...prev, description: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Join Policy</Label>
                <Select
                  value={editForm.joinPolicy}
                  onValueChange={(value) => setEditForm((prev) => ({ ...prev, joinPolicy: value as AssociationJoinPolicy }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {JOIN_POLICIES.map((policy) => (
                      <SelectItem key={policy} value={policy}>{JOIN_POLICY_LABELS[policy]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Visibility</Label>
                <Select
                  value={editForm.visibility}
                  onValueChange={(value) => setEditForm((prev) => ({ ...prev, visibility: value as AssociationVisibility }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VISIBILITY_OPTIONS.map((visibility) => (
                      <SelectItem key={visibility} value={visibility}>
                        {visibility}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={handleSaveEdit} disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-[820px] max-h-[85vh] overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              <Avatar className="h-12 w-12">
                <AvatarImage src={selectedAssociation?.avatarUrl ?? undefined} />
                <AvatarFallback className="bg-primary/10 text-primary">
                  {selectedAssociation ? getInitials(selectedAssociation.name) : "AS"}
                </AvatarFallback>
              </Avatar>
              <div>
                <div>{selectedAssociation?.name ?? "Association"}</div>
                <div className="text-sm font-normal text-muted-foreground">
                  {selectedAssociation?.defaultGroupId
                    ? "Has a default group"
                    : "Association details"}
                </div>
              </div>
            </DialogTitle>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="mr-2 h-6 w-6 animate-spin" />
              Loading association details…
            </div>
          ) : (
            <Tabs defaultValue="overview" className="flex flex-col gap-4">
              <TabsList className="grid h-auto grid-cols-2 sm:grid-cols-4">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="members">Members</TabsTrigger>
                <TabsTrigger value="requests">Pending Requests</TabsTrigger>
                <TabsTrigger value="community">Community Link</TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <Card><CardContent className="pt-6"><p className="text-2xl font-bold">{detailStats?.totalMembers ?? selectedAssociation?.memberCount ?? 0}</p><p className="text-sm text-muted-foreground">Total Members</p></CardContent></Card>
                  <Card><CardContent className="pt-6"><p className="text-2xl font-bold">{detailStats?.activeMembers ?? detailMembers.length}</p><p className="text-sm text-muted-foreground">Active Members</p></CardContent></Card>
                  <Card><CardContent className="pt-6"><p className="text-2xl font-bold">{detailStats?.pendingRequests ?? detailPending.length}</p><p className="text-sm text-muted-foreground">Pending Requests</p></CardContent></Card>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-muted-foreground">Join Policy</Label>
                    <p className="font-medium">{selectedAssociation?.joinPolicy ?? "—"}</p>
                  </div>
                  <div>
                    <Label className="text-muted-foreground">Visibility</Label>
                    <p className="font-medium">{selectedAssociation?.visibility ?? "—"}</p>
                  </div>
                </div>
                <div>
                  <Label className="text-muted-foreground">Description</Label>
                  <p className="mt-1 whitespace-pre-line text-sm text-foreground">
                    {selectedAssociation?.description || "No description"}
                  </p>
                </div>
                <div>
                  <Label className="text-muted-foreground">Created</Label>
                  <p className="font-medium">
                    {selectedAssociation?.createdAt ? new Date(selectedAssociation.createdAt).toLocaleString() : "—"}
                  </p>
                </div>
              </TabsContent>

              <TabsContent value="members" className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                  <PersonPicker
                    className="flex-1"
                    label={t("associations.invite.label")}
                    value={invitee}
                    onChange={setInvitee}
                    disabled={inviting}
                  />
                  <Button
                    className="sm:mt-6"
                    onClick={() => void handleInviteMember()}
                    disabled={!invitee || inviting}
                  >
                    {inviting ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />
                    )}
                    {t("associations.invite.button")}
                  </Button>
                </div>
                <div className="rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Member</TableHead>
                        <TableHead>Role</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Joined</TableHead>
                        <TableHead className="w-20"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detailMembers.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                            No active members found.
                          </TableCell>
                        </TableRow>
                      )}
                      {detailMembers.map((member) => (
                        <TableRow key={member.userId}>
                          <TableCell className="font-medium">
                            {detailMemberLabels.get(member.userId) ?? t("common.unknownUser")}
                          </TableCell>
                          <TableCell>{member.role}</TableCell>
                          <TableCell><Badge variant="outline">{member.status}</Badge></TableCell>
                          <TableCell>{member.joinedAt ? new Date(member.joinedAt).toLocaleDateString() : "—"}</TableCell>
                          <TableCell>
                            <Button variant="ghost" size="sm" onClick={() => void handleRemoveMember(member.userId)}>
                              Remove
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {membersHasMore && (
                  <div className="flex justify-center">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={loadingMoreMembers}
                      onClick={() => void loadMoreMembers()}
                    >
                      {loadingMoreMembers && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {t("common.loadMore")}
                    </Button>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="requests" className="space-y-4">
                {selectedAssociation?.joinPolicy && (
                  <JoinPolicyBanner
                    joinPolicy={selectedAssociation.joinPolicy}
                    entityLabel="association"
                  />
                )}
                {detailPending.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
                    No pending membership requests.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {detailPending.map((request) => (
                      <div key={request.userId} className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="font-medium text-foreground">
                            {userLabel(
                              { name: request.displayName?.trim() || request.fullName?.trim() },
                              t("common.unknownUser"),
                            )}
                          </p>
                          {request.email && (
                            <p className="text-sm text-muted-foreground">{request.email}</p>
                          )}
                          <p className="text-sm text-muted-foreground">
                            Requested {new Date(request.requestedAt).toLocaleString()}
                          </p>
                          {request.message && (
                            <p className="mt-1 text-sm text-muted-foreground">{request.message}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Button variant="outline" onClick={() => void handleRejectRequest(request.userId)}>
                            Reject
                          </Button>
                          <Button onClick={() => void handleApproveRequest(request.userId)}>
                            Approve
                          </Button>
                        </div>
                      </div>
                    ))}
                    {pendingHasMore && (
                      <div className="flex justify-center">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={loadingMorePending}
                          onClick={() => void loadMorePending()}
                        >
                          {loadingMorePending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          {t("common.loadMore")}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="community" className="space-y-4">
                <div className="rounded-lg border p-4">
                  <div className="flex items-start gap-3">
                    <Building2 className="mt-0.5 h-5 w-5 text-muted-foreground" />
                    <div className="flex-1">
                      <p className="font-medium text-foreground">{currentCommunityName}</p>
                      <p className="text-sm text-muted-foreground">
                        {canLinkCommunity
                          ? "This association is currently linked to your community scope."
                          : "Community linking is only available for community-scoped admins."}
                      </p>
                    </div>
                  </div>
                </div>
                {canLinkCommunity && (
                  <Button
                    variant="destructive"
                    onClick={() => setUnlinkOpen(true)}
                    disabled={!selectedAssociationId}
                  >
                    <Unlink2 className="mr-2 h-4 w-4" />
                    Unlink from Community
                  </Button>
                )}
              </TabsContent>
            </Tabs>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>Close</Button>
            <Button onClick={() => setEditOpen(true)} disabled={!selectedAssociationId}>Edit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent className="sm:max-w-[700px]">
          <DialogHeader>
            <DialogTitle>Link Existing Association</DialogTitle>
            <DialogDescription>
              Search platform associations and link one to {currentCommunityName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex gap-2">
              <Input
                placeholder="Search associations..."
                value={linkSearch}
                onChange={(e) => setLinkSearch(e.target.value)}
              />
              <Button variant="outline" onClick={() => void handleSearchLinkableAssociations()} disabled={linkLoading}>
                {linkLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Search
              </Button>
            </div>
            <div className="max-h-[50vh] space-y-3 overflow-y-auto">
              {linkResults.length === 0 && !linkLoading && (
                <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
                  No linkable associations found.
                </div>
              )}
              {linkResults.map((association) => (
                <div key={association.id} className="flex items-center justify-between gap-3 rounded-lg border p-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar>
                      <AvatarImage src={association.avatarUrl ?? undefined} />
                      <AvatarFallback>{getInitials(association.name)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="font-medium break-words">{association.name}</p>
                      <p className="text-sm text-muted-foreground break-words">{association.description ?? "No description"}</p>
                    </div>
                  </div>
                  <Button onClick={() => void handleLinkAssociation(association.id)} disabled={submitting}>
                    <Link2 className="mr-2 h-4 w-4" />
                    Link
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={unlinkOpen} onOpenChange={setUnlinkOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unlink Association</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to unlink {selectedAssociation?.name ?? "this association"} from {currentCommunityName}?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleUnlinkAssociation()} disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Unlink
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
