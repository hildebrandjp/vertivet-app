import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MEMBERSHIP_ROLE,
  WORKSPACE_PAGE_SIZE,
} from "../../../shared/practice/contracts";
import { hashPassword, practice } from "../application/practice";
import { runPracticeGraphQL } from "../graphql/schema";
import { IN_MEMORY_DATABASE, migrate, openDatabase } from "./database";
import { knexPracticeStore } from "./store";

test("SQLite and GraphQL isolate clinic data and revoke sessions", async () => {
  const db = openDatabase(IN_MEMORY_DATABASE);
  try {
    await migrate(db);
    await migrate(db);
    await db("clinics").insert([
      { id: "a", slug: "alpha", name: "Alpha" },
      { id: "b", slug: "beta", name: "Beta" },
    ]);
    const password = "fixture-password";
    await db("users").insert({
      id: "u",
      email: "staff@example.test",
      name: "Staff",
      password_hash: await hashPassword(password),
    });
    await db("memberships").insert([
      { clinic_id: "a", user_id: "u", role: MEMBERSHIP_ROLE.staff },
      { clinic_id: "b", user_id: "u", role: MEMBERSHIP_ROLE.staff },
    ]);
    const service = practice(knexPracticeStore(db));
    const alpha = await service.signIn("alpha", "staff@example.test", password);
    const beta = await service.signIn("beta", "staff@example.test", password);
    await assert.rejects(
      service.signIn("other", "staff@example.test", password),
      /Invalid clinic or credentials/,
    );

    const write = await runPracticeGraphQL(
      service,
      {
        query:
          'mutation { registerPatient(name:"Luna", species:dog, owner:"Owner", email:"owner@example.test") { id } }',
      },
      alpha,
    );
    assert.equal(write.result.errors, undefined);
    const patient = await db("patients").where({ clinic_id: "a" }).first();
    assert(patient);
    const read = await runPracticeGraphQL(
      service,
      { query: "{ me { clinic } patients { name } }" },
      beta,
    );
    assert.equal(read.result.errors, undefined);
    assert.deepEqual(JSON.parse(JSON.stringify(read.result)), {
      data: { me: { clinic: "Beta" }, patients: [] },
    });

    const startsAt = new Date(Date.now() + 86_400_000).toISOString();
    const book = {
      query:
        'mutation($id:ID!,$time:String!){bookAppointment(patientId:$id, startsAt:$time, reason:"Checkup"){id}}',
      variables: { id: patient.id, time: startsAt },
    };
    assert.match(
      (await runPracticeGraphQL(service, book, beta)).result.errors?.[0]
        .message ?? "",
      /unavailable/,
    );
    assert.equal(
      (await runPracticeGraphQL(service, book, alpha)).result.errors,
      undefined,
    );
    assert.match(
      (await runPracticeGraphQL(service, book, alpha)).result.errors?.[0]
        .message ?? "",
      /already booked/,
    );
    await assert.rejects(
      db("appointments").insert({
        clinic_id: "b",
        id: "wrong",
        patient_id: patient.id,
        starts_at: startsAt,
        reason: "Checkup",
      }),
      /FOREIGN KEY/,
    );

    await db("patients").insert(
      Array.from({ length: WORKSPACE_PAGE_SIZE }, (_, index) => ({
        clinic_id: "a",
        id: `extra-${index}`,
        client_id: patient.client_id,
        name: `Patient ${String(index).padStart(2, "0")}`,
        species: "dog",
      })),
    );
    const current = await service.member(alpha);
    assert(current);
    const first = await service.workspace(current, 0, 0);
    const second = await service.workspace(current, WORKSPACE_PAGE_SIZE, 0);
    assert.equal(first.patients.items.length, WORKSPACE_PAGE_SIZE);
    assert.equal(first.patients.hasMore, true);
    assert.deepEqual(
      second.patients.items.map(({ name }) => name),
      [`Patient ${String(WORKSPACE_PAGE_SIZE - 1).padStart(2, "0")}`],
    );
    assert.equal(second.patients.hasMore, false);
    const otherClinic = await service.member(beta);
    assert(otherClinic);
    const otherWorkspace = await service.workspace(otherClinic, 0, 0);
    const laterAppointments = await service.workspace(
      current,
      0,
      WORKSPACE_PAGE_SIZE,
    );
    assert.equal(first.upcomingNotifications.length, 1);
    assert.deepEqual(
      laterAppointments.upcomingNotifications,
      first.upcomingNotifications,
    );
    assert.equal(laterAppointments.appointments.items.length, 0);
    assert.equal(otherWorkspace.upcomingNotifications.length, 0);
    assert.notEqual(first.notificationScope, otherWorkspace.notificationScope);

    const anonymous = await runPracticeGraphQL(service, {
      query: "{ workspace { member { clinic } } }",
    });
    assert.deepEqual(JSON.parse(JSON.stringify(anonymous.result)), {
      data: { workspace: null },
    });

    const signInAgain = {
      query:
        'mutation($password:String!) { signIn(clinic:"alpha",email:"staff@example.test",password:$password) }',
      variables: { password },
    };
    const activeLogin = await runPracticeGraphQL(service, signInAgain, alpha);
    assert.match(
      activeLogin.result.errors?.[0]?.message ?? "",
      /sign out before signing in again/i,
    );
    assert.equal(activeLogin.nextToken, undefined);
    assert(await service.member(alpha));

    await db("sessions").where({ clinic_id: "a" }).update({
      expires_at: "2000-01-01T00:00:00.000Z",
    });
    assert.equal(await service.member(alpha), undefined);
    const afterExpiry = await runPracticeGraphQL(service, signInAgain, alpha);
    assert.equal(afterExpiry.result.errors, undefined);
    assert(afterExpiry.nextToken);
    assert(await service.member(afterExpiry.nextToken));

    const replacement = await service.signIn(
      "alpha",
      "staff@example.test",
      password,
      afterExpiry.nextToken,
    );
    assert.equal(await service.member(afterExpiry.nextToken), undefined);
    assert(await service.member(replacement));

    const rejectedMutation = await runPracticeGraphQL(
      service,
      {
        query:
          "mutation { ... on Mutation { first: signOut second: signOut } }",
      },
      replacement,
    );
    assert.equal(
      rejectedMutation.result.errors?.[0]?.message,
      "Send one mutation field per request.",
    );
    assert.equal(rejectedMutation.nextToken, undefined);
    assert(await service.member(replacement));

    const logout = await runPracticeGraphQL(
      service,
      { query: "mutation { signOut }" },
      replacement,
    );
    assert.equal(logout.nextToken, null);
    assert.equal(await service.member(replacement), undefined);
    assert(await service.member(beta));
  } finally {
    await db.destroy();
  }
});
