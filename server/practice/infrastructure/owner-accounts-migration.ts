import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.createTable("owner_accounts", (table) => {
    table.string("id").primary();
    table.string("email").notNullable().unique();
    table.string("first_name").notNullable();
    table.string("last_name").notNullable();
    table.string("password_hash").notNullable();
  });
  await db.schema.createTable("owner_sessions", (table) => {
    table.string("token_hash").primary();
    table
      .string("owner_id")
      .notNullable()
      .references("owner_accounts.id")
      .onDelete("CASCADE");
    table.string("expires_at").notNullable().index();
  });
  await db.schema.createTable("owner_pets", (table) => {
    table.string("id").primary();
    table.string("owner_id").notNullable().references("owner_accounts.id");
    table.string("name").notNullable();
    table.string("species").notNullable();
    table.string("breed").notNullable();
    table.string("birth_date").notNullable();
    table.unique(["owner_id", "id"]);
    table.index(["owner_id", "name", "id"]);
  });
  await db.schema.createTable("owner_appointments", (table) => {
    table.string("id").primary();
    table.string("owner_id").notNullable();
    table.string("pet_id").notNullable();
    table.string("service").notNullable();
    table.string("starts_at").notNullable();
    table
      .enu("status", ["pending", "confirmed", "cancelled", "completed"])
      .notNullable();
    table
      .foreign(["owner_id", "pet_id"])
      .references(["owner_id", "id"])
      .inTable("owner_pets");
    table.index(["owner_id", "starts_at"]);
  });
}

export async function down(db: Knex) {
  await db.schema.dropTable("owner_appointments");
  await db.schema.dropTable("owner_pets");
  await db.schema.dropTable("owner_sessions");
  await db.schema.dropTable("owner_accounts");
}
