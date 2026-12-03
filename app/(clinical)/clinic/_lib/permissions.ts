import type { Clinician } from "@/app/shared/server/clinical-session";
import type { ClinicalChange, ClinicalEntry, ClinicalPatient } from "./model";

export type ClinicalRole = Clinician["role"];

export const CLINICAL_ROLES = {
  veterinarian: "Veterinarian",
  clinic_staff: "Clinic Staff",
  clinic_admin: "Clinic Administrator",
} satisfies Record<ClinicalRole, string>;

type Permission =
  | "frontDesk"
  | "clinicalCare"
  | "managePractice"
  | "exportClients"
  | "editProfile";

const ACCESS: Record<ClinicalRole, readonly Permission[]> = {
  veterinarian: ["frontDesk", "clinicalCare", "editProfile"],
  clinic_staff: ["frontDesk", "editProfile"],
  clinic_admin: ["frontDesk", "managePractice", "exportClients", "editProfile"],
};

const COMMAND_PERMISSION = {
  intake: "frontDesk",
  client_intake: "frontDesk",
  client_update: "frontDesk",
  microchip: "frontDesk",
  walk_in: "frontDesk",
  call: "frontDesk",
  check_in: "frontDesk",
  start_exam: "clinicalCare",
  complete_exam: "clinicalCare",
  note: "clinicalCare",
  prescription: "clinicalCare",
  lab: "clinicalCare",
} satisfies Record<ClinicalChange["kind"], Permission>;

export function hasClinicalPermission(
  role: ClinicalRole,
  permission: Permission,
) {
  return ACCESS[role]?.includes(permission) ?? false;
}

export function canApplyClinicalChange(
  role: ClinicalRole,
  kind: ClinicalChange["kind"],
) {
  return hasClinicalPermission(role, COMMAND_PERMISSION[kind]);
}

// Operational views still need patient identities and vaccination status.
export function scopeClinicalRecords<
  T extends { patients: ClinicalPatient[]; entries: ClinicalEntry[] },
>(role: ClinicalRole, data: T): T {
  if (hasClinicalPermission(role, "clinicalCare")) return data;
  return {
    ...data,
    entries: [],
    patients: data.patients.map(({ vitals: _vitals, ...patient }) => patient),
  };
}
