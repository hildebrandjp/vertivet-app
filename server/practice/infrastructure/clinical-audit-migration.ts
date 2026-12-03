import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.createTable("clinical_audit_events", (table) => {
    table.string("id").primary();
    table.string("clinic_id").notNullable().references("clinics.id");
    table.string("actor_id").notNullable();
    table.string("actor_role").notNullable();
    table.string("action").notNullable();
    table.string("target_id").notNullable();
    table.string("created_at").notNullable();
    table.index(["clinic_id", "created_at", "id"]);
  });
}

export async function down(db: Knex) {
  await db.schema.dropTable("clinical_audit_events");
}
