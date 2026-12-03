import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { normalizeEmail } from "@/app/shared/forms/normalize";
import { isEmail } from "@/app/shared/forms/validation";
import { hashPassword } from "../server/practice/application/practice";
import {
  migrate,
  openDatabase,
} from "../server/practice/infrastructure/database";
import { LIMITS, MEMBERSHIP_ROLE } from "../shared/practice/contracts";

const COMMAND = {
  migrate: "migrate",
  seed: "seed",
  provision: "provision",
} as const;
const MIN_SEED_PASSWORD_LENGTH = 12;
const DEMO_CLINICS = [
  { slug: "demo-central", name: "VertiVet Central" },
  { slug: "demo-north", name: "VertiVet North" },
] as const;
const DEMO_CLINIC_IDS = DEMO_CLINICS.map(({ slug }) => slug);

function resourceCatalog() {
  const configuration = process.env.VERTIVET_CLINIC_RESOURCES;
  if (!configuration) return undefined;
  const catalog = JSON.parse(configuration) as Record<string, unknown>;
  for (const section of ["rooms", "medications"]) {
    const entries = catalog?.[section];
    const ids = new Set<string>();
    if (!Array.isArray(entries) || entries.length > 100)
      throw new Error("Check the clinic resource catalog.");
    for (const entry of entries) {
      if (
        !entry ||
        typeof entry.id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(entry.id) ||
        ids.has(entry.id) ||
        typeof entry.name !== "string" ||
        !entry.name.trim() ||
        entry.name.length > 160 ||
        (entry.equipment !== undefined &&
          (typeof entry.equipment !== "string" ||
            entry.equipment.length > 400)) ||
        (entry.description !== undefined &&
          (typeof entry.description !== "string" ||
            entry.description.length > 400))
      )
        throw new Error("Check the clinic resource catalog.");
      ids.add(entry.id);
    }
  }
  return { rooms: catalog.rooms, medications: catalog.medications };
}

async function provision(db: Knex) {
  const slug = (process.env.VERTIVET_CLINIC_ID ?? "").trim().toLowerCase();
  const clinicName = (process.env.VERTIVET_CLINIC_NAME ?? "").trim();
  const name = (process.env.VERTIVET_STAFF_NAME ?? "").trim();
  const email = normalizeEmail(process.env.VERTIVET_STAFF_EMAIL ?? "");
  const password = process.env.VERTIVET_STAFF_PASSWORD ?? "";
  const role = process.env.VERTIVET_STAFF_ROLE ?? "administrator";
  if (
    !/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug) ||
    !name ||
    name.length > LIMITS.name ||
    clinicName.length > LIMITS.name ||
    !isEmail(email) ||
    email.length > LIMITS.email ||
    password.length < MIN_SEED_PASSWORD_LENGTH ||
    password.length > LIMITS.password ||
    !["administrator", "veterinarian", "staff"].includes(role)
  )
    throw new Error("Check the clinic and staff provisioning variables.");
  const catalog = resourceCatalog();
  const passwordHash = await hashPassword(password);
  await db.transaction(async (trx) => {
    const clinic = await trx("clinics").where({ slug }).first();
    if (!clinic && (role !== "administrator" || !clinicName))
      throw new Error("A new clinic needs a name and an administrator.");
    const clinicId = clinic?.id ?? randomUUID();
    if (!clinic)
      await trx("clinics").insert({ id: clinicId, slug, name: clinicName });
    if (await trx("users").where({ email }).first())
      throw new Error(
        "This staff email already exists. Provisioning never overwrites an existing login.",
      );
    const userId = randomUUID();
    await trx("users").insert({
      id: userId,
      email,
      name,
      password_hash: passwordHash,
    });
    await trx("memberships").insert({
      clinic_id: clinicId,
      user_id: userId,
      role,
    });
    if (catalog)
      await trx("clinic_resources")
        .insert({ clinic_id: clinicId, catalog: JSON.stringify(catalog) })
        .onConflict("clinic_id")
        .merge(["catalog"]);
  });
  console.log(`Provisioned ${role} for clinic ${slug}.`);
}

async function setup() {
  const command = process.argv[2];
  if (
    command !== COMMAND.migrate &&
    command !== COMMAND.seed &&
    command !== COMMAND.provision
  )
    throw new Error("Use migrate, seed, or provision.");
  const db = openDatabase();
  try {
    await migrate(db);
    if (command === COMMAND.migrate) {
      console.log("Practice database migrations are up to date.");
      return;
    }
    if (command === COMMAND.provision) {
      await provision(db);
      return;
    }
    const email = normalizeEmail(process.env.VERTIVET_SEED_EMAIL ?? "");
    const password = process.env.VERTIVET_SEED_PASSWORD;
    if (
      !email ||
      !isEmail(email) ||
      email.length > LIMITS.email ||
      !password ||
      password.length < MIN_SEED_PASSWORD_LENGTH ||
      password.length > LIMITS.password
    ) {
      throw new Error(
        `Set VERTIVET_SEED_EMAIL and VERTIVET_SEED_PASSWORD (${MIN_SEED_PASSWORD_LENGTH}–${LIMITS.password} characters).`,
      );
    }
    const passwordHash = await hashPassword(password);
    await db.transaction(async (trx) => {
      const existing = await trx("users").where({ email }).first();
      const userId = existing?.id ?? randomUUID();
      if (existing) {
        if (
          await trx("memberships")
            .where({ user_id: userId })
            .whereNotIn("clinic_id", DEMO_CLINIC_IDS)
            .first()
        ) {
          throw new Error(
            "Choose a seed email that does not belong to a non-demo clinic.",
          );
        }
        await trx("users")
          .where({ id: userId })
          .update({ password_hash: passwordHash });
        await trx("sessions").where({ user_id: userId }).delete();
      } else
        await trx("users").insert({
          id: userId,
          email,
          name: "Demo Clinician",
          password_hash: passwordHash,
        });
      for (const clinic of DEMO_CLINICS) {
        const { slug } = clinic;
        await trx("clinics")
          .insert({ id: slug, ...clinic })
          .onConflict("id")
          .ignore();
        await trx("memberships")
          .insert({
            clinic_id: slug,
            user_id: userId,
            role: MEMBERSHIP_ROLE.administrator,
          })
          .onConflict(["clinic_id", "user_id"])
          .ignore();
      }
    });
    console.log(
      `Demo clinics ready. Sign in with ${DEMO_CLINIC_IDS.join(" or ")} and the supplied credentials.`,
    );
  } finally {
    await db.destroy();
  }
}

setup().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Database setup failed.",
  );
  process.exitCode = 1;
});
