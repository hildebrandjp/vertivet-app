import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ClinicalRole,
  canApplyClinicalChange,
  hasClinicalPermission,
  scopeClinicalRecords,
} from "./permissions";

const roles: ClinicalRole[] = ["veterinarian", "clinic_staff", "clinic_admin"];

test("clinical authority and practice administration stay separate", () => {
  for (const role of roles) {
    assert.equal(
      hasClinicalPermission(role, "clinicalCare"),
      role === "veterinarian",
    );
    assert.equal(
      hasClinicalPermission(role, "managePractice"),
      role === "clinic_admin",
    );
    assert.equal(
      hasClinicalPermission(role, "exportClients"),
      role === "clinic_admin",
    );
    assert.ok(hasClinicalPermission(role, "editProfile"));
    for (const kind of ["note", "prescription", "lab"] as const) {
      assert.equal(canApplyClinicalChange(role, kind), role === "veterinarian");
    }
    for (const kind of [
      "intake",
      "client_intake",
      "client_update",
      "microchip",
      "call",
      "walk_in",
    ] as const) {
      assert.ok(canApplyClinicalChange(role, kind));
    }
  }
});

test("operational views strip clinical entries and vitals", () => {
  const patient = {
    id: "pet",
    name: "Example Pet",
    breed: "",
    owner: "Example Owner",
    vitals: { weightKg: 24, temperatureF: 101, heartRate: 110 },
  };
  const data = {
    patients: [patient],
    entries: [
      { id: "note", patientId: patient.id, kind: "note", text: "Example note" },
    ] as const,
  };
  const source = { ...data, entries: [...data.entries] };
  assert.equal(scopeClinicalRecords("veterinarian", source), source);
  for (const role of ["clinic_staff", "clinic_admin"] as const) {
    const scoped = scopeClinicalRecords(role, source);
    assert.deepEqual(scoped.entries, []);
    assert.equal(scoped.patients[0].name, patient.name);
    assert.equal("vitals" in scoped.patients[0], false);
  }
  assert.equal(source.patients[0].vitals, patient.vitals);
});
