import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { appointmentStart } from "@/app/(app)/_lib/data/appointment-time";
import { isClinicalSpecies } from "@/app/(clinical)/clinic/_lib/model";
import { normalizeMicrochip } from "@/app/(clinical)/clinic/_lib/registry";
import type { ScheduledVisit } from "@/app/(clinical)/clinic/_lib/schedule";
import { APP_TIME_ZONE } from "@/app/shared/config/locale";
import { normalizeEmail } from "@/app/shared/forms/normalize";
import { isEmail, isPhone } from "@/app/shared/forms/validation";
import type { Member } from "@/server/practice/application/practice";
import { auditClinicalEvent } from "./audit";

const dayClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function clinicDay(value = new Date()) {
  // Extract numerical parts without relying on localized separators.
  const parts = Object.fromEntries(
    dayClock.formatToParts(value).map(({ type, value }) => [type, value]),
  );
  return `${parts.year.padStart(4, "0")}-${parts.month.padStart(2, "0")}-${parts.day.padStart(2, "0")}`;
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function contactFields(input: Record<string, unknown>) {
  const name = text(input.name);
  const email = normalizeEmail(text(input.email));
  const phone = text(input.phone);
  const address = text(input.address);
  if (
    !name ||
    name.length > 100 ||
    (email && (email.length > 254 || !isEmail(email))) ||
    (phone && (phone.length > 40 || !isPhone(phone))) ||
    address.length > 200
  )
    return null;
  return {
    name,
    email: email || null,
    phone: phone || null,
    address: address || null,
  };
}

const VISIT_TRANSITIONS = {
  check_in: ["scheduled", "checked_in"],
  call: ["checked_in", "called"],
  start_exam: ["called", "in_exam"],
  complete_exam: ["in_exam", "completed"],
} as const;

export function frontDesk(db: Knex, member: Member) {
  const clinic = { clinic_id: member.clinicId };

  async function register(
    trx: Knex.Transaction,
    name: string,
    owner: NonNullable<ReturnType<typeof contactFields>>,
    species: string,
    breed = "",
    chip: string | null = null,
  ) {
    let client =
      owner.email &&
      (await trx("clients")
        .where({ ...clinic, email: owner.email })
        .first());
    if (!client) {
      client = { ...clinic, ...owner, id: randomUUID() };
      await trx("clients").insert(client);
    }
    const patientId = randomUUID();
    await trx("patients").insert({
      ...clinic,
      id: patientId,
      client_id: client.id,
      name,
      species,
      breed,
      chip,
    });
    return patientId;
  }

  return {
    async schedule(from: string, to: string) {
      const fromTime = appointmentStart(from, "00:00");
      const toTime = appointmentStart(to, "23:59");
      if (
        !fromTime ||
        !toTime ||
        +toTime < +fromTime ||
        +toTime - +fromTime > 8 * 86400_000
      )
        return null;
      const rows = await db("appointments as a")
        .leftJoin("owner_appointments as o", function () {
          this.on("a.clinic_id", "o.clinic_id").andOn("a.id", "o.id");
        })
        .where("a.clinic_id", member.clinicId)
        .whereBetween("a.starts_at", [
          fromTime.toISOString(),
          new Date(+toTime + 59_999).toISOString(),
        ])
        .select("a.*", "o.duration_minutes")
        .orderBy(["a.starts_at", "a.id"]);
      const days = new Map<string, ScheduledVisit[]>();
      for (
        let day = new Date(`${from}T00:00:00Z`);
        day.toISOString().slice(0, 10) <= to;
        day = new Date(+day + 86400_000)
      )
        days.set(day.toISOString().slice(0, 10), []);
      for (const row of rows) {
        const date = new Date(row.starts_at);
        days.get(clinicDay(date))?.push({
          id: row.id,
          patientId: row.patient_id,
          startsAt: timeClock.format(date),
          reason: row.reason,
          status: row.queue_status,
          durationMinutes: row.duration_minutes ?? undefined,
          sessionStartedAt: row.exam_started_at ?? undefined,
        });
      }
      return Array.from(days, ([date, visits]) => ({ date, visits }));
    },
    async change(input: Record<string, unknown>) {
      const kind = text(input.kind);
      return db.transaction(async (trx) => {
        let id = text(input.visitId);
        if (Object.hasOwn(VISIT_TRANSITIONS, kind)) {
          const [from, to] =
            VISIT_TRANSITIONS[kind as keyof typeof VISIT_TRANSITIONS];
          const visit = await trx("appointments")
            .where({ ...clinic, id })
            .whereIn(
              "queue_status",
              kind === "call" ? [from, "waiting"] : [from],
            )
            .first();
          if (!visit || clinicDay(new Date(visit.starts_at)) !== clinicDay())
            return null;
          await trx("appointments")
            .where({ ...clinic, id })
            .update({
              queue_status: to,
              ...(to === "in_exam" && {
                exam_started_at: new Date().toISOString(),
              }),
            });
          if (to === "completed")
            await trx("owner_appointments")
              .where({ ...clinic, id })
              .update({ status: "completed" });
        } else if (kind === "intake") {
          const name = text(input.name);
          const breed = text(input.breed);
          const chip = normalizeMicrochip(text(input.chip));
          const species = text(input.species) || "other";
          const owner = contactFields({
            name: input.owner,
            email: input.ownerEmail,
            phone: input.ownerPhone,
          });
          if (
            !owner ||
            !name ||
            name.length > 100 ||
            breed.length > 100 ||
            !isClinicalSpecies(species) ||
            (chip && !/^\d{9,15}$/.test(chip))
          )
            return null;
          if (
            chip &&
            (await trx("patients")
              .where({ ...clinic, chip })
              .first())
          )
            return null;
          id = await register(trx, name, owner, species, breed, chip || null);
        } else if (kind === "microchip") {
          id = text(input.patientId);
          const chip = normalizeMicrochip(text(input.chip));
          if (!/^\d{9,15}$/.test(chip)) return null;
          if (
            await trx("patients")
              .where({ ...clinic, chip })
              .whereNot("id", id)
              .first()
          )
            return null;
          if (
            !(await trx("patients")
              .where({ ...clinic, id })
              .update({ chip }))
          )
            return null;
        } else if (kind === "client_intake" || kind === "client_update") {
          const contact = input.contact;
          if (!contact || typeof contact !== "object") return null;
          const fields = contactFields(contact as Record<string, unknown>);
          if (!fields) return null;
          id = kind === "client_intake" ? randomUUID() : text(input.ownerId);
          if (
            fields.email &&
            (await trx("clients")
              .where({ ...clinic, email: fields.email })
              .whereNot("id", id)
              .first())
          )
            return null;
          if (kind === "client_intake")
            await trx("clients").insert({ ...clinic, id, ...fields });
          else if (
            !(await trx("clients")
              .where({ ...clinic, id })
              .update(fields))
          )
            return null;
        } else if (kind === "walk_in") {
          const reason = text(input.reason);
          const patient = input.patient as Record<string, unknown> | undefined;
          if (
            !reason ||
            reason.length > 160 ||
            !patient ||
            typeof patient !== "object"
          )
            return null;
          let patientId = text(patient.id);
          if (patientId) {
            if (
              !(await trx("patients")
                .where({ ...clinic, id: patientId })
                .first())
            )
              return null;
          } else {
            const name = text(patient.name);
            const owner = contactFields({ name: patient.owner });
            if (!owner || !name || name.length > 100) return null;
            patientId = await register(trx, name, owner, "other");
          }
          id = randomUUID();
          const startsAt = new Date().toISOString();
          await trx("appointments")
            .insert({
              ...clinic,
              id,
              patient_id: patientId,
              starts_at: startsAt,
              reason,
              queue_status: "waiting",
            })
            .onConflict(["clinic_id", "patient_id", "starts_at"])
            .ignore();
          if (
            !(await trx("appointments")
              .where({ ...clinic, id })
              .first())
          )
            return null;
        } else return null;
        await auditClinicalEvent(trx, member, `clinic.${kind}`, id);
        return id;
      });
    },
  };
}
