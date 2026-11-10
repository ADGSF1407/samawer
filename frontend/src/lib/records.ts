export type RecordType = "profile" | "allergy" | "condition" | "medication" | "observation";

export const RECORD_TYPES: RecordType[] = [
  "profile",
  "allergy",
  "condition",
  "medication",
  "observation"
];

export interface ProfileData {
  name: string;
  birthdate: string;
  bloodType: string;
  phone: string;
}

export interface AllergyData {
  name: string;
  severity: "low" | "medium" | "high";
  reaction: string;
  notes: string;
}

export interface ConditionData {
  name: string;
  since: string;
  status: "active" | "resolved";
  notes: string;
}

export interface MedicationData {
  name: string;
  dose: string;
  frequency: string;
  start: string;
  end: string;
  notes: string;
}

export interface ObservationData {
  kind: string;
  value: string;
  unit: string;
  measuredAt: string;
  notes: string;
}

export type RecordData =
  | ProfileData
  | AllergyData
  | ConditionData
  | MedicationData
  | ObservationData;

export function emptyRecord(type: RecordType): RecordData {
  switch (type) {
    case "profile":
      return { name: "", birthdate: "", bloodType: "", phone: "" };
    case "allergy":
      return { name: "", severity: "medium", reaction: "", notes: "" };
    case "condition":
      return { name: "", since: "", status: "active", notes: "" };
    case "medication":
      return { name: "", dose: "", frequency: "", start: "", end: "", notes: "" };
    case "observation":
      return { kind: "", value: "", unit: "", measuredAt: "", notes: "" };
  }
}

export function summarize(type: RecordType, data: RecordData): { title: string; subtitle: string } {
  switch (type) {
    case "profile": {
      const profile = data as ProfileData;
      return {
        title: profile.name || "Profil",
        subtitle: [profile.bloodType && `Groupe ${profile.bloodType}`, profile.birthdate]
          .filter(Boolean)
          .join(" · ")
      };
    }
    case "allergy": {
      const allergy = data as AllergyData;
      return {
        title: allergy.name || "Allergie",
        subtitle: [allergy.severity, allergy.reaction].filter(Boolean).join(" · ")
      };
    }
    case "condition": {
      const condition = data as ConditionData;
      return {
        title: condition.name || "Antécédent",
        subtitle: [condition.status, condition.since].filter(Boolean).join(" · ")
      };
    }
    case "medication": {
      const medication = data as MedicationData;
      return {
        title: medication.name || "Traitement",
        subtitle: [medication.dose, medication.frequency].filter(Boolean).join(" · ")
      };
    }
    case "observation": {
      const observation = data as ObservationData;
      return {
        title: observation.kind || "Mesure",
        subtitle: [observation.value, observation.unit, observation.measuredAt]
          .filter(Boolean)
          .join(" · ")
      };
    }
  }
}

export interface EmergencyPayload {
  kind: string;
  version: number;
  generatedAt: string;
  profile: ProfileData | null;
  allergies: AllergyData[];
  conditions: ConditionData[];
  medications: MedicationData[];
  observations: ObservationData[];
}

export function buildEmergencySummary(
  records: Record<RecordType, RecordData[]>
): EmergencyPayload {
  return {
    kind: "samawer.emergency",
    version: 1,
    generatedAt: new Date().toISOString(),
    profile: (records.profile[0] as ProfileData | undefined) ?? null,
    allergies: records.allergy as AllergyData[],
    conditions: records.condition as ConditionData[],
    medications: records.medication as MedicationData[],
    observations: records.observation as ObservationData[]
  };
}
