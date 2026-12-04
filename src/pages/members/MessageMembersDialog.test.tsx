import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/services/graphql/memberAnnouncements", () => ({
  getMemberAnnouncementQuota: vi.fn(),
  getMemberAnnouncementRecipientCount: vi.fn(),
  sendMemberAnnouncement: vi.fn(),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }));

import i18n from "@/i18n";
import { GraphQLRequestError } from "@/services/graphql/client";
import {
  getMemberAnnouncementQuota,
  getMemberAnnouncementRecipientCount,
  sendMemberAnnouncement,
} from "@/services/graphql/memberAnnouncements";
import { toast } from "@/hooks/use-toast";
import { MessageMembersDialog } from "./MessageMembersDialog";

const quota = vi.mocked(getMemberAnnouncementQuota);
const count = vi.mocked(getMemberAnnouncementRecipientCount);
const send = vi.mocked(sendMemberAnnouncement);

beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
  void i18n.changeLanguage("en");
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const sentRow = {
  id: "a1", ownerType: "COMMUNITY" as const, ownerId: "c1", title: "Hi", body: "Body", sendEmail: true,
  recipientCount: 42, sentAt: "2026-12-04T10:00:00Z", sentByName: "Ama",
};

function setup(q = { limit: 5, used: 2, windowDays: 7, nextAvailableAt: null as string | null }, n = 42) {
  quota.mockResolvedValue(q);
  count.mockResolvedValue(n);
  const onSent = vi.fn();
  const onOpenChange = vi.fn();
  render(<MessageMembersDialog open onOpenChange={onOpenChange} ownerType="COMMUNITY" ownerId="c1" onSent={onSent} />);
  return { onSent, onOpenChange };
}
const fill = () => {
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "  Hi  " } });
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Body" } });
};

describe("MessageMembersDialog", () => {
  it("shows the audience and quota, loaded once", async () => {
    setup();
    expect(await screen.findByText("Will reach 42 members")).toBeTruthy();
    expect(screen.getByText("3 of 5 left this week")).toBeTruthy();
    fill();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello again" } });
    expect(quota).toHaveBeenCalledTimes(1);
    expect(count).toHaveBeenCalledTimes(1);
  });

  it("shows counters", async () => {
    setup();
    await screen.findByText("Will reach 42 members");
    fill();
    expect(screen.getByText("6 / 120")).toBeTruthy();
    expect(screen.getByText("4 / 2000")).toBeTruthy();
  });

  it("sends trimmed text with the email choice, toasts the count and closes", async () => {
    send.mockResolvedValue(sentRow);
    const { onSent, onOpenChange } = setup();
    await screen.findByText("Will reach 42 members");
    fill();
    fireEvent.click(screen.getByLabelText("Also send by email"));
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(onSent).toHaveBeenCalledWith(sentRow));
    expect(send).toHaveBeenCalledWith({ ownerType: "COMMUNITY", ownerId: "c1", title: "Hi", body: "Body", sendEmail: true });
    expect(vi.mocked(toast)).toHaveBeenCalledWith(expect.objectContaining({ description: "Sent to 42 members." }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("disables Send and says when the next send is possible once the quota is used up", async () => {
    setup({ limit: 5, used: 5, windowDays: 7, nextAvailableAt: "2026-12-09T10:00:00Z" });
    expect(await screen.findByText(/You have used all 5 messages\. You can send again on/)).toBeTruthy();
    fill();
    expect((screen.getByRole("button", { name: "Send message" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("disables Send with no audience", async () => {
    setup(undefined, 0);
    await screen.findByText("There are no other active members to message yet.");
    fill();
    expect((screen.getByRole("button", { name: "Send message" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("maps the not-enabled error code to a friendly message", async () => {
    send.mockRejectedValue(new GraphQLRequestError([{ message: "raw", extensions: { code: "MEMBER_ANNOUNCEMENTS_NOT_ENABLED" } }]));
    const { onSent } = setup();
    await screen.findByText("Will reach 42 members");
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Messaging members isn't switched on yet.");
    expect(onSent).not.toHaveBeenCalled();
  });
});
