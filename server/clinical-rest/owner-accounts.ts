import { randomBytes, randomUUID } from "node:crypto";
import type { Knex } from "knex";
import type {
  OwnerPreferences,
  OwnerSettings,
} from "@/app/(app)/_lib/data/settings-types";
import type { ClinicalRecord, NewPet, Pet } from "@/app/(app)/_lib/data/types";
import {
  checkPassword,
  hashPassword,
  hashToken,
  SESSION_SECONDS,
} from "@/server/practice/application/practice";

export function ownerAccounts(db: Knex) {
  return {
    async register(input: {
      email: string;
      firstName: string;
      lastName: string;
      password: string;
    }) {
      const passwordHash = await hashPassword(input.password);
      const rows = await db("owner_accounts")
        .insert({
          id: randomUUID(),
          email: input.email,
          first_name: input.firstName,
          last_name: input.lastName,
          password_hash: passwordHash,
        })
        .onConflict("email")
        .ignore()
        .returning("id");
      return rows.length > 0;
    },
    async signIn(email: string, password: string) {
      const owner = await db("owner_accounts").where({ email }).first();
      const valid = await checkPassword(password, owner?.password_hash);
      if (!valid || !owner) return null;
      const token = randomBytes(32).toString("hex");
      await db.transaction(async (trx) => {
        const now = new Date();
        await trx("owner_sessions")
          .where("expires_at", "<=", now.toISOString())
          .delete();
        await trx("owner_sessions").insert({
          token_hash: hashToken(token),
          owner_id: owner.id,
          expires_at: new Date(+now + SESSION_SECONDS * 1000).toISOString(),
        });
      });
      return token;
    },
    session(token: string) {
      return db("owner_sessions as s")
        .join("owner_accounts as o", "s.owner_id", "o.id")
        .where("s.token_hash", hashToken(token))
        .where("s.expires_at", ">", new Date().toISOString())
        .select(
          "o.id",
          "o.email",
          "o.first_name as firstName",
          "o.last_name as lastName",
        )
        .first();
    },
    async signOut(token: string) {
      await db("owner_sessions")
        .where({ token_hash: hashToken(token) })
        .delete();
    },
    async pets(ownerId: string): Promise<Pet[]> {
      const [pets, records] = await Promise.all([
        db("owner_pets")
          .where({ owner_id: ownerId })
          .select("id", "name", "species", "breed", "birth_date as birthDate")
          .orderBy(["name", "id"]),
        db("clinical_orders as o")
          .join("clinical_pet_links as l", function () {
            this.on("o.clinic_id", "l.clinic_id").andOn(
              "o.patient_id",
              "l.patient_id",
            );
          })
          .join("owner_pets as p", "p.id", "l.owner_pet_id")
          .where({
            "p.owner_id": ownerId,
            "o.status": "released",
            "o.kind": "lab",
          })
          .select(
            "o.id",
            "p.id as petId",
            "o.title",
            "o.released_at as releasedAt",
            "o.released_by as clinician",
            "o.result as summary",
            "o.result_status as status",
          )
          .orderBy("o.released_at", "desc"),
      ]);
      const byPet = Map.groupBy(records, (record) => record.petId);
      return pets.map((pet) => ({
        ...pet,
        clinicalRecords: (byPet.get(pet.id) ?? []).map(
          ({
            id,
            title,
            releasedAt,
            clinician,
            summary,
            status,
          }): ClinicalRecord => ({
            id,
            title,
            date: releasedAt.slice(0, 10),
            clinician,
            summary,
            status,
          }),
        ),
      }));
    },
    async settings(owner: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
    }): Promise<OwnerSettings> {
      const row = await db("owner_preferences")
        .where({ owner_id: owner.id })
        .first();
      return {
        fullName: `${owner.firstName} ${owner.lastName}`,
        phone: "",
        clinicBranch: "",
        emergencyPhone: "",
        visitReminders: false,
        vaccinationAlerts: false,
        ...(row && JSON.parse(row.preferences)),
        email: owner.email,
        memberId: owner.id,
        savedAt: row?.saved_at,
        avatarUrl: row?.avatar_url,
      };
    },
    async saveSettings(
      ownerId: string,
      input: Omit<OwnerPreferences, "email">,
      avatarUrl?: string,
    ) {
      const { fullName } = input;
      const [firstName, ...lastNames] = fullName.split(/\s+/);
      await db.transaction(async (trx) => {
        await trx("owner_accounts")
          .where({ id: ownerId })
          .update({ first_name: firstName, last_name: lastNames.join(" ") });
        await trx("owner_preferences")
          .insert({
            owner_id: ownerId,
            preferences: JSON.stringify(input),
            saved_at: new Date().toISOString(),
            ...(avatarUrl && { avatar_url: avatarUrl }),
          })
          .onConflict("owner_id")
          .merge([
            "preferences",
            "saved_at",
            ...(avatarUrl ? ["avatar_url"] : []),
          ]);
      });
    },
    appointments(ownerId: string) {
      return db("owner_appointments")
        .where({ owner_id: ownerId })
        .select(
          "id",
          "pet_id as petId",
          "service_id as serviceId",
          "duration_minutes as durationMinutes",
          "service",
          "starts_at as startsAt",
          "status",
        )
        .orderBy(["starts_at", "id"]);
    },
    async addPet(ownerId: string, pet: NewPet) {
      const id = randomUUID();
      await db("owner_pets").insert({
        id,
        owner_id: ownerId,
        name: pet.name,
        breed: pet.breed,
        species: pet.species,
        birth_date: pet.birthDate,
      });
      return { id, ...pet };
    },
  };
}
