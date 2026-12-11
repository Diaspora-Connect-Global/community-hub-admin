import { Menu, Search, User } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { AdminNotificationsBell } from "@/components/layout/AdminNotificationsBell";
import { useCommunityScope } from "@/hooks/useCommunityScope";
import { Button } from "@/components/ui/button";
import { logout as logoutAdmin } from "@/services/authentication/adminAuthService";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface AdminHeaderProps {
  onOpenMobileNav?: () => void;
}

export function AdminHeader({ onOpenMobileNav }: AdminHeaderProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { communityId } = useCommunityScope();

  const handleSignOut = () => {
    logoutAdmin();
    navigate("/login", { replace: true });
  };

  return (
    <header className="h-16 border-b border-border bg-background/80 backdrop-blur-sm flex items-center justify-between gap-3 px-4 sm:px-6">
      <Button
        variant="ghost"
        size="icon"
        className="md:hidden flex-shrink-0"
        onClick={onOpenMobileNav}
        aria-label={t("navSection.openMenu")}
      >
        <Menu className="h-5 w-5" />
      </Button>

      {/* Search */}
      <div className="relative min-w-0 flex-1 sm:max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search members, posts, opportunities..."
          className="pl-10 bg-secondary/50 border-border"
        />
      </div>

      {/* Actions */}
      <div className="flex min-w-0 flex-shrink-0 items-center gap-1 sm:gap-3">
        {/* Notifications: only what is directed to this admin about this community */}
        <AdminNotificationsBell communityId={communityId || null} />

        {/* Profile */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="max-w-full min-w-0 gap-2 px-2 lg:px-4" aria-label="Admin">
              <div className="h-8 w-8 shrink-0 rounded-full surface-brand flex items-center justify-center">
                <User className="h-4 w-4 text-text-white" />
              </div>
              <span className="hidden min-w-0 max-w-40 truncate font-medium lg:inline">Admin</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>My Account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/profile">Profile</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/settings">Settings</Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive" onSelect={handleSignOut}>
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
