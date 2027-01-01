// The calculators' input boundary: what a student types and what their account
// saved both pass through these parsers before any calc function reads them.
import { describe, expect, it } from "vitest";
import { computeCGPA, convertWeightage, predictGrade } from "./calc";
import { goalForm, gpaForm, gradePredictorForm, instantForm, planForm, semesterForm, weightageForm } from "./calcInput";

describe("typed values are clamped into range", () => {
  it("turns an input's string into a number", () => {
    expect(instantForm.parse({ target: "8.5", current: "", creditsCompleted: "90", creditsThisSem: "" })).toEqual({
      target: 8.5, current: "", creditsCompleted: 90, creditsThisSem: "",
    });
  });

  it("caps a GPA at 10 and credits at their limits", () => {
    const f = goalForm.parse({ current: "12", creditsCompleted: 400, target: 9, semsRemaining: 20, creditsPerSem: 99 });
    expect(f).toEqual({ current: 10, creditsCompleted: 300, target: 9, semsRemaining: 14, creditsPerSem: 40 });
  });

  it("counts semesters in whole numbers", () => {
    expect(goalForm.parse({ semsRemaining: "1.5" }).semsRemaining).toBe(1);
  });

  it("keeps negative credits out of the CGPA (B9)", () => {
    // Sem 2 was typed as -10 credits: it clamps to 0, so the calc flags a GPA with no credits instead of printing 13.0.
    const sems = semesterForm.parse([{ credits: 20, gpa: 9 }, { credits: "-10", gpa: 5 }]);
    expect(sems[1]).toEqual({ credits: 0, gpa: 5 });
    expect(computeCGPA(sems).value).toBeNull();
  });

  it("caps marks at the paper's maximum (B13)", () => {
    const v = gradePredictorForm.parse({ courseCredits: 3, theoryCredits: 3, cat1: 50, cat2: 50, da1: 10, da2: 10, da3: 10, fat: 150 });
    expect(v.fat).toBe(100);
    expect(predictGrade(v).message).toContain("100.0000");
  });

  it("refuses negative obtained marks in the weightage converter (B13)", () => {
    const v = weightageForm.parse({ maxOriginal: 50, maxWeightage: 15, obtained: -10 });
    expect(v.obtained).toBe(0);
    expect(convertWeightage(Number(v.maxOriginal), Number(v.maxWeightage), Number(v.obtained)).value).toBeNull();
  });

  it("blanks values that aren't numbers", () => {
    expect(instantForm.parse({ target: "abc", current: null, creditsCompleted: {}, creditsThisSem: "  " })).toEqual(instantForm.empty());
  });
});

describe("saved state of the wrong shape falls back to the empty form", () => {
  it.each([
    ["the save-button shape", { courses: [{ grade: "S", credits: 4 }] }],
    ["a string", "junk"],
    ["null", null],
    ["an empty list", []],
  ])("GPA grid from %s", (_, payload) => {
    const rows = gpaForm.parse(payload);
    expect(rows).toEqual(gpaForm.empty());
    expect(rows).toHaveLength(12);
  });

  it("keeps a fixed grid at 12 rows and repairs bad rows", () => {
    const rows = gpaForm.parse([{ grade: "S", credits: 4 }, "junk", { grade: "Z", credits: 9 }]);
    expect(rows).toHaveLength(12);
    expect(rows.slice(0, 3)).toEqual([{ grade: "S", credits: 4 }, { grade: "", credits: "" }, { grade: "", credits: 6 }]);
  });

  it("keeps a growable plan at the length it was saved", () => {
    const plan = planForm.parse(Array.from({ length: 7 }, () => ({ name: "DSA", credits: 4, grade: "A", attended: 30, total: 32 })));
    expect(plan).toHaveLength(7);
    expect(plan[0]).toEqual({ name: "DSA", credits: 4, grade: "A", attended: 30, total: 32 });
  });

  it("gives a field the saved state lacks its default", () => {
    expect(goalForm.parse({ current: 8 }).creditsPerSem).toBe(20);
  });
});
