import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { canChangeAppointment } from "@/app/(app)/_lib/data/appointment-policy";
import { appointmentStart } from "@/app/(app)/_lib/data/appointment-time";
import type { Appointment, ServiceOffering } from "@/app/(app)/_lib/data/types";
import { DEFAULT_OPERATIONS } from "./store";

export class BookingError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function bookingServices(): ServiceOffering[] {
  const raw: unknown = JSON.parse(
    process.env.VERTIVET_BOOKING_SERVICES ?? "[]",
  );
  if (!Array.isArray(raw))
    throw new Error("Booking services must be an array.");
  const ids = new Set<string>();
  for (const item of raw) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(item.id) ||
      ids.has(item.id) ||
      typeof item.name !== "string" ||
      !item.name.trim() ||
      typeof item.description !== "string" ||
      !Number.isInteger(item.durationMinutes) ||
      item.durationMinutes < 5 ||
      item.durationMinutes > 240 ||
      !Number.isSafeInteger(item.priceCents) ||
      item.priceCents < 0 ||
      !["checkup", "vaccination", "grooming", "consultation"].includes(
        item.icon,
      )
    )
      throw new Error("Invalid booking service configuration.");
    ids.add(item.id);
  }
  return raw;
}

function serviceById(id: string) {
  const service = bookingServices().find((item) => item.id === id);
  if (!service) throw new BookingError(400, "Choose a service.");
  return service;
}

function localTime(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

const minutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

async function slots(
  db: Knex,
  clinicId: string,
  service: ServiceOffering,
  date: string,
  ignoredId?: string,
) {
  const startOfDay = appointmentStart(date, "00:00");
  const endOfDay = appointmentStart(date, "23:59");
  if (!startOfDay || !endOfDay || +startOfDay > Date.now() + 365 * 86400_000)
    throw new BookingError(400, "Choose a valid appointment date.");
  const settings = await db("clinical_operations")
    .where({ clinic_id: clinicId })
    .first();
  const operations: typeof DEFAULT_OPERATIONS = settings
    ? JSON.parse(settings.settings)
    : DEFAULT_OPERATIONS;
  const booked = await db("appointments as a")
    .leftJoin("owner_appointments as o", function () {
      this.on("a.clinic_id", "o.clinic_id").andOn("a.id", "o.id");
    })
    .where("a.clinic_id", clinicId)
    .whereBetween("a.starts_at", [
      new Date(+startOfDay - 86400_000).toISOString(),
      endOfDay.toISOString(),
    ])
    .select("a.id", "a.starts_at", "o.duration_minutes");
  const result: { time: string; available: boolean }[] = [];
  for (
    let minute = minutes(operations.opensAt);
    minute + service.durationMinutes <= minutes(operations.closesAt);
    minute += 15
  ) {
    const time = localTime(minute);
    const instant = appointmentStart(date, time);
    if (!instant) continue;
    const end =
      +instant + (service.durationMinutes + operations.cleanupMinutes) * 60_000;
    result.push({
      time,
      available:
        +instant > Date.now() &&
        !booked.some((row) => {
          const existing = Date.parse(row.starts_at);
          const duration =
            row.duration_minutes ?? operations.consultationMinutes;
          return (
            row.id !== ignoredId &&
            existing < end &&
            existing + (duration + operations.cleanupMinutes) * 60_000 >
              +instant
          );
        }),
    });
  }
  return result;
}

async function linkPatient(
  trx: Knex.Transaction,
  clinicId: string,
  pet: { id: string; name: string; species: string },
  owner: { email: string; firstName: string; lastName: string },
) {
  const link = await trx("clinical_pet_links")
    .where({ clinic_id: clinicId, owner_pet_id: pet.id })
    .first();
  if (link) return link.patient_id as string;

  const client = {
    clinic_id: clinicId,
    id: randomUUID(),
    name: `${owner.firstName} ${owner.lastName}`,
    email: owner.email,
  };
  await trx("clients")
    .insert(client)
    .onConflict(["clinic_id", "email"])
    .ignore();
  const saved = await trx("clients")
    .where({ clinic_id: clinicId, email: owner.email })
    .first();
  const patientId = randomUUID();
  await trx("patients").insert({
    clinic_id: clinicId,
    id: patientId,
    client_id: saved.id,
    name: pet.name,
    species: pet.species,
  });
  await trx("clinical_pet_links").insert({
    clinic_id: clinicId,
    patient_id: patientId,
    owner_pet_id: pet.id,
  });
  return patientId;
}

export function ownerBooking(db: Knex) {
  async function clinic() {
    const slug = process.env.VERTIVET_BOOKING_CLINIC;
    const clinic = slug && (await db("clinics").where({ slug }).first());
    if (!clinic) throw new BookingError(503, "Online booking is unavailable.");
    return clinic.id as string;
  }
  return {
    async availability(serviceId: string, date: string) {
      return slots(db, await clinic(), serviceById(serviceId), date);
    },
    async book(
      owner: { id: string; email: string; firstName: string; lastName: string },
      input: {
        petId: string;
        serviceId: string;
        date: string;
        time: string;
        notes: string;
      },
    ) {
      const clinicId = await clinic();
      const service = serviceById(input.serviceId);
      return db.transaction(async (trx) => {
        const pet = await trx("owner_pets")
          .where({ owner_id: owner.id, id: input.petId })
          .first();
        if (!pet) throw new BookingError(404, "Pet is unavailable.");
        const startsAt = appointmentStart(input.date, input.time);
        const available = (
          await slots(trx, clinicId, service, input.date)
        ).some((slot) => slot.time === input.time && slot.available);
        if (!startsAt || !available)
          throw new BookingError(409, "That appointment time is unavailable.");
        const id = randomUUID();
        const patientId = await linkPatient(trx, clinicId, pet, owner);
        await trx("appointments").insert({
          clinic_id: clinicId,
          id,
          patient_id: patientId,
          starts_at: startsAt.toISOString(),
          reason: input.notes
            ? `${service.name}: ${input.notes}`
            : service.name,
        });
        await trx("owner_appointments").insert({
          id,
          clinic_id: clinicId,
          owner_id: owner.id,
          pet_id: pet.id,
          service: service.name,
          service_id: service.id,
          duration_minutes: service.durationMinutes,
          starts_at: startsAt.toISOString(),
          status: "confirmed",
        });
        return { id, status: "confirmed", emailSent: false };
      });
    },
    async update(
      ownerId: string,
      id: string,
      input: { status: string; date: string; time: string },
    ) {
      await db.transaction(async (trx) => {
        const row = await trx("owner_appointments")
          .where({ id, owner_id: ownerId })
          .first();
        if (!row || !row.clinic_id)
          throw new BookingError(404, "Appointment is unavailable.");
        const visit = {
          ...row,
          startsAt: row.starts_at,
          serviceId: row.service_id,
        } as Appointment;
        const kind =
          input.status === "cancelled"
            ? "cancel"
            : input.status === "confirmed"
              ? "confirm"
              : "reschedule";
        if (!canChangeAppointment(visit, kind, Date.now()))
          throw new BookingError(
            409,
            "This appointment can no longer be changed.",
          );
        const clinicalVisit = await trx("appointments")
          .where({ id, clinic_id: row.clinic_id })
          .select("queue_status")
          .first();
        if (!clinicalVisit || clinicalVisit.queue_status !== "scheduled")
          throw new BookingError(
            409,
            "Contact your clinic to change a visit that has started.",
          );
        if (kind === "cancel") {
          await trx("owner_appointments")
            .where({ id, owner_id: ownerId })
            .update({ status: "cancelled" });
          await trx("appointments")
            .where({ id, clinic_id: row.clinic_id })
            .delete();
          return;
        }
        if (kind === "confirm") {
          await trx("owner_appointments")
            .where({ id, owner_id: ownerId })
            .update({ status: "confirmed" });
          return;
        }
        const service = {
          ...serviceById(row.service_id),
          durationMinutes: row.duration_minutes,
        };
        const startsAt = appointmentStart(input.date, input.time);
        const available = (
          await slots(trx, row.clinic_id, service, input.date, id)
        ).some((slot) => slot.time === input.time && slot.available);
        if (!startsAt || !available)
          throw new BookingError(409, "That appointment time is unavailable.");
        const changes = { starts_at: startsAt.toISOString() };
        await trx("appointments")
          .where({ id, clinic_id: row.clinic_id })
          .update(changes);
        await trx("owner_appointments")
          .where({ id, owner_id: ownerId })
          .update(changes);
      });
    },
  };
}
