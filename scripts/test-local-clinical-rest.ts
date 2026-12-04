import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { clinicDay } from "../server/clinical-rest/front-desk";
import { issuePasswordResets } from "../server/clinical-rest/recovery";
import {
  hashPassword,
  practice,
} from "../server/practice/application/practice";
import {
  migrate,
  openDatabase,
} from "../server/practice/infrastructure/database";
import { knexPracticeStore } from "../server/practice/infrastructure/store";

async function seed(filename: string) {
  const database = openDatabase(filename);
  const fixtures: Record<string, string> = {};
  try {
    await migrate(database);
    const password = randomUUID();
    const passwordHash = await hashPassword(password);
    const service = practice(knexPracticeStore(database));
    const roles = {
      VET: "veterinarian",
      STAFF: "staff",
      ADMIN: "administrator",
    } as const;
    for (const label of ["A", "B"]) {
      const clinicId = `test-${label.toLowerCase()}`;
      const ownerId = `owner-${label}`;
      const patientId = `patient-${label}`;
      const patientName = `Staging test pet ${label}`;
      await database("clinics").insert({
        id: clinicId,
        slug: clinicId,
        name: `Test Clinic ${label}`,
      });
      await database("clients").insert({
        clinic_id: clinicId,
        id: ownerId,
        name: `Test Owner ${label}`,
      });
      await database("patients").insert({
        clinic_id: clinicId,
        id: patientId,
        client_id: ownerId,
        name: patientName,
        species: "dog",
      });
      fixtures[`VERTIVET_${label}_PATIENT_ID`] = patientId;
      fixtures[`VERTIVET_${label}_PATIENT_QUERY`] = patientName;
      fixtures[`VERTIVET_${label}_OWNER_ID`] = ownerId;
      for (const [key, role] of Object.entries(roles)) {
        const id = `${clinicId}-${role}`;
        const email = `${id}@example.test`;
        await database("users").insert({
          id,
          email,
          name: `Test ${key}`,
          password_hash: passwordHash,
        });
        await database("memberships").insert({
          clinic_id: clinicId,
          user_id: id,
          role,
        });
        fixtures[`VERTIVET_${label}_${key}_TOKEN`] = await service.signIn(
          clinicId,
          email,
          password,
        );
        if (label === "A" && key === "VET") {
          fixtures.LOCAL_TEST_CLINIC = clinicId;
          fixtures.LOCAL_TEST_CLINIC_EMAIL = email;
          fixtures.LOCAL_TEST_CLINIC_PASSWORD = password;
        }
      }
    }
    return fixtures;
  } finally {
    await database.destroy();
  }
}

async function verifyPortalAccounts(
  base: string,
  fixtures: Record<string, string>,
  filename: string,
) {
  async function send(
    path: string,
    body?: object,
    token?: string,
    method = body ? "POST" : "GET",
  ) {
    return fetch(new URL(path, base), {
      method,
      headers: {
        ...(body && { "Content-Type": "application/json" }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  }

  const password = randomUUID();
  const tokens: string[] = [];
  for (const label of ["A", "B"]) {
    const email = `owner-${label.toLowerCase()}@example.test`;
    const account = {
      email,
      password,
      firstName: "Test",
      lastName: `Owner ${label}`,
    };
    assert.equal((await send("auth/register", account)).status, 201);
    assert.equal(
      (await send("auth/login", { email, password: "wrong", portal: "owner" }))
        .status,
      401,
    );
    const response = await send("auth/login", {
      email,
      password,
      portal: "owner",
    });
    assert.equal(response.status, 200);
    const { token } = await response.json();
    assert.match(token, /^[a-f0-9]{64}$/);
    tokens.push(token);
    const identity = await send("me", undefined, token);
    assert.equal((await identity.json()).role, "owner");
    assert.equal(
      (await send("clinical/overview", undefined, token)).status,
      403,
    );
  }
  const [first, second] = tokens;
  const pet = {
    name: "Owner A pet",
    species: "dog",
    breed: "Mixed",
    birthDate: "2021-01-01",
  };
  assert.equal((await send("pets", pet, first)).status, 201);
  const pets = await (await send("pets", undefined, first)).json();
  assert.equal(pets.length, 1);
  assert.equal(pets[0].name, pet.name);
  assert.deepEqual(await (await send("pets", undefined, second)).json(), []);

  const clinicalLogin = await send("auth/login", {
    portal: "clinic",
    clinic: fixtures.LOCAL_TEST_CLINIC,
    email: fixtures.LOCAL_TEST_CLINIC_EMAIL,
    password: fixtures.LOCAL_TEST_CLINIC_PASSWORD,
  });
  assert.equal(clinicalLogin.status, 200);
  const { token: clinician } = await clinicalLogin.json();
  assert.equal(
    (await (await send("me", undefined, clinician)).json()).role,
    "veterinarian",
  );
  assert.equal((await send("pets", undefined, clinician)).status, 403);
  const staff = fixtures.VERTIVET_A_STAFF_TOKEN;
  const otherVet = fixtures.VERTIVET_B_VET_TOKEN;
  const petId = pets[0].id;
  const { id: foreignPetId } = await (
    await send("pets", { ...pet, name: "Owner B pet" }, second)
  ).json();
  const date = clinicDay(new Date(Date.now() + 2 * 86400_000));
  const serviceId = "test-consultation";
  const slotPath = `availability?${new URLSearchParams({ date, serviceId })}`;
  const slots = await (await send(slotPath, undefined, first)).json();
  const [firstSlot, secondSlot] = slots
    .filter(({ available }: { available: boolean }) => available)
    .filter(({ time }: { time: string }) => ["09:00", "11:00"].includes(time));
  assert.ok(firstSlot && secondSlot, "Expected two available fixture slots.");
  const booking = {
    petId,
    serviceId,
    date,
    time: firstSlot.time,
    notes: "Routine follow-up",
  };
  const [booked, duplicate] = await Promise.all([
    send("appointments", booking, first),
    send("appointments", { ...booking, petId: foreignPetId }, second),
  ]);
  assert.deepEqual([booked.status, duplicate.status].sort(), [201, 409]);
  const successfulOwner = booked.status === 201 ? first : second;
  const unsuccessfulOwner = successfulOwner === first ? second : first;
  const { id: bookingId } = await (booked.status === 201
    ? booked
    : duplicate
  ).json();
  const bookedPetName = successfulOwner === first ? pet.name : "Owner B pet";
  assert.equal(
    (
      await send(
        `appointments/${bookingId}`,
        { status: "cancelled" },
        unsuccessfulOwner,
        "PATCH",
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await send(
        `appointments/${bookingId}`,
        { date, time: secondSlot.time },
        successfulOwner,
        "PATCH",
      )
    ).status,
    200,
  );
  assert.equal((await send(slotPath, undefined, first)).status, 200);

  const schedule = await (
    await send(`clinical/schedule?from=${date}&to=${date}`, undefined, staff)
  ).json();
  assert.equal(schedule.days[0].visits.length, 1);
  assert.equal(schedule.days[0].visits[0].startsAt, secondSlot.time);
  const patientId = schedule.days[0].visits[0].patientId;
  assert.equal(
    schedule.patients.find(({ id }: { id: string }) => id === patientId).name,
    bookedPetName,
  );

  const command = (body: object, token = clinician) =>
    send("clinical/commands", body, token);
  const walkIn = await command(
    { kind: "walk_in", patient: { id: patientId }, reason: "Clinical pilot" },
    staff,
  );
  assert.equal(walkIn.status, 200);
  const { id: visitId } = await walkIn.json();
  assert.equal((await command({ kind: "call", visitId }, staff)).status, 200);
  assert.equal(
    (await command({ kind: "start_exam", visitId }, staff)).status,
    403,
  );
  assert.equal(
    (await command({ kind: "start_exam", visitId }, otherVet)).status,
    409,
  );
  assert.equal((await command({ kind: "start_exam", visitId })).status, 200);

  const requestOrder = await command({
    kind: "create_order",
    orderKind: "lab",
    patientId,
    title: "Follow-up report",
    notes: "",
  });
  assert.equal(requestOrder.status, 201);
  const { id: orderId } = await requestOrder.json();
  const result = {
    kind: "record_result",
    orderId,
    result: "Follow-up recommended by the veterinarian.",
    outcome: "follow-up",
  };
  assert.equal((await command(result)).status, 200);
  const before = await (await send("pets", undefined, successfulOwner)).json();
  assert.deepEqual(before[0].clinicalRecords, []);
  assert.equal(
    (await command({ kind: "release_result", orderId }, staff)).status,
    403,
  );
  assert.equal(
    (await command({ kind: "release_result", orderId }, otherVet)).status,
    409,
  );
  assert.equal(
    (await command({ kind: "release_result", orderId })).status,
    200,
  );
  assert.equal(
    (await command({ kind: "release_result", orderId })).status,
    409,
  );
  const [withResult] = await (
    await send("pets", undefined, successfulOwner)
  ).json();
  assert.equal(withResult.clinicalRecords[0].summary, result.result);
  assert.equal(withResult.clinicalRecords[0].status, "follow-up");
  assert.deepEqual(
    (await (await send("pets", undefined, unsuccessfulOwner)).json())[0]
      .clinicalRecords,
    [],
  );
  const [notification] = await (
    await send("notifications", undefined, successfulOwner)
  ).json();
  assert.ok(notification.href.endsWith(`/${orderId}`));
  assert.equal((await command({ kind: "complete_exam", visitId })).status, 200);
  assert.equal(
    (
      await send(
        `appointments/${bookingId}`,
        { status: "cancelled" },
        successfulOwner,
        "PATCH",
      )
    ).status,
    200,
  );

  const prescription = await command({
    kind: "create_order",
    orderKind: "prescription",
    patientId,
    title: "Test prescription",
    notes: "Fixture only",
  });
  assert.equal(prescription.status, 201);
  const { id: rxId } = await prescription.json();
  assert.equal(
    (
      await command({
        kind: "activate_prescription",
        orderId: rxId,
        refills: 1,
      })
    ).status,
    200,
  );
  assert.equal(
    (await command({ kind: "authorize_refill", orderId: rxId })).status,
    200,
  );
  assert.equal(
    (await command({ kind: "authorize_refill", orderId: rxId })).status,
    409,
  );
  const orders = await (
    await send("clinical/diagnostics?status=completed", undefined, clinician)
  ).json();
  assert.equal(
    orders.orders.find(({ id }: { id: string }) => id === rxId)
      .refillsRemaining,
    0,
  );
  const auditDatabase = openDatabase(filename);
  try {
    const releases = await auditDatabase("clinical_audit_events").where({
      action: "order.release_result",
      target_id: orderId,
    });
    assert.equal(releases.length, 1);
    assert.equal(releases[0].clinic_id, "test-a");
    assert.equal(releases[0].actor_role, "veterinarian");
  } finally {
    await auditDatabase.destroy();
  }
  console.log(
    "Booking conflict, rescheduling, clinic queue, prescriptions, and owner result release verified.",
  );

  // Exercise the same token issuer used by the mail endpoint without sending live email.
  const database = openDatabase(filename);
  const resets = await issuePasswordResets(
    database,
    "owner-a@example.test",
  ).finally(() => database.destroy());
  assert.equal(resets.length, 1);
  const resetBody = { token: resets[0].token, password: randomUUID() };
  assert.equal(
    (await send("auth/password-reset/confirm", resetBody)).status,
    200,
  );
  assert.equal(
    (await send("auth/password-reset/confirm", resetBody)).status,
    400,
  );
  assert.equal((await send("me", undefined, first)).status, 401);
  assert.equal(
    (
      await send("auth/login", {
        email: "owner-a@example.test",
        password: resetBody.password,
        portal: "owner",
      })
    ).status,
    200,
  );
  const throttledLogin = {
    email: "throttle-fixture@example.test",
    password: "incorrect",
    portal: "owner",
  };
  for (let attempt = 0; attempt < 10; attempt++) {
    assert.equal((await send("auth/login", throttledLogin)).status, 401);
  }
  assert.equal((await send("auth/login", throttledLogin)).status, 429);
  console.log(
    "Single-use password reset, revocation, and sign-in throttling verified.",
  );
  for (const token of [second, clinician]) {
    assert.equal((await send("auth/logout", {}, token)).status, 200);
    assert.equal((await send("me", undefined, token)).status, 401);
  }
  console.log(
    "Owner registration, portal sign-in, pet isolation, and session revocation verified.",
  );
}

async function verifyAuditEvents(filename: string) {
  const database = openDatabase(filename);
  try {
    for (const label of ["A", "B"]) {
      const clinicId = `test-${label.toLowerCase()}`;
      const events = await database("clinical_audit_events").where({
        clinic_id: clinicId,
      });
      const [note] = await database("clinical_notes").where({
        clinic_id: clinicId,
      });
      assert.ok(note, "Expected one authorized note for audit verification.");
      assert.deepEqual(
        events
          .map(({ action, actor_id, target_id }) =>
            [action, actor_id, target_id].join("|"),
          )
          .sort(),
        [
          `note.created|${clinicId}-veterinarian|${note.id}`,
          `client_directory.exported|${clinicId}-administrator|${clinicId}`,
          `settings.updated|${clinicId}-administrator|${clinicId}`,
          `settings.updated|${clinicId}-administrator|${clinicId}`,
        ].sort(),
      );
    }
    console.log("Durable audit records verified for both clinics.");
  } finally {
    await database.destroy();
  }
}

async function testLocalApi() {
  const entry = ".next/standalone/server.js";
  await access(entry).catch(() => {
    throw new Error("Run npm run build before testing the local clinical API.");
  });
  const port = Number(process.env.VERTIVET_LOCAL_TEST_PORT ?? 3098);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error("Choose a valid VERTIVET_LOCAL_TEST_PORT.");

  const directory = await mkdtemp(join(tmpdir(), "vertivet-clinical-rest-"));
  const filename = join(directory, "clinical.sqlite3");
  try {
    const fixtures = await seed(filename);
    const server = spawn(process.execPath, [entry], {
      env: {
        ...process.env,
        HOSTNAME: "127.0.0.1",
        PORT: String(port),
        VERTIVET_DB_PATH: filename,
        VERTIVET_LOCAL_CLINICAL_REST: "1",
        VERTIVET_BOOKING_CLINIC: "test-a",
        VERTIVET_BOOKING_SERVICES: JSON.stringify([
          {
            id: "test-consultation",
            name: "Test Consultation",
            description: "Fixture",
            icon: "consultation",
            durationMinutes: 30,
            priceCents: 1000,
          },
        ]),
      },
      stdio: ["ignore", "ignore", "inherit"],
    });
    const exited = once(server, "exit");
    try {
      const base = `http://127.0.0.1:${port}/api/clinical-rest/`;
      let ready = false;
      for (
        let attempt = 0;
        attempt < 80 && server.exitCode === null;
        attempt++
      ) {
        const response = await fetch(new URL("me", base), {
          headers: { Authorization: `Bearer ${fixtures.VERTIVET_A_VET_TOKEN}` },
          signal: AbortSignal.timeout(1000),
        }).catch(() => null);
        await response?.body?.cancel();
        if (response?.status === 200) {
          ready = true;
          break;
        }
        await delay(250);
      }
      if (!ready) throw new Error("Local clinical REST API did not start.");

      const { LOCAL_TEST_CLINIC_PASSWORD: _password, ...contractFixtures } =
        fixtures;

      const tests = spawn(
        process.execPath,
        ["--import", "tsx", "--test", "scripts/clinical-api-contract.test.ts"],
        {
          env: {
            ...process.env,
            ...contractFixtures,
            VERTIVET_STAGING_API_URL: base,
            VERTIVET_STAGING_WRITE_CHECKS: "1",
          },
          stdio: "inherit",
        },
      );
      const [code] = await once(tests, "exit");
      if (code !== 0)
        throw new Error("Local clinical REST contract checks failed.");
      await verifyAuditEvents(filename);
      await verifyPortalAccounts(base, fixtures, filename);
    } finally {
      server.kill();
      await exited;
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

testLocalApi().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Local clinical API test failed.",
  );
  process.exitCode = 1;
});
