// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/components/layout/AdminNotificationsBell", () => ({ AdminNotificationsBell: () => <span /> }));
vi.mock("@/hooks/useCommunityScope", () => ({ useCommunityScope: () => ({ communityId: "" }) }));
vi.mock("@/services/authentication/adminAuthService", () => ({ logout: vi.fn() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));

import { AdminHeader } from "./AdminHeader";

afterEach(cleanup);

describe("AdminHeader fits narrow widths", () => {
  const renderHeader = () =>
    render(
      <MemoryRouter>
        <AdminHeader />
      </MemoryRouter>,
    );

  it("lets the search shrink instead of holding a fixed 384px width", () => {
    renderHeader();
    const box = screen.getByPlaceholderText(/search members/i).parentElement as HTMLElement;
    expect(box.className).toContain("min-w-0");
    expect(box.className).toContain("flex-1");
    expect(box.className).not.toMatch(/sm:w-96|flex-none/);
  });

  it("truncates the account label and hides it below the large breakpoint", () => {
    renderHeader();
    const button = screen.getByRole("button", { name: "Admin" });
    const label = button.querySelector("span") as HTMLElement;
    expect(label.className).toContain("truncate");
    expect(label.className).toContain("hidden");
    expect(label.className).toContain("lg:inline");
    expect(button.className).toContain("min-w-0");
  });
});
