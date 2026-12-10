import { ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { AdminSidebar, AdminSidebarMobile } from "./AdminSidebar";
import { AdminHeader } from "./AdminHeader";
import { IdleSessionDialog } from "@/components/IdleSessionDialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

interface AdminLayoutProps {
  children: ReactNode;
}

export function AdminLayout({ children }: AdminLayoutProps) {
  const { t } = useTranslation();
  // Collapse state lives here so the content margin follows the sidebar width.
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background">
      <AdminSidebar collapsed={collapsed} onToggleCollapse={setCollapsed} />

      {/* Mobile drawer: the same nav as the desktop sidebar, closes on navigation */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 max-w-[85vw] p-0 md:hidden">
          <SheetTitle className="sr-only">{t("navSection.menu")}</SheetTitle>
          <SheetDescription className="sr-only">{t("navSection.menu")}</SheetDescription>
          <AdminSidebarMobile onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className={cn("ml-0 transition-all duration-300", collapsed ? "md:ml-16" : "md:ml-64")}>
        <AdminHeader onOpenMobileNav={() => setMobileOpen(true)} />
        <main className="p-4 sm:p-6">{children}</main>
      </div>
      <IdleSessionDialog />
    </div>
  );
}
