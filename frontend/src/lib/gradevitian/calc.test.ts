// Expected values come from the FFCS Academic Regulations v4.0 text in
// backend/data/gradevitian/_reg_raw.txt, not from this code:
//   §9.4   pass needs >= 40 in the theory FAT and >= 50% in lab / project.
//   §9.5   the grand total is rounded UP to the next integer before grading.
//   Table-6  S >= 90, A >= 80, B >= 70, C >= 60, D >= 55, E >= 50, F < 50.
//   §9.6   lab courses are 60% continuous assessment + 40% FAT.
//   §9.10  GPA / CGPA = Σ(credits × grade points) / Σ credits.
import { describe, expect, it } from "vitest";
import { computeCGPA, computeGPA, predictGrade, type CalcResult, type GradePredictorInput } from "./calc";

const blank: GradePredictorInput = {
  courseCredits: 0, theoryCredits: 0, labCredits: 0, jcompCredits: 0,
  cat1: "", cat2: "", da1: "", da2: "", da3: "", fat: "", additionalLearning: "",
  labInternal: "", labFat: "", review1: "", review2: "", review3: "",
};

/** The letter grade the result shows the student. */
const gradeOf = (r: CalcResult) => /grade is '([A-Z])'/.exec(r.detail ?? "")?.[1];
/** The rounded-up total after "~" in the result line. */
const shownTotal = (r: CalcResult) => Number(/~ (\d+)$/.exec(r.message)?.[1]);

/** Theory-only course whose grand total is exactly `t`: FAT 100 gives 40, DA1 gives the rest. */
const theoryTotal = (t: number): GradePredictorInput => ({
  ...blank, courseCredits: 3, theoryCredits: 3,
  cat1: 0, cat2: 0, da1: Number((t - 40).toFixed(2)), da2: 0, da3: 0, fat: 100,
});

describe("predictGrade: Table-6 bands on the rounded-up total", () => {
  it.each([
    [100, 100, "S"],
    [90, 90, "S"],
    [89.01, 90, "S"],
    [89, 89, "A"],
    [80, 80, "A"],
    [79.5, 80, "A"],
    [79, 79, "B"],
    [70, 70, "B"],
    [69.01, 70, "B"],
    [69, 69, "C"],
    [60, 60, "C"],
    [59.5, 60, "C"],
    [59, 59, "D"],
    [55, 55, "D"],
    [54.01, 55, "D"],
    [54, 54, "E"],
    [50, 50, "E"],
    [49.01, 50, "E"],
  ])("total %d rounds up to %d, grade %s", (total, rounded, grade) => {
    const r = predictGrade(theoryTotal(total));
    expect(shownTotal(r)).toBe(rounded);
    expect(gradeOf(r)).toBe(grade);
  });

  it("fails a grand total that rounds up to 49", () => {
    const r = predictGrade(theoryTotal(49));
    expect(r.value).toBeNull();
    expect(gradeOf(r)).toBe("F");
  });

  it("grades the round 2 report case 89.2 as S", () => {
    // CAT 50/50 -> 15 + 15, DA 29.2, FAT 75 -> 30: total 89.2, rounds up to 90.
    const r = predictGrade({ ...blank, courseCredits: 3, theoryCredits: 3, cat1: 50, cat2: 50, da1: 10, da2: 10, da3: 9.2, fat: 75 });
    expect(r.value).toBe(89.2);
    expect(shownTotal(r)).toBe(90);
    expect(gradeOf(r)).toBe("S");
  });

  it("passes the round 2 report case 49.4 with an E", () => {
    // CAT 20/20 -> 6 + 6, DA 17.4, FAT 50 -> 20: total 49.4, rounds up to 50.
    const r = predictGrade({ ...blank, courseCredits: 3, theoryCredits: 3, cat1: 20, cat2: 20, da1: 10, da2: 7.4, da3: 0, fat: 50 });
    expect(r.value).toBe(49.4);
    expect(shownTotal(r)).toBe(50);
    expect(gradeOf(r)).toBe("E");
  });

  it("keeps a whole-number total whole despite float noise", () => {
    // Theory 2 + lab 1 credits. Theory: 10.2 + 10.2 + 14 + 19.6 = 54, lab: 30 + 24 = 54,
    // so the grand total is exactly 54 (grade E), though the float sum lands just above it.
    const r = predictGrade({
      ...blank, courseCredits: 3, theoryCredits: 2, labCredits: 1,
      cat1: 34, cat2: 34, da1: 10, da2: 4, da3: 0, fat: 49, labInternal: 30, labFat: 30,
    });
    expect(shownTotal(r)).toBe(54);
    expect(gradeOf(r)).toBe("E");
  });
});

describe("predictGrade: pass conditions (§9.4)", () => {
  it("fails a theory FAT below 40 whatever the internals", () => {
    const r = predictGrade({ ...blank, courseCredits: 3, theoryCredits: 3, cat1: 50, cat2: 50, da1: 10, da2: 10, da3: 10, fat: 39 });
    expect(r.value).toBeNull();
    expect(gradeOf(r)).toBe("F");
  });

  it("accepts a theory FAT of exactly 40", () => {
    const r = predictGrade({ ...blank, courseCredits: 3, theoryCredits: 3, cat1: 50, cat2: 50, da1: 10, da2: 10, da3: 10, fat: 40 });
    // Internals 60 + FAT 16 = 76.
    expect(shownTotal(r)).toBe(76);
    expect(gradeOf(r)).toBe("B");
  });

  it("fails a J-component whose reviews sum below 50", () => {
    const r = predictGrade({ ...blank, courseCredits: 1, jcompCredits: 1, review1: 20, review2: 20, review3: 9 });
    expect(r.value).toBeNull();
    expect(gradeOf(r)).toBe("F");
  });

  it("rejects component credits that don't add up to the course credits", () => {
    const r = predictGrade({ ...blank, courseCredits: 4, theoryCredits: 3 });
    expect(r.value).toBeNull();
    expect(r.tone).toBe("danger");
  });
});

describe("predictGrade: lab internals are out of 60 (§9.6 60% CAM + 40% FAT)", () => {
  const lab = (labInternal: number, labFat: number) =>
    predictGrade({ ...blank, courseCredits: 2, labCredits: 2, labInternal, labFat });

  it("gives full marks for internals 60 and FAT 50/50", () => {
    const r = lab(60, 50);
    expect(r.value).toBe(100);
    expect(gradeOf(r)).toBe("S");
  });

  it("passes exactly 50%: internals 30 and FAT 25/50", () => {
    const r = lab(30, 25);
    expect(r.value).toBe(50);
    expect(gradeOf(r)).toBe("E");
  });

  it("weights the FAT at 40: internals 60 and FAT 25/50 is 80", () => {
    const r = lab(60, 25);
    expect(r.value).toBe(80);
    expect(gradeOf(r)).toBe("A");
  });

  it("fails below 50%: internals 30 and FAT 24/50 is 49.2", () => {
    const r = lab(30, 24);
    expect(r.value).toBeNull();
    expect(gradeOf(r)).toBe("F");
  });
});

describe("computeGPA (§9.10)", () => {
  it("weights grade points by credits", () => {
    // (S 10 × 4 + B 8 × 3) / 7 = 64 / 7
    const r = computeGPA([{ grade: "S", credits: 4 }, { grade: "B", credits: 3 }]);
    expect(r.value).toBeCloseTo(64 / 7, 4);
  });

  it("counts an F's credits in the denominator", () => {
    // (A 9 × 3 + F 0 × 3) / 6
    const r = computeGPA([{ grade: "A", credits: 3 }, { grade: "F", credits: 3 }]);
    expect(r.value).toBe(4.5);
  });

  it("rejects a grade with no credits", () => {
    const r = computeGPA([{ grade: "A", credits: "" }]);
    expect(r.value).toBeNull();
    expect(r.tone).toBe("danger");
  });

  it("rejects credits with no grade", () => {
    const r = computeGPA([{ grade: "", credits: 3 }]);
    expect(r.value).toBeNull();
    expect(r.tone).toBe("danger");
  });
});

describe("computeCGPA (§9.10)", () => {
  it("weights each semester's GPA by its credits", () => {
    // (20 × 9 + 25 × 8) / 45 = 380 / 45
    const r = computeCGPA([{ credits: 20, gpa: 9 }, { credits: 25, gpa: 8 }]);
    expect(r.value).toBeCloseTo(380 / 45, 4);
  });

  it.each([
    ["zeros", [{ credits: 0, gpa: 0 }]],
    ["blanks", [{ credits: "", gpa: "" }, { credits: "", gpa: "" }]],
  ] as const)("asks for input, without dividing by zero, when every semester has 0 credits (%s)", (_, sems) => {
    const r = computeCGPA([...sems]);
    expect(r.value).toBeNull();
    expect(r.tone).toBe("neutral");
  });

  it("rejects a GPA with 0 credits", () => {
    const r = computeCGPA([{ credits: 0, gpa: 9 }]);
    expect(r.value).toBeNull();
    expect(r.tone).toBe("danger");
  });

  it("rejects credits with no GPA", () => {
    const r = computeCGPA([{ credits: 20, gpa: 9 }, { credits: 20, gpa: "" }]);
    expect(r.value).toBeNull();
    expect(r.tone).toBe("danger");
  });

  it("rejects a negative GPA", () => {
    const r = computeCGPA([{ credits: 20, gpa: -1 }]);
    expect(r.value).toBeNull();
    expect(r.tone).toBe("danger");
  });
});
