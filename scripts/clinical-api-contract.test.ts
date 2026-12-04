import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { PracticeOverview } from "../app/(clinical)/clinic/_lib/model";
import {
  type ClinicalRole,
  hasClinicalPermission,
} from "../app/(clinical)/clinic/_lib/permissions";
import type {
  RegistryOwner,
  RegistryPage,
} from "../app/(clinical)/clinic/_lib/registry";

import type {
  PracticeOperations,
  PracticeSettings,
} from "../app/(clinical)/clinic/_lib/settings";

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} to a staging fixture value.`);
  return value;
}

const base = new URL(required("VERTIVET_STAGING_API_URL"));
assert.ok(
  base.protocol === "https:" ||
    (base.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)),
  "Use HTTPS for a remote staging API.",
);
assert.ok(
  !base.username && !base.password,
  "Use test account tokens, not URL credentials.",
);

const roles = {
  VET: "veterinarian",
  STAFF: "clinic_staff",
  ADMIN: "clinic_admin",
} as const satisfies Record<string, ClinicalRole>;

const clinics = (["A", "B"] as const).map((clinic) => ({
  clinic,
  patientId: required(`VERTIVET_${clinic}_PATIENT_ID`),
  patientQuery: required(`VERTIVET_${clinic}_PATIENT_QUERY`),
  ownerId: required(`VERTIVET_${clinic}_OWNER_ID`),
  accounts: Object.entries(roles).map(([label, role]) => ({
    role,
    token: required(`VERTIVET_${clinic}_${label}_TOKEN`),
  })),
}));
const [clinicA, clinicB] = clinics;
assert.ok(
  clinicA.patientId !== clinicB.patientId &&
    clinicA.patientQuery !== clinicB.patientQuery &&
    clinicA.ownerId !== clinicB.ownerId,
  "Seed distinct patient and owner fixtures in each clinic.",
);
assert.equal(
  new Set(clinics.flatMap(({ accounts }) => accounts.map(({ token }) => token)))
    .size === 6,
  true,
  "Provide six distinct test account tokens.",
);

function apiUrl(path: string) {
  const root = new URL(base);
  root.pathname = root.pathname.replace(/\/?$/, "/");
  return new URL(path.slice(1), root);
}

async function read(path: string, token?: string) {
  return fetch(apiUrl(path), {
    headers: token
      ? { Accept: "application/json", Authorization: `Bearer ${token}` }
      : { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
}

async function expectStatus(response: Response, status: number) {
  await response.body?.cancel();
  assert.equal(response.status, status);
}

async function readJson<T>(path: string, token: string): Promise<T> {
  const response = await read(path, token);
  assert.equal(response.status, 200, path);
  return response.json() as Promise<T>;
}

function registryPath(query: string) {
  return `/clinical/registry?${new URLSearchParams({
    tab: "all",
    page: "1",
    pageSize: "6",
    q: query,
  })}`;
}

function assertNoCareData(data: Pick<RegistryPage, "patients" | "entries">) {
  assert.equal(
    data.entries?.length ?? 0,
    0,
    "Clinical entries must be scoped by role.",
  );
  assert.ok(
    data.patients.every(({ vitals }) => !vitals),
    "Vitals must be scoped by role.",
  );
}

const ordersPath = "/clinical/diagnostics?status=all&q=&page=1&pageSize=4";
const exportPath = "/clinical/registry/clients";

test("clinical REST endpoints require authentication", async () => {
  for (const path of [
    "/clinical/overview",
    registryPath(clinicA.patientQuery),
    ordersPath,
    exportPath,
    "/clinical/settings",
  ]) {
    await expectStatus(await read(path), 401);
  }
});

for (const [own, other] of [
  [clinicA, clinicB],
  [clinicB, clinicA],
]) {
  for (const { role, token } of own.accounts) {
    test(`clinic ${own.clinic} / ${role} can access its own operational records only`, async () => {
      const me = await readJson<{ role: string }>("/me", token);
      assert.equal(me.role, role, "The test account has the expected role.");

      const ownPage = await readJson<RegistryPage>(
        registryPath(own.patientQuery),
        token,
      );
      assert.ok(
        ownPage.patients.some(({ id }) => id === own.patientId),
        "Missing own patient fixture.",
      );
      const foreignPage = await readJson<RegistryPage>(
        registryPath(other.patientQuery),
        token,
      );
      assert.equal(
        foreignPage.total,
        0,
        "Foreign fixture must not match the patient search.",
      );
      assert.equal(
        foreignPage.patients.length,
        0,
        "Foreign patient list must be empty.",
      );

      const overview = await readJson<PracticeOverview>(
        "/clinical/overview",
        token,
      );
      assert.ok(
        overview.patients.every(({ id }) => id !== other.patientId),
        "Foreign patient in overview.",
      );
      if (!hasClinicalPermission(role, "clinicalCare")) {
        assertNoCareData(ownPage);
        assertNoCareData(overview);
      }
      await expectStatus(await read("/clinical/settings", token), 200);
    });

    test(`clinic ${own.clinic} / ${role} has the expected diagnostics and export rights`, async () => {
      await expectStatus(
        await read(ordersPath, token),
        hasClinicalPermission(role, "clinicalCare") ? 200 : 403,
      );
      if (hasClinicalPermission(role, "exportClients")) {
        const owners = await readJson<RegistryOwner[]>(exportPath, token);
        assert.ok(
          owners.some(({ id }) => id === own.ownerId),
          "Missing own owner fixture.",
        );
        assert.ok(
          owners.every(({ id }) => id !== other.ownerId),
          "Foreign owner in directory export.",
        );
      } else {
        await expectStatus(await read(exportPath, token), 403);
      }
    });
  }
}

const runWriteChecks = process.env.VERTIVET_STAGING_WRITE_CHECKS === "1";

async function sendJson(
  path: string,
  method: "POST" | "PATCH",
  token: string,
  payload: object,
) {
  const response = await fetch(apiUrl(path), {
    method,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  await response.body?.cancel();
  return response.status;
}

function sendNote(token: string, patientId: string, text: string) {
  return sendJson("/clinical/commands", "POST", token, {
    kind: "note",
    patientId,
    text,
  });
}

const settingsPath = "/clinical/settings";

async function readOperations(token: string) {
  const { operations } = await readJson<PracticeSettings>(settingsPath, token);
  assert.equal(
    typeof operations?.audioAlert,
    "boolean",
    "Seed valid practice settings.",
  );
  return operations;
}

function saveOperations(token: string, operations: PracticeOperations) {
  return sendJson(settingsPath, "PATCH", token, { operations });
}

for (const [own, other] of [
  [clinicA, clinicB],
  [clinicB, clinicA],
]) {
  test(
    `clinic ${own.clinic} / exam-note writes enforce role and clinic scope`,
    { skip: !runWriteChecks },
    async () => {
      const [vet, ...nonVeterinarians] = own.accounts;
      const otherVet = other.accounts[0];
      const accepted = `VertiVet staging contract test ${randomUUID()}`;
      const denied = `VertiVet staging denied-write check ${randomUUID()}`;

      const status = await sendNote(vet.token, own.patientId, accepted);
      assert.ok(
        status === 200 || status === 201 || status === 204,
        "An authorized note must succeed.",
      );

      for (const { token } of nonVeterinarians) {
        assert.equal(await sendNote(token, own.patientId, denied), 403);
      }
      const foreignStatus = await sendNote(vet.token, other.patientId, denied);
      assert.ok(
        foreignStatus === 403 || foreignStatus === 404,
        "A cross-clinic note must be denied.",
      );

      const ownPage = await readJson<RegistryPage>(
        registryPath(own.patientQuery),
        vet.token,
      );
      const foreignPage = await readJson<RegistryPage>(
        registryPath(other.patientQuery),
        otherVet.token,
      );
      assert.ok(
        ownPage.entries.some(
          ({ patientId, text }) =>
            patientId === own.patientId && text === accepted,
        ),
        "The veterinarian's accepted note must be visible in the chart.",
      );
      assert.ok(
        [...ownPage.entries, ...foreignPage.entries].every(
          ({ text }) => text !== denied,
        ),
        "Denied notes must not be persisted.",
      );
    },
  );
}

for (const [own, other] of [
  [clinicA, clinicB],
  [clinicB, clinicA],
]) {
  test(
    `clinic ${own.clinic} / practice settings writes require an administrator and stay within the clinic`,
    { skip: !runWriteChecks },
    async () => {
      const [vet, staff, admin] = own.accounts;
      const otherAdmin = other.accounts[2];
      const original = await readOperations(admin.token);
      const otherOriginal = await readOperations(otherAdmin.token);
      const updated = { ...original, audioAlert: !original.audioAlert };
      let writeAttempted = false;

      try {
        for (const { token } of [vet, staff]) {
          writeAttempted = true;
          assert.equal(await saveOperations(token, updated), 403);
          assert.deepEqual(await readOperations(admin.token), original);
        }

        const status = await saveOperations(admin.token, updated);
        assert.ok(
          [200, 204].includes(status),
          "Administrator settings update must succeed.",
        );
        assert.deepEqual(await readOperations(admin.token), updated);
        assert.deepEqual(await readOperations(otherAdmin.token), otherOriginal);
      } finally {
        if (writeAttempted) {
          const current = await readOperations(admin.token);
          if (current.audioAlert !== original.audioAlert) {
            // Preserve any unrelated settings while restoring the fixture toggle.
            const status = await saveOperations(admin.token, {
              ...current,
              audioAlert: original.audioAlert,
            });
            assert.ok(
              [200, 204].includes(status),
              "Could not restore the fixture audio-alert setting.",
            );
          }
          assert.equal(
            (await readOperations(admin.token)).audioAlert,
            original.audioAlert,
          );
        }
      }
    },
  );
}
