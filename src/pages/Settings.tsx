import { useCallback, useEffect, useRef, useState } from "react";
import { Save, X, Image, Sun, Moon, Languages, Globe, Mail, Phone, Link, MapPin, Loader2, AlertCircle, Upload, Trash2, Boxes } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { z } from "zod";
import { useAuthStore } from "@/stores/authStore";
import { getCommunity } from "@/services/graphql/community/queries";
import {
  updateCommunity,
  updateCommunityServices,
  getCommunityAvatarUploadUrl,
  getCommunityCoverUploadUrl,
  deleteEntityImage,
} from "@/services/graphql/community/mutations";
import { uploadFileToSignedUrl } from "@/services/uploadFileToSignedUrl";
import type { Community } from "@/services/graphql/community/types";
import { ServiceCheckboxGrid } from "@/components/services/ServiceCheckboxGrid";
import {
  resolveEnabledServices,
  sortServiceKeys,
} from "@/constants/communityServices";
import { graphqlErrorMessage } from "@/lib/graphqlErrors";
import { SectionTabs } from "@/components/layout/SectionTabs";

const COUNTRIES = [
  "Afghanistan", "Albania", "Algeria", "Angola", "Argentina", "Australia", "Austria", "Bangladesh",
  "Belgium", "Benin", "Botswana", "Brazil", "Burkina Faso", "Burundi", "Cameroon", "Canada",
  "Central African Republic", "Chad", "Chile", "China", "Colombia", "Comoros", "Congo", "Côte d'Ivoire",
  "Democratic Republic of the Congo", "Denmark", "Djibouti", "Egypt", "Equatorial Guinea", "Eritrea",
  "Eswatini", "Ethiopia", "Finland", "France", "Gabon", "Gambia", "Germany", "Ghana", "Greece",
  "Guinea", "Guinea-Bissau", "India", "Indonesia", "Ireland", "Israel", "Italy", "Japan", "Kenya",
  "Lesotho", "Liberia", "Libya", "Madagascar", "Malawi", "Mali", "Mauritania", "Mauritius", "Mexico",
  "Morocco", "Mozambique", "Namibia", "Netherlands", "Niger", "Nigeria", "Norway", "Pakistan",
  "Poland", "Portugal", "Rwanda", "São Tomé and Príncipe", "Senegal", "Seychelles", "Sierra Leone",
  "Somalia", "South Africa", "South Korea", "South Sudan", "Spain", "Sudan", "Sweden", "Switzerland",
  "Tanzania", "Togo", "Tunisia", "Turkey", "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom",
  "United States", "Zambia", "Zimbabwe"
];

/**
 * Map ISO-2 alpha codes that the API may return to the full country names used in the COUNTRIES
 * array. Any code not found here is left as-is (handled gracefully by the badge display).
 */
const ISO_TO_COUNTRY: Record<string, string> = {
  AF: "Afghanistan", AL: "Albania", DZ: "Algeria", AO: "Angola", AR: "Argentina",
  AU: "Australia", AT: "Austria", BD: "Bangladesh", BE: "Belgium", BJ: "Benin",
  BW: "Botswana", BR: "Brazil", BF: "Burkina Faso", BI: "Burundi", CM: "Cameroon",
  CA: "Canada", CF: "Central African Republic", TD: "Chad", CL: "Chile", CN: "China",
  CO: "Colombia", KM: "Comoros", CG: "Congo", CI: "Côte d'Ivoire",
  CD: "Democratic Republic of the Congo", DK: "Denmark", DJ: "Djibouti", EG: "Egypt",
  GQ: "Equatorial Guinea", ER: "Eritrea", SZ: "Eswatini", ET: "Ethiopia", FI: "Finland",
  FR: "France", GA: "Gabon", GM: "Gambia", DE: "Germany", GH: "Ghana", GR: "Greece",
  GN: "Guinea", GW: "Guinea-Bissau", IN: "India", ID: "Indonesia", IE: "Ireland",
  IL: "Israel", IT: "Italy", JP: "Japan", KE: "Kenya", LS: "Lesotho", LR: "Liberia",
  LY: "Libya", MG: "Madagascar", MW: "Malawi", ML: "Mali", MR: "Mauritania",
  MU: "Mauritius", MX: "Mexico", MA: "Morocco", MZ: "Mozambique", NA: "Namibia",
  NL: "Netherlands", NE: "Niger", NG: "Nigeria", NO: "Norway", PK: "Pakistan",
  PL: "Poland", PT: "Portugal", RW: "Rwanda", ST: "São Tomé and Príncipe",
  SN: "Senegal", SC: "Seychelles", SL: "Sierra Leone", SO: "Somalia",
  ZA: "South Africa", KR: "South Korea", SS: "South Sudan", ES: "Spain",
  SD: "Sudan", SE: "Sweden", CH: "Switzerland", TZ: "Tanzania", TG: "Togo",
  TN: "Tunisia", TR: "Turkey", UG: "Uganda", UA: "Ukraine", AE: "United Arab Emirates",
  GB: "United Kingdom", US: "United States", ZM: "Zambia", ZW: "Zimbabwe",
};

/**
 * Normalise a single country value received from the API to the full name used in the COUNTRIES
 * array. If the value is already a known full name it is returned unchanged. If it is an ISO-2
 * code it is expanded. Otherwise (unknown short code or empty) it is returned as-is.
 */
function normaliseCountry(raw: string): string {
  if (!raw) return raw;
  // Already a full name present in the list
  if (COUNTRIES.includes(raw)) return raw;
  // Try as an uppercase ISO-2 code
  const expanded = ISO_TO_COUNTRY[raw.toUpperCase()];
  return expanded ?? raw;
}

/** Map gateway string values to compact UI select keys */
function policyFromApi(raw: string | undefined, fallback: "admins"): "admins" | "members" | "moderators" {
  if (!raw) return fallback;
  const u = raw.toUpperCase();
  if (u.includes("ALL") && (u.includes("MEMBER") || u.includes("COMMUNITY"))) return "members";
  if (u.includes("MODERATOR")) return "moderators";
  return "admins";
}

function policyToApi(ui: string): string {
  switch (ui) {
    case "members":
      return "ALL_MEMBERS";
    case "moderators":
      return "MODERATORS_AND_ADMINS";
    default:
      return "ADMINS_ONLY";
  }
}

export default function Settings() {
  const { theme, setTheme } = useTheme();
  const { t, i18n } = useTranslation();
  const admin = useAuthStore((s) => s.admin);
  const communityId = admin?.scopeType === "COMMUNITY" ? admin.scopeId ?? "" : "";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadedCommunity, setLoadedCommunity] = useState<Community | null>(null);

  // Member-facing services enabled for this community. Seeded from the loaded
  // community (null/undefined → all enabled) and saved via its own button.
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [isSavingServices, setIsSavingServices] = useState(false);

  const [communityName, setCommunityName] = useState("");
  const [description, setDescription] = useState("");
  const [communityTypeLabel, setCommunityTypeLabel] = useState("");
  const [isEmbassyCommunity, setIsEmbassyCommunity] = useState(false);
  const [countriesServed, setCountriesServed] = useState<string[]>([]);
  // Controlled value for the country picker — reset to "" after each selection so that
  // Radix Select does not hold the previous value and cannot re-fire onValueChange.
  const [countryPickerValue, setCountryPickerValue] = useState("");
  const [whoCanPost, setWhoCanPost] = useState("admins");
  const [groupCreationPermission, setGroupCreationPermission] = useState("admins");
  const [postModeration, setPostModeration] = useState(true);

  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [address, setAddress] = useState("");
  const [website, setWebsite] = useState("");
  const [communityRules, setCommunityRules] = useState("");

  const [embassyCountry, setEmbassyCountry] = useState("");
  const [locationCountry, setLocationCountry] = useState("");

  // Image upload state
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(undefined);
  const [coverUrl, setCoverUrl] = useState<string | undefined>(undefined);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [avatarRemoving, setAvatarRemoving] = useState(false);
  const [coverRemoving, setCoverRemoving] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const applyCommunityToForm = useCallback((c: Community) => {
    setLoadedCommunity(c);
    setCommunityName(c.name ?? "");
    setDescription(c.description ?? "");
    setCommunityTypeLabel(c.communityType?.name ?? "");
    setIsEmbassyCommunity(Boolean(c.communityType?.isEmbassy));
    // Normalise every entry from the API: ISO-2 codes are expanded to full names so the
    // picker filter and the duplicate-guard both compare full names to full names.
    const normalisedCountries = c.countriesServed?.length
      ? [...new Set(c.countriesServed.map(normaliseCountry))]
      : [];
    setCountriesServed(normalisedCountries);
    setCountryPickerValue("");
    setWhoCanPost(policyFromApi(c.whoCanPost, "admins"));
    setGroupCreationPermission(policyFromApi(c.groupCreationPermission ?? c.whoCanPost, "admins"));
    setContactEmail(c.contactEmail ?? "");
    setContactPhone(c.contactPhone ?? "");
    setAddress(c.address ?? "");
    setWebsite(c.website ?? "");
    setCommunityRules(c.communityRules ?? "");
    setAvatarUrl(c.avatarUrl);
    setCoverUrl(c.coverUrl);
    // normalise embassyCountry in case the API returns an ISO code there
    setEmbassyCountry(normaliseCountry(c.embassyCountry ?? ""));
    // normalise locationCountry too in case the API returns an ISO code there
    setLocationCountry(normaliseCountry(c.locationCountry ?? ""));
    // Seed enabled services: null/undefined → all enabled; [] → none.
    setSelectedServices(resolveEnabledServices(c.enabledServices));
  }, []);

  const loadCommunity = useCallback(async () => {
    if (!communityId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const c = await getCommunity(communityId);
      applyCommunityToForm(c);
    } catch (e) {
      setLoadError(graphqlErrorMessage(e, "Failed to load community"));
    } finally {
      setLoading(false);
    }
  }, [communityId, applyCommunityToForm]);

  useEffect(() => {
    void loadCommunity();
  }, [loadCommunity]);

  // Re-sync the services selection whenever the loaded community changes.
  useEffect(() => {
    setSelectedServices(resolveEnabledServices(loadedCommunity?.enabledServices));
  }, [loadedCommunity]);

  const handleSaveServices = async () => {
    if (!communityId) {
      toast.error("No community scope — cannot save.");
      return;
    }
    setIsSavingServices(true);
    try {
      const services = sortServiceKeys(selectedServices);
      const updated = await updateCommunityServices({ communityId, services });
      setSelectedServices(resolveEnabledServices(updated.enabledServices));
      setLoadedCommunity((prev) =>
        prev ? { ...prev, enabledServices: updated.enabledServices } : prev,
      );
      toast.success(t("settings.services.saved"));
    } catch (e) {
      toast.error(graphqlErrorMessage(e, t("settings.services.saveFailed")));
    } finally {
      setIsSavingServices(false);
    }
  };

  const handleLanguageChange = (lang: string) => {
    i18n.changeLanguage(lang);
    localStorage.setItem("language", lang);
  };

  const handleAddCountry = (country: string) => {
    // Reset the controlled picker value immediately so Radix Select treats the next
    // render as a fresh (unselected) state and cannot re-fire onValueChange.
    setCountryPickerValue("");
    if (!country) return;
    // Use the functional updater so the guard always reads the latest list, avoiding
    // stale-closure false negatives that would let the same country be added twice.
    setCountriesServed((prev) => {
      if (prev.includes(country)) return prev; // safety net — no-op if already present
      return [...prev, country];
    });
  };

  const handleRemoveCountry = (country: string) => {
    setCountriesServed((prev) => prev.filter((c) => c !== country));
  };

  // ── Avatar upload ──────────────────────────────────────────────────────────
  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !communityId) return;
    // Reset input value so the same file can be re-selected
    e.target.value = "";
    setAvatarUploading(true);
    try {
      // The same content type must be signed and sent (the server signs an
      // empty one as image/jpeg).
      const contentType = file.type || "image/jpeg";
      const { uploadUrl, fileUrl } = await getCommunityAvatarUploadUrl(
        communityId,
        file.name,
        contentType
      );
      await uploadFileToSignedUrl(uploadUrl, file, contentType);
      // The backend persists the avatar URL when the upload URL is generated, so
      // there is no separate save step here (UpdateCommunityInput has no avatarUrl field).
      setAvatarUrl(fileUrl);
      toast.success("Logo uploaded successfully");
    } catch (err) {
      toast.error(graphqlErrorMessage(err, "Logo upload failed"));
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!communityId) return;
    setAvatarRemoving(true);
    try {
      // entityType/imageType must be upper-case — the backend compares them
      // against 'COMMUNITY'/'AVATAR' and clears the stored URL itself.
      await deleteEntityImage(communityId, "COMMUNITY", "AVATAR");
      setAvatarUrl(undefined);
      toast.success("Logo removed");
    } catch (err) {
      toast.error(graphqlErrorMessage(err, "Failed to remove logo"));
    } finally {
      setAvatarRemoving(false);
    }
  };

  // ── Cover upload ───────────────────────────────────────────────────────────
  const handleCoverFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !communityId) return;
    e.target.value = "";
    setCoverUploading(true);
    try {
      // The same content type must be signed and sent (the server signs an
      // empty one as image/jpeg).
      const contentType = file.type || "image/jpeg";
      const { uploadUrl, fileUrl } = await getCommunityCoverUploadUrl(
        communityId,
        file.name,
        contentType
      );
      await uploadFileToSignedUrl(uploadUrl, file, contentType);
      // The backend persists the cover/banner URL when the upload URL is generated, so
      // there is no separate save step here (UpdateCommunityInput has no coverUrl field).
      setCoverUrl(fileUrl);
      toast.success("Banner uploaded successfully");
    } catch (err) {
      toast.error(graphqlErrorMessage(err, "Banner upload failed"));
    } finally {
      setCoverUploading(false);
    }
  };

  const handleRemoveCover = async () => {
    if (!communityId) return;
    setCoverRemoving(true);
    try {
      // entityType/imageType must be upper-case — the backend compares them
      // against 'COMMUNITY'/'COVER' and clears the stored URL itself.
      await deleteEntityImage(communityId, "COMMUNITY", "COVER");
      setCoverUrl(undefined);
      toast.success("Banner removed");
    } catch (err) {
      toast.error(graphqlErrorMessage(err, "Failed to remove banner"));
    } finally {
      setCoverRemoving(false);
    }
  };

  const emailSchema = z.string().email().optional().or(z.literal(""));
  const urlSchema = z.string().url().optional().or(z.literal(""));

  const handleSave = async () => {
    if (!communityId) {
      toast.error("No community scope — cannot save.");
      return;
    }
    if (!communityName.trim()) {
      toast.error(t("settings.validation.communityNameRequired"));
      return;
    }
    if (countriesServed.length === 0) {
      toast.error(t("settings.validation.countriesRequired"));
      return;
    }
    if (isEmbassyCommunity) {
      if (!locationCountry.trim()) {
        toast.error(t("settings.validation.locationCountryRequired"));
        return;
      }
    }

    if (contactEmail) {
      const emailResult = emailSchema.safeParse(contactEmail);
      if (!emailResult.success) {
        toast.error(t("settings.validation.invalidEmail"));
        return;
      }
    }

    if (website) {
      const urlResult = urlSchema.safeParse(website);
      if (!urlResult.success) {
        toast.error(t("settings.validation.invalidWebsite"));
        return;
      }
    }

    setSaving(true);
    try {
      await updateCommunity({
        communityId,
        name: communityName.trim(),
        description: description.trim() || undefined,
        website: website.trim() || undefined,
        contactEmail: contactEmail.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        address: address.trim() || undefined,
        communityRules: communityRules.trim() || undefined,
        whoCanPost: policyToApi(whoCanPost),
        groupCreationPermission: policyToApi(groupCreationPermission),
        countriesServed: [...new Set(countriesServed)],
        locationCountry: isEmbassyCommunity ? locationCountry.trim() || undefined : undefined,
        embassyCountry: isEmbassyCommunity ? embassyCountry.trim() || undefined : undefined,
      });
      toast.success(t("settings.notifications.saveSuccess"));
      await loadCommunity();
    } catch (e) {
      toast.error(graphqlErrorMessage(e, "Failed to save settings"));
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    if (loadedCommunity) {
      applyCommunityToForm(loadedCommunity);
    } else {
      setCommunityName("");
      setDescription("");
      setCountriesServed([]);
      setCountryPickerValue("");
      setWhoCanPost("admins");
      setGroupCreationPermission("admins");
      setPostModeration(true);
      setContactEmail("");
      setContactPhone("");
      setAddress("");
      setWebsite("");
      setCommunityRules("");
      setEmbassyCountry("");
      setLocationCountry("");
    }
  };

  if (!communityId) {
    return (
      <div className="space-y-6 max-w-4xl">
        <SectionTabs section="settings" labelKey="nav.settings" />
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Community scope required</AlertTitle>
          <AlertDescription>
            Sign in with a community admin account (COMMUNITY scope) to load and edit community settings from the API.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6 max-w-4xl">
        <SectionTabs section="settings" labelKey="nav.settings" />
        <div className="flex items-center justify-center min-h-[40vh] gap-2 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin" />
          <span>Loading community…</span>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4 max-w-4xl">
        <SectionTabs section="settings" labelKey="nav.settings" />
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Could not load community</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
        <Button variant="outline" onClick={() => void loadCommunity()}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-foreground">{t("settings.title")}</h1>
          <p className="text-muted-foreground mt-1">{t("settings.subtitle")}</p>
        </div>
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-3">
          <Button variant="outline" onClick={handleCancel} disabled={saving}>
            <X className="h-4 w-4 mr-2" />
            {t("common.cancel")}
          </Button>
          <Button onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
            {t("settings.saveChanges")}
          </Button>
        </div>
      </div>

      <SectionTabs section="settings" labelKey="nav.settings" />

      <Card className="animate-fade-in">
        <CardHeader>
          <CardTitle className="font-display">{t("settings.basicInfo.title")}</CardTitle>
          <CardDescription>{t("settings.basicInfo.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">{t("settings.basicInfo.communityName")} *</Label>
            <Input
              id="name"
              value={communityName}
              onChange={(e) => setCommunityName(e.target.value)}
              placeholder={t("settings.basicInfo.communityNamePlaceholder")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">{t("settings.basicInfo.descriptionLabel")}</Label>
            <Textarea
              id="description"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("settings.basicInfo.descriptionPlaceholder")}
            />
          </div>
          <div className="space-y-2">
            <Label>{t("settings.basicInfo.communityType")}</Label>
            {communityTypeLabel ? (
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{communityTypeLabel}</Badge>
                <span className="text-xs text-muted-foreground">Type is assigned by the platform.</span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">—</p>
            )}
          </div>
          <div className="space-y-2">
            <Label>{t("settings.basicInfo.countriesServed")} *</Label>
            {/*
              value + onValueChange makes this a fully controlled Select.
              countryPickerValue is reset to "" inside handleAddCountry immediately
              after a pick, which collapses the Radix popover back to its empty state
              and prevents onValueChange from firing again for the same item.
            */}
            <Select value={countryPickerValue} onValueChange={handleAddCountry}>
              <SelectTrigger>
                <SelectValue placeholder={t("settings.basicInfo.selectCountries")} />
              </SelectTrigger>
              <SelectContent>
                {COUNTRIES.filter((c) => !countriesServed.includes(c)).map((country) => (
                  <SelectItem key={country} value={country}>
                    {country}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {countriesServed.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {countriesServed.map((country) => (
                  <Badge
                    key={country}
                    variant="secondary"
                    className="cursor-pointer hover:bg-destructive hover:text-destructive-foreground"
                    onClick={() => handleRemoveCountry(country)}
                  >
                    {country} ×
                  </Badge>
                ))}
              </div>
            )}
          </div>
          <Separator />
          <div className="space-y-2">
            <Label>{t("settings.basicInfo.whoCanPost")} *</Label>
            <Select value={whoCanPost} onValueChange={setWhoCanPost}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="admins">{t("settings.membership.adminsOnly")}</SelectItem>
                <SelectItem value="members">All members</SelectItem>
                <SelectItem value="moderators">Moderators and admins</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>{t("settings.basicInfo.groupCreationPermission")} *</Label>
            <Select value={groupCreationPermission} onValueChange={setGroupCreationPermission}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="admins">{t("settings.membership.adminsOnly")}</SelectItem>
                <SelectItem value="members">All members</SelectItem>
                <SelectItem value="moderators">Moderators and admins</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Label>{t("settings.basicInfo.postModeration")} *</Label>
                <Badge variant="outline" className="text-xs font-normal">
                  Local setting — backend support coming soon
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">{t("settings.basicInfo.postModerationHint")}</p>
            </div>
            <Switch checked={postModeration} onCheckedChange={setPostModeration} />
          </div>

          {/* Logo (Avatar) upload */}
          <Separator />
          <div className="space-y-3">
            <Label className="flex items-center gap-2">
              <Image className="h-4 w-4" />
              Community Logo
            </Label>
            {avatarUrl ? (
              <div className="flex items-center gap-4">
                <img
                  src={avatarUrl}
                  alt="Community logo"
                  className="h-20 w-20 rounded-lg object-cover border border-border"
                />
                <div className="flex flex-col gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={avatarUploading}
                  >
                    {avatarUploading ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4 mr-2" />
                    )}
                    {avatarUploading ? "Uploading…" : "Replace"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => void handleRemoveAvatar()}
                    disabled={avatarRemoving}
                  >
                    {avatarRemoving ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4 mr-2" />
                    )}
                    Remove
                  </Button>
                </div>
              </div>
            ) : (
              <div
                className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:border-primary/50 transition-colors cursor-pointer"
                onClick={() => avatarInputRef.current?.click()}
              >
                {avatarUploading ? (
                  <Loader2 className="h-8 w-8 mx-auto text-muted-foreground mb-2 animate-spin" />
                ) : (
                  <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                )}
                <p className="text-sm text-muted-foreground">
                  {avatarUploading ? "Uploading logo…" : "Click to upload community logo"}
                </p>
                <p className="text-xs text-muted-foreground mt-1">PNG, JPG, GIF up to 10MB</p>
              </div>
            )}
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleAvatarFileChange(e)}
            />
          </div>

          {/* Banner (Cover) upload */}
          <div className="space-y-3">
            <Label className="flex items-center gap-2">
              <Image className="h-4 w-4" />
              Community Banner
            </Label>
            {coverUrl ? (
              <div className="space-y-2">
                <img
                  src={coverUrl}
                  alt="Community banner"
                  className="h-32 w-full rounded-lg object-cover border border-border"
                />
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => coverInputRef.current?.click()}
                    disabled={coverUploading}
                  >
                    {coverUploading ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4 mr-2" />
                    )}
                    {coverUploading ? "Uploading…" : "Replace"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => void handleRemoveCover()}
                    disabled={coverRemoving}
                  >
                    {coverRemoving ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4 mr-2" />
                    )}
                    Remove
                  </Button>
                </div>
              </div>
            ) : (
              <div
                className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:border-primary/50 transition-colors cursor-pointer"
                onClick={() => coverInputRef.current?.click()}
              >
                {coverUploading ? (
                  <Loader2 className="h-8 w-8 mx-auto text-muted-foreground mb-2 animate-spin" />
                ) : (
                  <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                )}
                <p className="text-sm text-muted-foreground">
                  {coverUploading ? "Uploading banner…" : "Click to upload community banner"}
                </p>
                <p className="text-xs text-muted-foreground mt-1">PNG, JPG up to 10MB — recommended 1200×400px</p>
              </div>
            )}
            <input
              ref={coverInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleCoverFileChange(e)}
            />
          </div>
        </CardContent>
      </Card>

      <Card className="animate-fade-in" style={{ animationDelay: "50ms" }}>
        <CardHeader>
          <CardTitle className="font-display flex items-center gap-2">
            <MapPin className="h-5 w-5" />
            {t("settings.contact.title")}
          </CardTitle>
          <CardDescription>{t("settings.contact.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isEmbassyCommunity && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <Globe className="h-4 w-4" />
                  {t("settings.embassy.embassyCountry")}
                </Label>
                <Select value={embassyCountry} onValueChange={setEmbassyCountry}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("settings.embassy.selectEmbassyCountry")} />
                  </SelectTrigger>
                  <SelectContent>
                    {COUNTRIES.map((country) => (
                      <SelectItem key={country} value={country}>
                        {country}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <Globe className="h-4 w-4" />
                  {t("settings.embassy.locationCountry")} *
                </Label>
                <Select value={locationCountry} onValueChange={setLocationCountry}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("settings.embassy.selectLocationCountry")} />
                  </SelectTrigger>
                  <SelectContent>
                    {COUNTRIES.map((country) => (
                      <SelectItem key={country} value={country}>
                        {country}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {isEmbassyCommunity && <Separator />}
          <div className="space-y-2">
            <Label htmlFor="rules">Community rules</Label>
            <Textarea
              id="rules"
              rows={3}
              value={communityRules}
              onChange={(e) => setCommunityRules(e.target.value)}
              placeholder="Guidelines for members…"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="address" className="flex items-center gap-2">
              <MapPin className="h-4 w-4" />
              {t("settings.contact.address")}
            </Label>
            <Textarea
              id="address"
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t("settings.contact.address")}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Mail className="h-4 w-4" />
                {t("settings.contact.email")}
              </Label>
              <Input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder={t("settings.contact.emailPlaceholder")}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Phone className="h-4 w-4" />
                {t("settings.contact.phone")}
              </Label>
              <Input
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder={t("settings.contact.phone")}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Link className="h-4 w-4" />
              {t("settings.contact.website")}
            </Label>
            <Input
              type="url"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder={t("settings.contact.websitePlaceholder")}
            />
          </div>
        </CardContent>
      </Card>

      <Card className="animate-fade-in" style={{ animationDelay: "100ms" }}>
        <CardHeader>
          <CardTitle className="font-display">{t("settings.appearance.title")}</CardTitle>
          <CardDescription>{t("settings.appearance.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Languages className="h-4 w-4" />
              {t("settings.appearance.language")}
            </Label>
            <Select value={i18n.language} onValueChange={handleLanguageChange}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="en">{t("languages.en")}</SelectItem>
                <SelectItem value="de">{t("languages.de")}</SelectItem>
                <SelectItem value="fr">{t("languages.fr")}</SelectItem>
                <SelectItem value="nl">{t("languages.nl")}</SelectItem>
                <SelectItem value="es">{t("languages.es")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Separator />
          <div className="space-y-3">
            <Label>{t("settings.appearance.themeMode")}</Label>
            <div className="flex gap-3">
              <Button
                variant={theme === "light" ? "default" : "outline"}
                className="flex-1"
                onClick={() => setTheme("light")}
              >
                <Sun className="h-4 w-4 mr-2" />
                {t("settings.appearance.light")}
              </Button>
              <Button
                variant={theme === "dark" ? "default" : "outline"}
                className="flex-1"
                onClick={() => setTheme("dark")}
              >
                <Moon className="h-4 w-4 mr-2" />
                {t("settings.appearance.dark")}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="animate-fade-in" style={{ animationDelay: "150ms" }}>
        <CardHeader>
          <CardTitle className="font-display flex items-center gap-2">
            <Boxes className="h-5 w-5" />
            {t("settings.services.title")}
          </CardTitle>
          <CardDescription>{t("settings.services.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ServiceCheckboxGrid
            value={selectedServices}
            onChange={setSelectedServices}
            disabled={isSavingServices}
            idPrefix="community-service"
          />
          <div className="flex justify-end">
            <Button onClick={() => void handleSaveServices()} disabled={isSavingServices}>
              {isSavingServices ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Save className="h-4 w-4 mr-2" />
              )}
              {isSavingServices ? t("settings.services.saving") : t("settings.services.save")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
