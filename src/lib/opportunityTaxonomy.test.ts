import { describe, expect, it } from "vitest";
import {
  defaultCategoryForType,
  getSubCategoryOptions,
  getSubCategorySelectOptions,
} from "./opportunityTaxonomy";
import { OPP_TYPES } from "./postOpportunity";

describe("opportunity taxonomy", () => {
  it("maps every opportunity type, including internship, to a category", () => {
    for (const type of OPP_TYPES) expect(defaultCategoryForType[type as keyof typeof defaultCategoryForType], type).toBeTruthy();
    expect(defaultCategoryForType.INTERNSHIP).toBe("EMPLOYMENT_CAREER");
  });

  it("no longer offers internships as a sub-category", () => {
    const values = getSubCategoryOptions("EMPLOYMENT_CAREER").map((o) => o.value);
    expect(values).not.toContain("internships");
    expect(values).toEqual(["vocational-training", "graduate-trainee-programs", "career-fairs"]);
  });

  it("keeps a stored internships value selectable, with a readable label", () => {
    const options = getSubCategorySelectOptions("EMPLOYMENT_CAREER", "internships");
    const stored = options.find((o) => o.value === "internships");
    expect(stored?.label).toBe("Internships (no longer offered)");
  });

  it("adds nothing when the stored value is offered or empty", () => {
    const base = getSubCategoryOptions("EMPLOYMENT_CAREER");
    expect(getSubCategorySelectOptions("EMPLOYMENT_CAREER", "career-fairs")).toEqual(base);
    expect(getSubCategorySelectOptions("EMPLOYMENT_CAREER", "")).toEqual(base);
  });
});
