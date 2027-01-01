/**
 * The calculators' input boundary.
 *
 * Form values come from two places: what a student types, and the form state
 * saved to their account (written by whatever build was live at the time). Both
 * go through the same parser, one per calculator, before anything reads them.
 * A number outside its range is clamped to the nearest bound, anything that
 * isn't a number becomes blank, and a saved state of the wrong shape becomes the
 * empty form. The calc functions in calc.ts therefore only ever see in-range
 * values, and a drifted payload can't crash a page on `.map`.
 *
 * Ranges come from the FFCS Academic Regulations v4.0
 * (backend/data/gradevitian/_reg_raw.txt): CAT out of 50, FAT out of 100, digital
 * assignments 30% of the course, additional learning at most 20, lab internals
 * 60 and lab FAT 50 (§9.6), and the credit limits the calc functions enforce.
 */
import { GRADE_OPTIONS, type GpaCourse, type Grade, type GradePredictorInput, type Semester } from "./calc";

/** A number field as a form holds it: blank while empty. */
export type NumField = number | "";

/** A calculator's form: its empty state, and the parser every value goes through. */
export interface CalcForm<T> {
  empty: () => T;
  parse: (raw: unknown) => T;
}

interface Range {
  min: number;
  max: number;
  /** Whole numbers only (counts of semesters, credits from a select). */
  integer?: boolean;
}

const GPA: Range = { min: 0, max: 10 };
const CREDITS_DONE: Range = { min: 0, max: 300 };
const SEM_CREDITS: Range = { min: 0, max: 50 };
const COURSE_CREDITS: Range = { min: 0, max: 6, integer: true };
const COUNT: Range = { min: 0, max: Infinity };

/** One typed or saved value, in range: blank and junk become blank, out of range clamps. */
export function clampField(raw: unknown, { min, max, integer }: Range): NumField {
  if (typeof raw === "string" && raw.trim() === "") return "";
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return "";
  const v = Math.min(max, Math.max(min, n));
  return integer ? Math.trunc(v) : v;
}

function asRecord(raw: unknown): Record<string, unknown> | null {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

const parseGrade = (raw: unknown): Grade | "" =>
  typeof raw === "string" && (GRADE_OPTIONS as readonly string[]).includes(raw) ? (raw as Grade) : "";

const parseText = (raw: unknown): string => (typeof raw === "string" ? raw : "");

/** A form of number fields. A field the saved state lacks keeps its default. */
function fields<K extends string>(ranges: Record<K, Range>, defaults: Partial<Record<K, NumField>> = {}): CalcForm<Record<K, NumField>> {
  const keys = Object.keys(ranges) as K[];
  const empty = () => Object.fromEntries(keys.map((k) => [k, defaults[k] ?? ""])) as Record<K, NumField>;
  return {
    empty,
    parse: (raw) => {
      const src = asRecord(raw);
      const out = empty();
      if (src) for (const k of keys) if (k in src) out[k] = clampField(src[k], ranges[k]);
      return out;
    },
  };
}

/** A list of rows. A saved list that isn't a non-empty array becomes the empty list. */
function rows<R>(emptyRow: () => R, parseRow: (raw: unknown) => R, count: number, fixed: boolean): CalcForm<R[]> {
  const empty = () => Array.from({ length: count }, emptyRow);
  return {
    empty,
    parse: (raw) => {
      if (!Array.isArray(raw) || raw.length === 0) return empty();
      // A fixed grid always shows `count` rows; a growable list keeps its length.
      return fixed ? Array.from({ length: count }, (_, i) => parseRow(raw[i])) : raw.map(parseRow);
    },
  };
}

// ── GPA ───────────────────────────────────────────────────────────────────────
export const gpaForm = rows<GpaCourse>(
  () => ({ grade: "", credits: "" }),
  (raw) => {
    const r = asRecord(raw);
    return { grade: parseGrade(r?.grade), credits: clampField(r?.credits, COURSE_CREDITS) };
  },
  12,
  true,
);

// ── CGPA, semester-wise ───────────────────────────────────────────────────────
export const semesterForm = rows<Semester>(
  () => ({ credits: "", gpa: "" }),
  (raw) => {
    const r = asRecord(raw);
    return { credits: clampField(r?.credits, SEM_CREDITS), gpa: clampField(r?.gpa, GPA) };
  },
  12,
  true,
);

// ── Instant CGPA, CGPA estimator, goal tracker ────────────────────────────────
export const instantForm = fields({ target: GPA, current: GPA, creditsCompleted: CREDITS_DONE, creditsThisSem: SEM_CREDITS });
export const estimatorForm = fields({ target: GPA, current: GPA, creditsCompleted: CREDITS_DONE, creditsTaken: SEM_CREDITS });
export const goalForm = fields(
  {
    current: GPA,
    creditsCompleted: CREDITS_DONE,
    target: GPA,
    semsRemaining: { min: 0, max: 14, integer: true },
    creditsPerSem: { min: 0, max: 40 },
  },
  { creditsPerSem: 20 },
);

// ── Attendance ────────────────────────────────────────────────────────────────
export const attendanceFmt1Form = fields({ present: COUNT, absent: COUNT });
export const attendanceFmt2Form = fields({ total: COUNT, present: COUNT, absent: COUNT });

// ── Grade predictor + weightage ───────────────────────────────────────────────
const marks = fields({
  cat1: { min: 0, max: 50 },
  cat2: { min: 0, max: 50 },
  da1: { min: 0, max: 30 },
  da2: { min: 0, max: 30 },
  da3: { min: 0, max: 30 },
  fat: { min: 0, max: 100 },
  additionalLearning: { min: 0, max: 20 },
  labInternal: { min: 0, max: 60 },
  labFat: { min: 0, max: 50 },
  review1: { min: 0, max: 100 },
  review2: { min: 0, max: 100 },
  review3: { min: 0, max: 100 },
});
const SPLIT = ["courseCredits", "theoryCredits", "labCredits", "jcompCredits"] as const;

export const gradePredictorForm: CalcForm<GradePredictorInput> = {
  empty: () => ({ courseCredits: 0, theoryCredits: 0, labCredits: 0, jcompCredits: 0, ...marks.empty() }),
  parse: (raw) => {
    const src = asRecord(raw);
    const split = Object.fromEntries(SPLIT.map((k) => [k, clampField(src?.[k], COURSE_CREDITS) || 0]));
    return { ...(split as Record<(typeof SPLIT)[number], number>), ...marks.parse(raw) };
  },
};

export const weightageForm = fields({ maxOriginal: COUNT, maxWeightage: COUNT, obtained: COUNT });

// ── Semester planner ──────────────────────────────────────────────────────────
export interface PlanCourse {
  name: string;
  credits: NumField;
  grade: Grade | "";
  attended: NumField;
  total: NumField;
}

export const emptyPlanRow = (): PlanCourse => ({ name: "", credits: "", grade: "", attended: "", total: "" });

export const planForm = rows<PlanCourse>(
  emptyPlanRow,
  (raw) => {
    const r = asRecord(raw);
    return {
      name: parseText(r?.name),
      credits: clampField(r?.credits, COURSE_CREDITS),
      grade: parseGrade(r?.grade),
      attended: clampField(r?.attended, COUNT),
      total: clampField(r?.total, COUNT),
    };
  },
  5,
  false,
);

// ── Notes (shares the calc-state store) ───────────────────────────────────────
export const notesForm: CalcForm<{ goal: string; notes: string }> = {
  empty: () => ({ goal: "", notes: "" }),
  parse: (raw) => {
    const r = asRecord(raw);
    return { goal: parseText(r?.goal), notes: parseText(r?.notes) };
  },
};
