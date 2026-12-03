import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.alterTable("appointments", (table) => {
    table.string("queue_status").notNullable().defaultTo("scheduled");
    table.string("exam_started_at");
  });
  await db.schema.alterTable("patients", (table) => {
    table.string("breed").notNullable().defaultTo("");
    table.string("chip");
    table.unique(["clinic_id", "chip"]);
  });
  await db.schema.alterTable("clients", (table) => {
    table.string("phone");
    table.string("address");
  });
  await db.schema.createTable("clinic_resources", (table) => {
    table.string("clinic_id").primary().references("clinics.id");
    table.text("catalog").notNullable();
  });
  await db.schema.createTable("clinical_profiles", (table) => {
    table.string("clinic_id").notNullable();
    table.string("user_id").notNullable();
    table.string("title").notNullable();
    table.string("license").notNullable();
    table.primary(["clinic_id", "user_id"]);
    table
      .foreign(["clinic_id", "user_id"])
      .references(["clinic_id", "user_id"])
      .inTable("memberships")
      .onDelete("CASCADE");
  });
  await db.schema.alterTable("owner_appointments", (table) => {
    table.string("clinic_id").nullable().references("clinics.id");
    table.string("service_id");
    table.integer("duration_minutes");
  });
  await db.raw(
    "CREATE UNIQUE INDEX owner_active_slots ON owner_appointments (clinic_id, starts_at) WHERE status IN ('pending', 'confirmed')",
  );
  await db.schema.createTable("clinical_pet_links", (table) => {
    table.string("clinic_id").notNullable();
    table.string("patient_id").notNullable();
    table.string("owner_pet_id").notNullable().references("owner_pets.id");
    table.primary(["clinic_id", "patient_id"]);
    table.unique(["clinic_id", "owner_pet_id"]);
    table
      .foreign(["clinic_id", "patient_id"])
      .references(["clinic_id", "id"])
      .inTable("patients");
  });
  await db.schema.createTable("clinical_orders", (table) => {
    table.string("clinic_id").notNullable();
    table.string("id").notNullable();
    table.string("patient_id").notNullable();
    table.string("kind").notNullable();
    table.string("status").notNullable();
    table.string("title").notNullable();
    table.text("notes").notNullable();
    table.text("result");
    table.string("result_status");
    table.string("clinician").notNullable();
    table.string("ordered_at").notNullable();
    table.string("released_at");
    table.integer("refills_remaining").notNullable().defaultTo(0);
    table.string("released_by");
    table.primary(["clinic_id", "id"]);
    table
      .foreign(["clinic_id", "patient_id"])
      .references(["clinic_id", "id"])
      .inTable("patients");
    table.index(["clinic_id", "patient_id", "status"]);
  });
  await db.schema.createTable("owner_preferences", (table) => {
    table
      .string("owner_id")
      .primary()
      .references("owner_accounts.id")
      .onDelete("CASCADE");
    table.text("preferences").notNullable();
    table.text("avatar_url");
    table.string("saved_at").notNullable();
  });
  await db.schema.createTable("clinic_account_requests", (table) => {
    table.string("id").primary();
    table.string("email").notNullable().index();
    table.text("details").notNullable();
    table.string("created_at").notNullable();
  });
  await db.schema.createTable("portal_password_resets", (table) => {
    table.string("token_hash").primary();
    table.string("account_id").notNullable();
    table.string("portal").notNullable();
    table.string("expires_at").notNullable().index();
    table.unique(["portal", "account_id"]);
  });
  await db.schema.createTable("portal_rate_limits", (table) => {
    table.string("name").primary();
    table.integer("attempts").notNullable();
    table.bigInteger("expires_at").notNullable().index();
  });
}

export async function down(db: Knex) {
  for (const table of [
    "clinic_account_requests",
    "owner_preferences",
    "clinic_resources",
    "clinical_profiles",
    "portal_rate_limits",
    "portal_password_resets",
    "clinical_orders",
    "clinical_pet_links",
  ])
    await db.schema.dropTable(table);
  await db.raw("DROP INDEX owner_active_slots");
  await db.schema.alterTable("owner_appointments", (table) =>
    table.dropColumns("clinic_id", "service_id", "duration_minutes"),
  );
  await db.schema.alterTable("appointments", (table) =>
    table.dropColumns("queue_status", "exam_started_at"),
  );
  await db.schema.alterTable("patients", (table) => {
    table.dropUnique(["clinic_id", "chip"]);
    table.dropColumns("breed", "chip");
  });
  await db.schema.alterTable("clients", (table) =>
    table.dropColumns("phone", "address"),
  );
}
