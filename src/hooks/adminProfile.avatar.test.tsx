// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";

const requestUrl = vi.hoisted(() => vi.fn());
vi.mock("@/services/graphql/admin-management/profile", () => ({
  requestAdminAvatarUploadUrl: (...a: unknown[]) => requestUrl(...a),
  getCurrentAdmin: vi.fn(),
  getAdminActiveSessions: vi.fn(),
  updateAdminProfile: vi.fn(),
  updateNotificationPreferences: vi.fn(),
  updateAdminPassword: vi.fn(),
}));
const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: (...a: unknown[]) => toast(...a) }) }));

import { useAdminAvatarUpload } from "./adminProfile";

const file = (type: string, size = 100) => {
  const f = new File(["x"], "me.png", { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
};
const fetchMock = vi.fn();

beforeEach(() => {
  requestUrl.mockReset();
  toast.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useAdminAvatarUpload", () => {
  it("refuses a wrong type or a big file before asking the server for a link", async () => {
    const { result } = renderHook(() => useAdminAvatarUpload());
    let out: unknown = "unset";
    await act(async () => { out = await result.current.uploadAvatar(file("image/gif")); });
    expect(out).toBeNull();
    await act(async () => { out = await result.current.uploadAvatar(file("image/png", 6 * 1024 * 1024)); });
    expect(out).toBeNull();
    expect(requestUrl).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
  });

  it("requests a link, PUTs with the same content type and returns key and preview link", async () => {
    requestUrl.mockResolvedValue({ uploadUrl: "https://storage.example/u?sig=1", readUrl: "https://storage.example/r", avatarKey: "admins/a/avatar/k.png" });
    fetchMock.mockResolvedValue({ ok: true });
    const { result } = renderHook(() => useAdminAvatarUpload());
    let out: unknown;
    const f = file("image/png");
    await act(async () => { out = await result.current.uploadAvatar(f); });
    expect(requestUrl).toHaveBeenCalledWith("me.png", "image/png");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://storage.example/u?sig=1");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(f);
    expect(init.headers["Content-Type"]).toBe("image/png");
    expect(out).toEqual({ avatarKey: "admins/a/avatar/k.png", readUrl: "https://storage.example/r" });
  });

  it("shows a message and returns null when the PUT fails", async () => {
    requestUrl.mockResolvedValue({ uploadUrl: "https://s/u", readUrl: "r", avatarKey: "k" });
    fetchMock.mockResolvedValue({ ok: false, statusText: "Forbidden" });
    const { result } = renderHook(() => useAdminAvatarUpload());
    let out: unknown = "unset";
    await act(async () => { out = await result.current.uploadAvatar(file("image/webp")); });
    expect(out).toBeNull();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
  });

  it("shows a message and returns null when the link request is refused", async () => {
    requestUrl.mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useAdminAvatarUpload());
    let out: unknown = "unset";
    await act(async () => { out = await result.current.uploadAvatar(file("image/jpeg")); });
    expect(out).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalled();
  });
});
