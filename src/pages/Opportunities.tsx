import { useState, useEffect, useCallback } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Plus, Search, MoreHorizontal, Eye, Edit, Trash2, X,
  Download, Users, Loader2, AlertCircle, Send, CheckCircle, XCircle, MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { useAuthStore } from "@/stores/authStore";
import {
  listOpportunities,
  createOpportunity,
  updateOpportunity,
  deleteOpportunity,
  publishOpportunity,
  draftOpportunity,
  closeOpportunity,
  getApplications,
  acceptApplication,
  rejectApplication,
  reviewApplication,
} from "@/services/graphql/opportunities";
import { mapOpportunityTextFields } from "@/lib/opportunityInput";
import { saveOpportunityEdit, toDateInputValue } from "@/lib/opportunityEdit";
import type {
  OpportunityType,
  ApplicationType,
  OpportunityTypeEnum,
  OpportunityStatusEnum,
  OpportunityCategoryEnum,
  VisibilityEnum,
  ApplicationMethodEnum,
  ApplicationStatusEnum,
} from "@/services/graphql/opportunities";
import {
  OPPORTUNITY_CATEGORIES,
  getSubCategoryOptions,
  getSubCategorySelectOptions,
  defaultCategoryForType,
} from "@/lib/opportunityTaxonomy";
import { useMemberLabels } from "@/hooks/useMemberLabels";
import { graphqlErrorMessage } from "@/lib/graphqlErrors";

// Map API type enum → UI label
const TYPE_LABELS: Record<OpportunityTypeEnum, string> = {
  EMPLOYMENT:  "Employment",
  INTERNSHIP:  "Internship",
  SCHOLARSHIP: "Scholarship",
  INVESTMENT:  "Investment",
  FELLOWSHIP:  "Fellowship",
  INITIATIVE:  "Initiative",
  GRANT:       "Grant",
  PROGRAM:     "Program",
  VOLUNTEER:   "Volunteer",
  CONTRACT:    "Contract",
};

const typeColors: Record<string, string> = {
  EMPLOYMENT:  "bg-blue-500/10 text-blue-400",
  INTERNSHIP:  "bg-blue-500/10 text-blue-400",
  CONTRACT:    "bg-blue-500/10 text-blue-400",
  VOLUNTEER:   "bg-green-500/10 text-green-400",
  SCHOLARSHIP: "bg-purple-500/10 text-purple-400",
  FELLOWSHIP:  "bg-purple-500/10 text-purple-400",
  GRANT:       "bg-primary/10 text-primary",
  INVESTMENT:  "bg-primary/10 text-primary",
  INITIATIVE:  "bg-secondary text-secondary-foreground",
  PROGRAM:     "bg-secondary text-secondary-foreground",
};

const statusColors: Record<OpportunityStatusEnum, string> = {
  PUBLISHED: "bg-success/10 text-success",
  DRAFT:     "bg-muted text-muted-foreground",
  CLOSED:    "bg-secondary text-secondary-foreground",
  ARCHIVED:  "bg-secondary text-secondary-foreground",
};

const applicationStatusColors: Record<ApplicationStatusEnum, string> = {
  PENDING:   "bg-yellow-500/10 text-yellow-400",
  REVIEWING: "bg-blue-500/10 text-blue-400",
  ACCEPTED:  "bg-success/10 text-success",
  REJECTED:  "bg-destructive/10 text-destructive",
  WITHDRAWN: "bg-muted text-muted-foreground",
};

interface CreateForm {
  title: string;
  description: string;
  type: OpportunityTypeEnum;
  category: OpportunityCategoryEnum;
  subCategory: string;
  visibility: VisibilityEnum;
  applicationMethod: ApplicationMethodEnum;
  externalLink: string;
  applicationEmail: string;
  deadline: string;
  skills: string;
  requirements: string;
  responsibilities: string;
}

const initialCreateForm: CreateForm = {
  title: "",
  description: "",
  type: "EMPLOYMENT",
  category: "EMPLOYMENT_CAREER",
  subCategory: "",
  visibility: "PUBLIC",
  applicationMethod: "IN_PLATFORM_FORM",
  externalLink: "",
  applicationEmail: "",
  deadline: "",
  skills: "",
  requirements: "",
  responsibilities: "",
};

function buildOpportunityUpdateInput(form: Partial<CreateForm>) {
  const input: Record<string, unknown> = {};

  if (form.type) input.type = form.type;
  if (form.category) input.category = form.category;
  if (form.subCategory !== undefined) input.subCategory = form.subCategory.trim() || undefined;
  if (form.title?.trim()) input.title = form.title.trim();
  if (form.description?.trim()) input.description = form.description.trim();
  Object.assign(input, mapOpportunityTextFields(form));
  if (form.deadline) input.deadline = form.deadline;
  if (form.skills?.trim()) {
    input.skills = form.skills
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  if (form.applicationMethod) {
    input.applicationMethod = form.applicationMethod;

    if (form.applicationMethod === "EXTERNAL_LINK") {
      if (!form.externalLink?.trim()) {
        throw new Error("External link is required");
      }
      input.externalLink = form.externalLink.trim();
    }

    if (form.applicationMethod === "EMAIL_REQUEST") {
      if (!form.applicationEmail?.trim()) {
        throw new Error("Application email is required");
      }
      input.applicationEmail = form.applicationEmail.trim();
    }
  }

  return input;
}

// ── View Applicants Sheet ────────────────────────────────────────────────────

interface ViewApplicantsSheetProps {
  opportunityId: string | null;
  opportunityTitle: string;
  onClose: () => void;
}

function ViewApplicantsSheet({ opportunityId, opportunityTitle, onClose }: ViewApplicantsSheetProps) {
  const [applications, setApplications] = useState<ApplicationType[]>([]);
  const { t } = useTranslation();
  // Applicants arrive as user ids — resolve to a name/email; ids are never displayed.
  const applicantLabels = useMemberLabels(applications.map((a) => a.applicantId));
  const [loadingApps, setLoadingApps] = useState(false);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const fetchApplications = useCallback(async () => {
    if (!opportunityId) return;
    setLoadingApps(true);
    setAppsError(null);
    try {
      const result = await getApplications({ opportunityId, limit: 50, offset: 0 });
      setApplications(result.applications);
    } catch (err) {
      setAppsError(graphqlErrorMessage(err, "Failed to load applications"));
    } finally {
      setLoadingApps(false);
    }
  }, [opportunityId]);

  useEffect(() => {
    void fetchApplications();
  }, [fetchApplications]);

  const handleAccept = async (applicationId: string) => {
    setActionLoading(applicationId + ":accept");
    try {
      await acceptApplication(applicationId);
      toast({ title: "Accepted", description: "Application accepted." });
      void fetchApplications();
    } catch (err) {
      toast({ title: "Error", description: graphqlErrorMessage(err, "Failed"), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const handleReject = async (applicationId: string) => {
    setActionLoading(applicationId + ":reject");
    try {
      await rejectApplication(applicationId);
      toast({ title: "Rejected", description: "Application rejected." });
      void fetchApplications();
    } catch (err) {
      toast({ title: "Error", description: graphqlErrorMessage(err, "Failed"), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const handleReview = async (applicationId: string) => {
    setActionLoading(applicationId + ":review");
    try {
      await reviewApplication({ applicationId, notes: reviewNotes });
      toast({ title: "Marked as Reviewing", description: "Notes saved." });
      setReviewingId(null);
      setReviewNotes("");
      void fetchApplications();
    } catch (err) {
      toast({ title: "Error", description: graphqlErrorMessage(err, "Failed"), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <Sheet open={!!opportunityId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="w-full sm:max-w-2xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="font-display">Applicants</SheetTitle>
          <SheetDescription>{opportunityTitle}</SheetDescription>
        </SheetHeader>

        <div className="mt-6">
          {loadingApps && (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              Loading applicants…
            </div>
          )}

          {appsError && (
            <div className="flex items-center gap-2 text-destructive py-4">
              <AlertCircle className="h-5 w-5" />
              <span>{appsError}</span>
              <Button variant="ghost" size="sm" onClick={() => void fetchApplications()}>Retry</Button>
            </div>
          )}

          {!loadingApps && !appsError && applications.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-8">No applications yet.</p>
          )}

          {!loadingApps && !appsError && applications.length > 0 && (
            <div className="space-y-4">
              {applications.map((app) => (
                <div
                  key={app.id}
                  className="rounded-lg border border-border bg-card p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-foreground">
                        Applicant: <span>{applicantLabels.get(app.applicantId) ?? t("common.unknownUser")}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Applied {new Date(app.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <Badge className={applicationStatusColors[app.status]}>
                      {app.status.charAt(0) + app.status.slice(1).toLowerCase()}
                    </Badge>
                  </div>

                  {app.coverLetter && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground mb-1">Cover Letter</p>
                      <p className="text-sm text-foreground line-clamp-3">{app.coverLetter}</p>
                    </div>
                  )}

                  {app.reviewNotes && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground mb-1">Review Notes</p>
                      <p className="text-sm text-foreground">{app.reviewNotes}</p>
                    </div>
                  )}

                  {/* Review inline input */}
                  {reviewingId === app.id && (
                    <div className="space-y-2 pt-1">
                      <Label className="text-xs">Review Notes</Label>
                      <Textarea
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        rows={2}
                        placeholder="Add notes…"
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleReview(app.id)}
                          disabled={actionLoading === app.id + ":review"}
                        >
                          {actionLoading === app.id + ":review" ? (
                            <Loader2 className="h-3 w-3 animate-spin mr-1" />
                          ) : null}
                          Save
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => { setReviewingId(null); setReviewNotes(""); }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Action buttons */}
                  {app.status !== "ACCEPTED" && app.status !== "REJECTED" && app.status !== "WITHDRAWN" && (
                    <div className="flex gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-success border-success/30 hover:bg-success/10"
                        onClick={() => void handleAccept(app.id)}
                        disabled={!!actionLoading}
                      >
                        {actionLoading === app.id + ":accept" ? (
                          <Loader2 className="h-3 w-3 animate-spin mr-1" />
                        ) : (
                          <CheckCircle className="h-3 w-3 mr-1" />
                        )}
                        Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive border-destructive/30 hover:bg-destructive/10"
                        onClick={() => void handleReject(app.id)}
                        disabled={!!actionLoading}
                      >
                        {actionLoading === app.id + ":reject" ? (
                          <Loader2 className="h-3 w-3 animate-spin mr-1" />
                        ) : (
                          <XCircle className="h-3 w-3 mr-1" />
                        )}
                        Reject
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setReviewingId(reviewingId === app.id ? null : app.id);
                          setReviewNotes(app.reviewNotes ?? "");
                        }}
                        disabled={!!actionLoading}
                      >
                        <MessageSquare className="h-3 w-3 mr-1" />
                        Review
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function Opportunities() {
  const { t } = useTranslation();
  const location = useLocation();
  const admin = useAuthStore((s) => s.admin);
  const scopeId = admin?.scopeId ?? "";

  const [opportunities, setOpportunities] = useState<OpportunityType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [selectedOpp, setSelectedOpp] = useState<OpportunityType | null>(null);
  const [createForm, setCreateForm] = useState<CreateForm>(initialCreateForm);
  const [editForm, setEditForm] = useState<Partial<CreateForm>>({});
  const [submitting, setSubmitting] = useState(false);

  // View Applicants state
  const [viewApplicantsFor, setViewApplicantsFor] = useState<string | null>(null);
  const viewApplicantsTitle = opportunities.find((o) => o.id === viewApplicantsFor)?.title ?? "";

  const fetchOpportunities = useCallback(async () => {
    if (!scopeId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await listOpportunities({
        ownerType: "COMMUNITY",
        ownerId: scopeId,
        limit: 100,
        offset: 0,
      });
      setOpportunities(result.opportunities);
    } catch (err) {
      setError(graphqlErrorMessage(err, "Failed to load opportunities"));
    } finally {
      setLoading(false);
    }
  }, [scopeId]);

  useEffect(() => {
    void fetchOpportunities();
  }, [fetchOpportunities]);

  useEffect(() => {
    if (location.state?.openCreate) {
      setCreateModalOpen(true);
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  const filteredOpportunities = opportunities.filter(
    (o) =>
      o.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (o.description ?? "").toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const handleView = (opp: OpportunityType) => {
    setSelectedOpp(opp);
    setViewModalOpen(true);
  };

  const handleEdit = (opp: OpportunityType) => {
    setSelectedOpp(opp);
    setEditForm({
      title: opp.title,
      description: opp.description,
      type: opp.type,
      category: opp.category,
      subCategory: opp.subCategory ?? "",
      applicationMethod: opp.applicationMethod,
      externalLink: opp.externalLink ?? "",
      applicationEmail: opp.applicationEmail ?? "",
      deadline: toDateInputValue(opp.deadline),
      skills: opp.skills.join(", "),
      requirements: opp.eligibilityCriteria ?? "",
      responsibilities: opp.scope ?? "",
    });
    setEditModalOpen(true);
  };

  const handleDelete = (opp: OpportunityType) => {
    setSelectedOpp(opp);
    setDeleteModalOpen(true);
  };

  const handleCreate = async () => {
    if (!scopeId) return;
    if (!createForm.title.trim() || !createForm.description.trim()) {
      toast({ title: "Validation", description: "Title and description are required.", variant: "destructive" });
      return;
    }
    if (createForm.applicationMethod === "EXTERNAL_LINK" && !createForm.externalLink.trim()) {
      toast({ title: "Validation", description: "External link is required.", variant: "destructive" });
      return;
    }
    if (createForm.applicationMethod === "EMAIL_REQUEST" && !createForm.applicationEmail.trim()) {
      toast({ title: "Validation", description: "Application email is required.", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const created = await createOpportunity({
        ownerType: "COMMUNITY",
        ownerId: scopeId,
        type: createForm.type,
        category: createForm.category,
        subCategory: createForm.subCategory.trim() || undefined,
        title: createForm.title,
        description: createForm.description,
        visibility: createForm.visibility,
        applicationMethod: createForm.applicationMethod,
        externalLink:
          createForm.applicationMethod === "EXTERNAL_LINK"
            ? createForm.externalLink.trim()
            : undefined,
        applicationEmail:
          createForm.applicationMethod === "EMAIL_REQUEST"
            ? createForm.applicationEmail.trim()
            : undefined,
        deadline: createForm.deadline || undefined,
        skills: createForm.skills
          ? createForm.skills.split(",").map((s) => s.trim()).filter(Boolean)
          : undefined,
        ...mapOpportunityTextFields(createForm),
      });
      toast({ title: "Created", description: "Opportunity created as draft. Publishing…" });
      await publishOpportunity(created.id);
      toast({ title: "Published", description: "Opportunity is now live." });
      setCreateForm(initialCreateForm);
      setCreateModalOpen(false);
      void fetchOpportunities();
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to create opportunity"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const saveEdit = async () => {
    if (!selectedOpp) return;
    setSubmitting(true);
    try {
      const editInput = buildOpportunityUpdateInput(editForm);
      await saveOpportunityEdit(selectedOpp.id, selectedOpp.status, {
        draft: draftOpportunity,
        update: (id) => updateOpportunity(id, editInput),
        publish: publishOpportunity,
      });
      toast({ title: "Saved", description: "Opportunity updated." });
      setEditModalOpen(false);
      setSelectedOpp(null);
      void fetchOpportunities();
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to update"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseOpportunity = async (opp: OpportunityType) => {
    try {
      await closeOpportunity(opp.id, "Closed by community admin from admin dashboard");
      toast({ title: "Closed", description: `"${opp.title}" has been closed.` });
      void fetchOpportunities();
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to close"),
        variant: "destructive",
      });
    }
  };

  const confirmDelete = async () => {
    if (!selectedOpp) return;
    setSubmitting(true);
    try {
      await deleteOpportunity(selectedOpp.id);
      toast({ title: "Deleted", description: "Opportunity deleted." });
      setDeleteModalOpen(false);
      setSelectedOpp(null);
      setOpportunities((prev) => prev.filter((o) => o.id !== selectedOpp.id));
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to delete"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublish = async (opp: OpportunityType) => {
    try {
      await publishOpportunity(opp.id);
      toast({ title: "Published", description: `"${opp.title}" is now live.` });
      void fetchOpportunities();
    } catch (err) {
      toast({
        title: "Error",
        description: graphqlErrorMessage(err, "Failed to publish"),
        variant: "destructive",
      });
    }
  };

  const handleExportCSV = () => {
    const csv = [
      ["Title", "Type", "Status", "Applications", "Deadline"].join(","),
      ...filteredOpportunities.map((o) =>
        [
          JSON.stringify(o.title),
          o.type,
          o.status,
          o.applicationCount,
          o.deadline ?? "",
        ].join(","),
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "opportunities.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-foreground">{t("opportunities.title")}</h1>
          <p className="text-muted-foreground mt-1">{t("opportunities.subtitle")}</p>
        </div>
        <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
          <DialogTrigger asChild>
            <Button variant="outline">
              <Plus className="h-4 w-4 mr-2" />
              Create Opportunity
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[600px]">
            <DialogHeader>
              <DialogTitle className="font-display">Create New Opportunity</DialogTitle>
              <DialogDescription>Create a draft opportunity, then publish it.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto pr-1">
              <div className="space-y-2">
                <Label>Title *</Label>
                <Input
                  placeholder="Enter opportunity title..."
                  value={createForm.title}
                  onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Type</Label>
                  <Select
                    value={createForm.type}
                    onValueChange={(v) => {
                      const nextType = v as OpportunityTypeEnum;
                      const nextCategory = defaultCategoryForType[nextType];
                      const keepSub = getSubCategoryOptions(nextCategory).some(
                        (o) => o.value === createForm.subCategory
                      );
                      setCreateForm({
                        ...createForm,
                        type: nextType,
                        category: nextCategory,
                        subCategory: keepSub ? createForm.subCategory : "",
                      });
                    }}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(Object.keys(TYPE_LABELS) as OpportunityTypeEnum[]).map((k) => (
                        <SelectItem key={k} value={k}>{TYPE_LABELS[k]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Application Method</Label>
                  <Select
                    value={createForm.applicationMethod}
                    onValueChange={(v) => setCreateForm({
                      ...createForm,
                      applicationMethod: v as ApplicationMethodEnum,
                      externalLink: v === "EXTERNAL_LINK" ? createForm.externalLink : "",
                      applicationEmail: v === "EMAIL_REQUEST" ? createForm.applicationEmail : "",
                    })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="IN_PLATFORM_FORM">In-Platform Form</SelectItem>
                      <SelectItem value="EXTERNAL_LINK">External Link</SelectItem>
                      <SelectItem value="EMAIL_REQUEST">Email Request</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Category *</Label>
                  <Select
                    value={createForm.category}
                    onValueChange={(v) => {
                      const nextCategory = v as OpportunityCategoryEnum;
                      const keepSub = getSubCategoryOptions(nextCategory).some(
                        (o) => o.value === createForm.subCategory
                      );
                      setCreateForm({
                        ...createForm,
                        category: nextCategory,
                        subCategory: keepSub ? createForm.subCategory : "",
                      });
                    }}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {OPPORTUNITY_CATEGORIES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Determines where this appears under Explore opportunities.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label>Sub-category</Label>
                  {getSubCategoryOptions(createForm.category).length > 0 ? (
                    <Select
                      value={createForm.subCategory || "__NONE__"}
                      onValueChange={(v) =>
                        setCreateForm({ ...createForm, subCategory: v === "__NONE__" ? "" : v })
                      }
                    >
                      <SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__NONE__">None</SelectItem>
                        {getSubCategoryOptions(createForm.category).map((s) => (
                          <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="text-xs text-muted-foreground pt-2">
                      This category has no sub-categories.
                    </p>
                  )}
                </div>
              </div>
              {createForm.applicationMethod === "EXTERNAL_LINK" && (
                <div className="space-y-2">
                  <Label>External Application Link *</Label>
                  <Input
                    placeholder="https://apply.example.com"
                    value={createForm.externalLink}
                    onChange={(e) => setCreateForm({ ...createForm, externalLink: e.target.value })}
                  />
                </div>
              )}
              {createForm.applicationMethod === "EMAIL_REQUEST" && (
                <div className="space-y-2">
                  <Label>Application Email *</Label>
                  <Input
                    type="email"
                    placeholder="jobs@example.com"
                    value={createForm.applicationEmail}
                    onChange={(e) => setCreateForm({ ...createForm, applicationEmail: e.target.value })}
                  />
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Visibility</Label>
                  <Select
                    value={createForm.visibility}
                    onValueChange={(v) => setCreateForm({ ...createForm, visibility: v as VisibilityEnum })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PUBLIC">Public</SelectItem>
                      <SelectItem value="COMMUNITY_ONLY">Community Only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Deadline</Label>
                  <Input
                    type="date"
                    value={createForm.deadline}
                    onChange={(e) => setCreateForm({ ...createForm, deadline: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Skills (comma-separated)</Label>
                <Input
                  placeholder="e.g. TypeScript, React, GraphQL"
                  value={createForm.skills}
                  onChange={(e) => setCreateForm({ ...createForm, skills: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Description *</Label>
                <Textarea
                  placeholder="Describe the opportunity..."
                  rows={4}
                  value={createForm.description}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Requirements</Label>
                <Textarea
                  placeholder="List requirements..."
                  rows={3}
                  value={createForm.requirements}
                  onChange={(e) => setCreateForm({ ...createForm, requirements: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Responsibilities</Label>
                <Textarea
                  placeholder="List responsibilities..."
                  rows={3}
                  value={createForm.responsibilities}
                  onChange={(e) => setCreateForm({ ...createForm, responsibilities: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateModalOpen(false)} disabled={submitting}>
                Cancel
              </Button>
              <Button variant="outline" onClick={() => void handleCreate()} disabled={submitting}>
                {submitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
                Create & Publish
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="relative sm:flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search opportunities..."
            className="pl-10"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        {searchQuery && (
          <Button variant="ghost" size="icon" onClick={() => setSearchQuery("")}>
            <X className="h-4 w-4" />
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={handleExportCSV} disabled={filteredOpportunities.length === 0}>
          <Download className="h-4 w-4 mr-2" />
          Export CSV
        </Button>
      </div>

      {/* Loading / Error */}
      {loading && (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin mr-2" />
          Loading opportunities…
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 text-destructive py-4">
          <AlertCircle className="h-5 w-5" />
          <span>{error}</span>
          <Button variant="ghost" size="sm" onClick={() => void fetchOpportunities()}>
            Retry
          </Button>
        </div>
      )}

      {/* Table */}
      {!loading && !error && (
        <div className="rounded-xl border border-border bg-card shadow-card overflow-hidden animate-fade-in">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Title</TableHead>
                <TableHead className="w-28">Type</TableHead>
                <TableHead className="w-32 text-center">Applications</TableHead>
                <TableHead className="w-24">Status</TableHead>
                <TableHead className="w-28">Deadline</TableHead>
                <TableHead className="w-28">Created</TableHead>
                <TableHead className="w-16"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredOpportunities.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                    No opportunities found.
                  </TableCell>
                </TableRow>
              )}
              {filteredOpportunities.map((opp) => (
                <TableRow key={opp.id} className="group">
                  <TableCell className="font-medium text-foreground">{opp.title}</TableCell>
                  <TableCell>
                    <Badge className={typeColors[opp.type] ?? "bg-secondary text-secondary-foreground"}>
                      {TYPE_LABELS[opp.type] ?? opp.type}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">
                    <div className="flex items-center justify-center gap-1 text-muted-foreground">
                      <Users className="h-4 w-4" />
                      <span>{opp.applicationCount}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge className={statusColors[opp.status]}>
                      {opp.status.charAt(0) + opp.status.slice(1).toLowerCase()}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {opp.deadline ? new Date(opp.deadline).toLocaleDateString() : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {new Date(opp.createdAt).toLocaleDateString()}
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="text-foreground">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => handleView(opp)} className="text-foreground">
                          <Eye className="h-4 w-4 mr-2" />View Details
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleEdit(opp)} className="text-foreground">
                          <Edit className="h-4 w-4 mr-2" />Edit
                        </DropdownMenuItem>
                        {opp.status === "DRAFT" && (
                          <DropdownMenuItem onClick={() => void handlePublish(opp)} className="text-foreground">
                            <Send className="h-4 w-4 mr-2" />Publish
                          </DropdownMenuItem>
                        )}
                        {opp.status === "PUBLISHED" && (
                          <DropdownMenuItem onClick={() => void handleCloseOpportunity(opp)} className="text-foreground">
                            <X className="h-4 w-4 mr-2" />Close
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          className="text-foreground"
                          onClick={() => setViewApplicantsFor(opp.id)}
                        >
                          <Users className="h-4 w-4 mr-2" />View Applicants
                        </DropdownMenuItem>
                        <DropdownMenuItem className="text-foreground" onClick={handleExportCSV}>
                          <Download className="h-4 w-4 mr-2" />Export CSV
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => handleDelete(opp)} className="text-destructive">
                          <Trash2 className="h-4 w-4 mr-2" />Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* View Modal */}
      <Dialog open={viewModalOpen} onOpenChange={setViewModalOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle className="font-display">{selectedOpp?.title}</DialogTitle>
            <DialogDescription>
              Created {selectedOpp ? new Date(selectedOpp.createdAt).toLocaleDateString() : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={typeColors[selectedOpp?.type ?? "EMPLOYMENT"] ?? ""}>
                {selectedOpp ? TYPE_LABELS[selectedOpp.type] : ""}
              </Badge>
              <Badge className={statusColors[selectedOpp?.status ?? "DRAFT"]}>
                {selectedOpp ? selectedOpp.status.charAt(0) + selectedOpp.status.slice(1).toLowerCase() : ""}
              </Badge>
              <div className="flex items-center gap-1 text-muted-foreground">
                <Users className="h-4 w-4" />
                <span>{selectedOpp?.applicationCount} applications</span>
              </div>
            </div>
            <p className="text-foreground whitespace-pre-line">{selectedOpp?.description}</p>
            {selectedOpp?.eligibilityCriteria && (
              <div>
                <p className="text-sm font-semibold text-foreground mb-1">Requirements</p>
                <p className="text-sm text-muted-foreground whitespace-pre-line">{selectedOpp.eligibilityCriteria}</p>
              </div>
            )}
            {selectedOpp?.scope && (
              <div>
                <p className="text-sm font-semibold text-foreground mb-1">Responsibilities</p>
                <p className="text-sm text-muted-foreground whitespace-pre-line">{selectedOpp.scope}</p>
              </div>
            )}
            {selectedOpp?.skills && selectedOpp.skills.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {selectedOpp.skills.map((s) => (
                  <Badge key={s} variant="outline">{s}</Badge>
                ))}
              </div>
            )}
            {selectedOpp?.deadline && (
              <p className="text-sm text-muted-foreground">
                Deadline: {new Date(selectedOpp.deadline).toLocaleDateString()}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewModalOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Modal */}
      <Dialog open={editModalOpen} onOpenChange={setEditModalOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle className="font-display">Edit Opportunity</DialogTitle>
            <DialogDescription>Make changes to this opportunity.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto pr-1">
            <div className="space-y-2">
              <Label>Title</Label>
              <Input
                value={editForm.title ?? ""}
                onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Category</Label>
                <Select
                  value={editForm.category ?? "EMPLOYMENT_CAREER"}
                  onValueChange={(v) => {
                    const nextCategory = v as OpportunityCategoryEnum;
                    const keepSub = getSubCategoryOptions(nextCategory).some(
                      (o) => o.value === editForm.subCategory
                    );
                    setEditForm({
                      ...editForm,
                      category: nextCategory,
                      subCategory: keepSub ? editForm.subCategory : "",
                    });
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {OPPORTUNITY_CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Sub-category</Label>
                {getSubCategorySelectOptions(editForm.category, editForm.subCategory).length > 0 ? (
                  <Select
                    value={editForm.subCategory || "__NONE__"}
                    onValueChange={(v) =>
                      setEditForm({ ...editForm, subCategory: v === "__NONE__" ? "" : v })
                    }
                  >
                    <SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__NONE__">None</SelectItem>
                      {getSubCategorySelectOptions(editForm.category, editForm.subCategory).map((s) => (
                        <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-xs text-muted-foreground pt-2">
                    This category has no sub-categories.
                  </p>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Application Method</Label>
              <Select
                value={editForm.applicationMethod ?? "IN_PLATFORM_FORM"}
                onValueChange={(v) => setEditForm({
                  ...editForm,
                  applicationMethod: v as ApplicationMethodEnum,
                  externalLink: v === "EXTERNAL_LINK" ? editForm.externalLink ?? "" : "",
                  applicationEmail: v === "EMAIL_REQUEST" ? editForm.applicationEmail ?? "" : "",
                })}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="IN_PLATFORM_FORM">In-Platform Form</SelectItem>
                  <SelectItem value="EXTERNAL_LINK">External Link</SelectItem>
                  <SelectItem value="EMAIL_REQUEST">Email Request</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {editForm.applicationMethod === "EXTERNAL_LINK" && (
              <div className="space-y-2">
                <Label>External Application Link *</Label>
                <Input
                  placeholder="https://apply.example.com"
                  value={editForm.externalLink ?? ""}
                  onChange={(e) => setEditForm({ ...editForm, externalLink: e.target.value })}
                />
              </div>
            )}
            {editForm.applicationMethod === "EMAIL_REQUEST" && (
              <div className="space-y-2">
                <Label>Application Email *</Label>
                <Input
                  type="email"
                  placeholder="jobs@example.com"
                  value={editForm.applicationEmail ?? ""}
                  onChange={(e) => setEditForm({ ...editForm, applicationEmail: e.target.value })}
                />
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Deadline</Label>
                <Input
                  type="date"
                  value={editForm.deadline ?? ""}
                  onChange={(e) => setEditForm({ ...editForm, deadline: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Skills (comma-separated)</Label>
                <Input
                  placeholder="e.g. TypeScript, React"
                  value={editForm.skills ?? ""}
                  onChange={(e) => setEditForm({ ...editForm, skills: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea
                value={editForm.description ?? ""}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                rows={4}
              />
            </div>
            <div className="space-y-2">
              <Label>Requirements</Label>
              <Textarea
                value={editForm.requirements ?? ""}
                onChange={(e) => setEditForm({ ...editForm, requirements: e.target.value })}
                rows={3}
              />
            </div>
            <div className="space-y-2">
              <Label>Responsibilities</Label>
              <Textarea
                value={editForm.responsibilities ?? ""}
                onChange={(e) => setEditForm({ ...editForm, responsibilities: e.target.value })}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => void saveEdit()} disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog open={deleteModalOpen} onOpenChange={setDeleteModalOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="font-display text-destructive">Delete Opportunity</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete "{selectedOpp?.title}"? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()} disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Applicants Sheet */}
      <ViewApplicantsSheet
        opportunityId={viewApplicantsFor}
        opportunityTitle={viewApplicantsTitle}
        onClose={() => setViewApplicantsFor(null)}
      />
    </div>
  );
}
