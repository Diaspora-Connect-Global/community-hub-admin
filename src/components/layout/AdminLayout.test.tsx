// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen, within, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("@/hooks/useEventsOnly", () => ({
  useEventsOnly: () => ({ eventsOnly: false, loading: false, communityId: "" }),
}));
vi.mock("@/services/graphql/community/queries", () => ({ getCommunity: vi.fn() }));
vi.mock("@/components/layout/AdminNotificationsBell", () => ({ AdminNotificationsBell: () => null }));
vi.mock("@/components/IdleSessionDialog", () => ({ IdleSessionDialog: () => null }));
vi.mock("@/hooks/useCommunityScope", () => ({ useCommunityScope: () => ({ communityId: "" }) }));
vi.mock("@/services/authentication/adminAuthService", () => ({ logout: vi.fn() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));

import { AdminLayout } from "./AdminLayout";

const renderLayout = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter initialEntries={["/"]}>
          <AdminLayout>
            <p>page body</p>
          </AdminLayout>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );

describe("AdminLayout mobile drawer", () => {
  afterEach(cleanup);

  it("opens the nav drawer from the hamburger and closes it when a link is used", () => {
    renderLayout();
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "navSection.openMenu" }));
    const drawer = screen.getByRole("dialog");
    const link = within(drawer).getByRole("link", { name: "nav.posts" });

    fireEvent.click(link);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
