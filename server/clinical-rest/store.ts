import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import type {
  ClinicalEntry,
  ClinicalPatient,
} from "@/app/(clinical)/clinic/_lib/model";
import type {
  PracticeOperations,
  PracticeSettings,
  SettingsPatch,
} from "@/app/(clinical)/clinic/_lib/settings";
import type { Member } from "@/server/practice/application/practice";

import { auditClinicalEvent } from "./audit";

export const DEFAULT_OPERATIONS: PracticeOperations = {
  consultationMinutes: 30,
  cleanupMinutes: 5,
  opensAt: "08:00",
  closesAt: "18:00",
  triageStartsAt: "08:00",
  triageEndsAt: "09:30",
  audioAlert: false,
  allocations: [],
  roster: [],
  formulary: [],
};

export function clinicalRestStore(db: Knex, member: Member) {
  const { clinicId } = member;
  function patients() {
    return db<ClinicalPatient>("patients as p")
      .join("clients as c", function () {
        this.on("c.clinic_id", "p.clinic_id").andOn("c.id", "p.client_id");
      })
      .where("p.clinic_id", clinicId);
  }

  return {
    async registry(
      query: string,
      offset: number,
      limit: number,
      species?: string,
    ) {
      const selected = patients().where((builder) => {
        if (query)
          builder.whereRaw(
            "instr(lower(p.name), lower(?)) > 0 or instr(lower(c.name), lower(?)) > 0 or p.chip = ?",
            [query, query, query],
          );
      });
      if (species) selected.where("p.species", species);
      const count = await selected.clone().count({ total: "p.id" }).first();
      const rows = await selected
        .select(
          "p.id",
          "p.name",
          "p.species",
          "c.name as owner",
          "c.id as ownerId",
          "c.email as ownerEmail",
          "p.breed",
          "p.chip",
          "c.phone as ownerPhone",
        )
        .orderBy(["p.name", "p.id"])
        .offset(offset)
        .limit(limit);
      return { patients: rows, total: Number(count?.total ?? 0) };
    },
    async entries(patientIds: string[]): Promise<ClinicalEntry[]> {
      return db("clinical_notes")
        .where("clinic_id", clinicId)
        .whereIn("patient_id", patientIds)
        .select(
          "id",
          "patient_id as patientId",
          "text",
          db.raw("'note' as kind"),
        )
        .orderBy(["created_at", "id"]);
    },
    async clientCount() {
      const row = await db("clients")
        .where("clinic_id", clinicId)
        .count({ total: "*" })
        .first();
      return Number(row?.total ?? 0);
    },
    async ownerRegistry(
      query: string,
      offset: number,
      limit: number,
      recent: boolean,
    ) {
      const recentSince = new Date(Date.now() - 30 * 86400_000).toISOString();
      const base = db("clients as c").where("c.clinic_id", clinicId);
      const recentVisits = db("appointments as a")
        .join("patients as p", function () {
          this.on("p.clinic_id", "a.clinic_id").andOn("p.id", "a.patient_id");
        })
        .where("a.clinic_id", clinicId)
        .where("a.queue_status", "completed")
        .where("a.starts_at", ">=", recentSince)
        .whereRaw("p.client_id = c.id")
        .select("a.id");
      const recentCount = await base
        .clone()
        .whereExists(recentVisits)
        .count({ total: "*" })
        .first();
      if (recent) base.whereExists(recentVisits);
      if (query)
        base.whereRaw(
          "instr(lower(c.name || ' ' || coalesce(c.email, '') || ' ' || coalesce(c.phone, '')), lower(?)) > 0",
          [query],
        );
      const total = await base.clone().count({ total: "*" }).first();
      const owners = await base
        .select("c.id", "c.name", "c.email", "c.phone", "c.address")
        .orderBy(["c.name", "c.id"])
        .limit(limit)
        .offset(offset);
      const pets = await db("patients")
        .where("clinic_id", clinicId)
        .whereIn(
          "client_id",
          owners.map(({ id }) => id),
        )
        .select("client_id", "name")
        .orderBy("name");
      const byOwner = Map.groupBy(pets, (pet) => pet.client_id);
      return {
        owners: owners.map((owner) => ({
          ...owner,
          pets: (byOwner.get(owner.id) ?? []).map(({ name }) => name),
        })),
        total: Number(total?.total ?? 0),
        recentCount: Number(recentCount?.total ?? 0),
      };
    },
    async exportClients() {
      return db.transaction(async (trx) => {
        const owners = await trx("clients")
          .where("clinic_id", clinicId)
          .select("id", "name", "email", "phone", "address")
          .orderBy(["name", "id"]);
        const pets = await trx("patients")
          .where("clinic_id", clinicId)
          .select("client_id", "name")
          .orderBy(["name", "id"]);
        const byOwner = Map.groupBy(pets, (pet) => pet.client_id);
        await auditClinicalEvent(
          trx,
          member,
          "client_directory.exported",
          clinicId,
        );
        return owners.map((owner) => ({
          ...owner,
          pets: (byOwner.get(owner.id) ?? []).map((pet) => pet.name),
        }));
      });
    },
    async addNote(patientId: string, text: string) {
      return db.transaction(async (trx) => {
        const patient = await trx("patients")
          .where({ clinic_id: clinicId, id: patientId })
          .first();
        if (!patient) return null;
        const id = randomUUID();
        await trx("clinical_notes").insert({
          id,
          clinic_id: clinicId,
          patient_id: patientId,
          user_id: member.userId,
          text,
          created_at: new Date().toISOString(),
        });
        await auditClinicalEvent(trx, member, "note.created", id);
        return { id, patientId, kind: "note", text };
      });
    },
    async operations(): Promise<PracticeOperations> {
      const row = await db("clinical_operations")
        .where("clinic_id", clinicId)
        .first();
      return row ? JSON.parse(row.settings) : DEFAULT_OPERATIONS;
    },
    async resources(): Promise<
      Pick<PracticeSettings, "rooms" | "staff" | "medications">
    > {
      const [catalog, staff] = await Promise.all([
        db("clinic_resources").where({ clinic_id: clinicId }).first(),
        db("memberships as m")
          .join("users as u", "m.user_id", "u.id")
          .where("m.clinic_id", clinicId)
          .select("u.id", "u.name")
          .orderBy("u.name"),
      ]);
      const resources = catalog
        ? JSON.parse(catalog.catalog)
        : { rooms: [], medications: [] };
      return {
        rooms: resources.rooms,
        medications: resources.medications,
        staff,
      };
    },
    async profile() {
      return (
        (await db("clinical_profiles")
          .where({ clinic_id: clinicId, user_id: member.userId })
          .select("title", "license")
          .first()) ?? { title: "", license: "" }
      );
    },
    async saveSettings(patch: SettingsPatch) {
      await db.transaction(async (trx) => {
        if (patch.operations) {
          await trx("clinical_operations")
            .insert({
              clinic_id: clinicId,
              settings: JSON.stringify(patch.operations),
            })
            .onConflict("clinic_id")
            .merge(["settings"]);
          await auditClinicalEvent(trx, member, "settings.updated", clinicId);
        }
        if (patch.profile) {
          await trx("clinical_profiles")
            .insert({
              clinic_id: clinicId,
              user_id: member.userId,
              ...patch.profile,
            })
            .onConflict(["clinic_id", "user_id"])
            .merge(["title", "license"]);
          await auditClinicalEvent(
            trx,
            member,
            "profile.updated",
            member.userId,
          );
        }
      });
    },
  };
}
