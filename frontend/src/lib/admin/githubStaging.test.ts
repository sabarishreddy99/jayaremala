import { describe, expect, it } from "vitest";
import { applyStaged, stagePatchInto, type Staged } from "./githubStaging";

const PROFILE = "backend/data/knowledge/profile.json";

describe("applyStaged (what Publish all commits)", () => {
  const onMain = { name: "Jaya", tagline: "Engineer", now: { building: "x" }, availability: { open: true } };

  it("applies a patch over the file as it is on main, keeping every other key", () => {
    expect(applyStaged(onMain, { data: { tagline: "New", hero: { a: 1 } }, message: "m", patch: true }))
      .toEqual({ name: "Jaya", tagline: "New", now: { building: "x" }, availability: { open: true }, hero: { a: 1 } });
  });

  it("does not change the copy it read", () => {
    applyStaged(onMain, { data: { tagline: "New" }, message: "m", patch: true });
    expect(onMain.tagline).toBe("Engineer");
  });

  it("replaces the file with a whole-file edit", () => {
    const list = [{ role: "SWE" }];
    expect(applyStaged(onMain, { data: list, message: "m" })).toBe(list);
  });
});

describe("stagePatchInto (what staging a patch records)", () => {
  it("stages a first patch as a patch", () => {
    expect(stagePatchInto({}, PROFILE, { name: "A" }, "profile"))
      .toEqual({ [PROFILE]: { data: { name: "A" }, message: "profile", patch: true } });
  });

  it("merges a second patch for the same file and joins the messages", () => {
    const one = stagePatchInto({}, PROFILE, { name: "A", tagline: "t" }, "profile");
    expect(stagePatchInto(one, PROFILE, { tagline: "u", now: {} }, "now")[PROFILE])
      .toEqual({ data: { name: "A", tagline: "u", now: {} }, message: "profile; now", patch: true });
  });

  it("folds a patch into a staged whole-file edit, which stays whole-file", () => {
    const staged: Staged = { [PROFILE]: { data: { name: "A", tagline: "t" }, message: "raw json" } };
    expect(stagePatchInto(staged, PROFILE, { tagline: "u" }, "profile")[PROFILE])
      .toEqual({ data: { name: "A", tagline: "u" }, message: "raw json; profile" });
  });

  it("leaves other staged files alone", () => {
    const other = { data: [1], message: "exp" };
    expect(stagePatchInto({ "experience.json": other }, PROFILE, { name: "A" }, "p")["experience.json"]).toBe(other);
  });
});
