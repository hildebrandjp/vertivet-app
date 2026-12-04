import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.createTable("clinical_notes", (table) => {
    table.string("id").primary();
    table.string("clinic_id").notNullable();
    table.string("patient_id").notNullable();
    table.string("user_id").notNullable().references("users.id");
    table.text("text").notNullable();
    table.string("created_at").notNullable();
    table
      .foreign(["clinic_id", "patient_id"])
      .references(["clinic_id", "id"])
      .inTable("patients");
    table.index(["clinic_id", "patient_id"]);
  });
  await db.schema.createTable("clinical_operations", (table) => {
    table.string("clinic_id").primary().references("clinics.id");
    table.text("settings").notNullable();
  });
}

export async function down(db: Knex) {
  await db.schema.dropTable("clinical_operations");
  await db.schema.dropTable("clinical_notes");
}
