import { describe, expect, it } from "vitest";
import { GraphQLRequestError } from "@/services/graphql/client";
import en from "@/i18n/locales/en.json";
import de from "@/i18n/locales/de.json";
import fr from "@/i18n/locales/fr.json";
import nl from "@/i18n/locales/nl.json";
import es from "@/i18n/locales/es.json";
import {
  ANNOUNCEMENT_ERROR_CODES,
  announcementErrorCode,
  announcementErrorKey,
  parseIso,
  sendsLeft,
} from "./memberAnnouncements";

const err = (code?: string) =>
  new GraphQLRequestError([{ message: "x", extensions: code ? { code } : undefined }]);

describe("announcementErrorCode / Key", () => {
  it("recognises every contract code", () => {
    for (const c of ANNOUNCEMENT_ERROR_CODES) {
      expect(announcementErrorCode(err(c))).toBe(c);
      expect(announcementErrorKey(err(c))).toBe(`memberAnnouncements.errors.${c}`);
    }
  });
  it("falls back to the generic message for unknown / missing codes and non-GraphQL errors", () => {
    expect(announcementErrorKey(err("SOMETHING_ELSE"))).toBe("memberAnnouncements.errors.GENERIC");
    expect(announcementErrorKey(err())).toBe("memberAnnouncements.errors.GENERIC");
    expect(announcementErrorKey(new Error("boom"))).toBe("memberAnnouncements.errors.GENERIC");
  });
});

describe("quota helpers", () => {
  it("never reports negative sends", () => {
    expect(sendsLeft({ limit: 5, used: 2 })).toBe(3);
    expect(sendsLeft({ limit: 5, used: 7 })).toBe(0);
  });
  it("parses ISO timestamps defensively", () => {
    expect(parseIso("2026-12-04T10:00:00Z")?.getUTCHours()).toBe(10);
    expect(parseIso("nope")).toBeNull();
    expect(parseIso(null)).toBeNull();
  });
});

describe("translations", () => {
  const locales = { en, de, fr, nl, es } as Record<string, { memberAnnouncements: Record<string, unknown> }>;
  const flat = (o: Record<string, unknown>, p = ""): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === "object" && v ? flat(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`],
    );
  it("every locale has the same keys and an entry per error code", () => {
    const base = flat(en.memberAnnouncements as Record<string, unknown>).sort();
    for (const [l, tree] of Object.entries(locales)) {
      expect(flat(tree.memberAnnouncements).sort(), l).toEqual(base);
      for (const c of ANNOUNCEMENT_ERROR_CODES) {
        expect((tree.memberAnnouncements.errors as Record<string, string>)[c], `${l} ${c}`).toBeTruthy();
      }
    }
  });
  it("non-English locales are really translated", () => {
    for (const l of ["de", "fr", "nl", "es"]) {
      expect(locales[l].memberAnnouncements.button, l).not.toBe(en.memberAnnouncements.button);
      expect(locales[l].memberAnnouncements.send, l).not.toBe(en.memberAnnouncements.send);
    }
  });
});
