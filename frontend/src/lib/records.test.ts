import { describe, expect, it } from "vitest";

import {
  buildEmergencySummary,
  emptyRecord,
  summarize,
  type AllergyData,
  type MedicationData,
  type ProfileData,
  type RecordData,
  type RecordType
} from "./records";

function groups(overrides: Partial<Record<RecordType, RecordData[]>> = {}) {
  return {
    profile: [],
    allergy: [],
    condition: [],
    medication: [],
    observation: [],
    ...overrides
  } as Record<RecordType, RecordData[]>;
}

describe("emptyRecord", () => {
  it("returns the expected defaults", () => {
    expect(emptyRecord("profile")).toEqual({
      name: "",
      birthdate: "",
      bloodType: "",
      phone: ""
    });
    expect(emptyRecord("allergy")).toMatchObject({ severity: "medium" });
    expect(emptyRecord("condition")).toMatchObject({ status: "active" });
    expect(emptyRecord("medication")).toMatchObject({ name: "", dose: "" });
    expect(emptyRecord("observation")).toMatchObject({ kind: "", value: "" });
  });
});

describe("summarize", () => {
  it("formats a profile", () => {
    const profile: ProfileData = {
      name: "Awa Diop",
      birthdate: "1990-04-02",
      bloodType: "O+",
      phone: "+221770000000"
    };
    expect(summarize("profile", profile)).toEqual({
      title: "Awa Diop",
      subtitle: "Groupe O+ · 1990-04-02"
    });
  });

  it("formats an allergy", () => {
    const allergy: AllergyData = {
      name: "Pollen",
      severity: "high",
      reaction: "Asthme",
      notes: ""
    };
    expect(summarize("allergy", allergy)).toEqual({
      title: "Pollen",
      subtitle: "high · Asthme"
    });
  });

  it("formats a medication", () => {
    const medication: MedicationData = {
      name: "Metformine",
      dose: "500 mg",
      frequency: "2x/jour",
      start: "",
      end: "",
      notes: ""
    };
    expect(summarize("medication", medication)).toEqual({
      title: "Metformine",
      subtitle: "500 mg · 2x/jour"
    });
  });

  it("falls back to a label when the main field is empty", () => {
    expect(summarize("observation", emptyRecord("observation")).title).toBe("Mesure");
  });
});

describe("buildEmergencySummary", () => {
  it("carries the profile and every category", () => {
    const profile: ProfileData = {
      name: "Awa",
      birthdate: "",
      bloodType: "A+",
      phone: ""
    };
    const allergy: AllergyData = {
      name: "Arachide",
      severity: "high",
      reaction: "",
      notes: ""
    };
    const summary = buildEmergencySummary(
      groups({ profile: [profile], allergy: [allergy] })
    );

    expect(summary.kind).toBe("samawer.emergency");
    expect(summary.version).toBe(1);
    expect(summary.profile).toEqual(profile);
    expect(summary.allergies).toEqual([allergy]);
    expect(summary.conditions).toEqual([]);
    expect(Number.isNaN(Date.parse(summary.generatedAt))).toBe(false);
  });

  it("returns a null profile when none exists", () => {
    expect(buildEmergencySummary(groups()).profile).toBeNull();
  });
});
