import "server-only";
import { cache } from "react";
import { portalApiRequest } from "@/app/shared/server/portal-session";
import { canChangeAppointment, isUpcoming } from "./appointment-policy";
import { appointmentStart } from "./appointment-time";
import { getDemoAppointments, saveDemoAppointment } from "./demo-appointments";
import { DEMO_SERVICES, demoSlots } from "./demo-data";
import {
  type OwnerSession,
  readOwnerData,
  requireOwnerSession,
  verifySession,
} from "./owner-session";
import { getPets } from "./pets";
import type {
  Appointment,
  AppointmentChange,
  NewAppointment,
  ServiceOffering,
  TimeSlot,
  UpcomingVisit,
} from "./types";

async function loadAppointments(session: OwnerSession, query = "") {
  if (session.demo) return getDemoAppointments();
  return readOwnerData<Appointment[]>(`/appointments${query}`, session);
}

const getUpcomingAppointments = cache(async (limit: number) => {
  const session = await verifySession();
  const visits = await loadAppointments(
    session,
    `?upcoming=true&limit=${limit}`,
  );
  if (!session.demo) return visits;
  const now = Date.now();
  return visits
    .filter((visit) => isUpcoming(visit, now))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .slice(0, limit);
});

export const getAppointments = cache(async () =>
  loadAppointments(await verifySession()),
);

/** Upcoming appointments joined with their pets (both fetched in parallel). */
export const getUpcomingVisits = cache(
  async (limit: number): Promise<UpcomingVisit[]> => {
    const [appointments, pets] = await Promise.all([
      getUpcomingAppointments(limit),
      getPets(),
    ]);
    const petsById = new Map(pets.map((pet) => [pet.id, pet]));
    return appointments.map((appointment) => ({
      ...appointment,
      pet: petsById.get(appointment.petId) ?? null,
    }));
  },
);

function loadServices(session: OwnerSession) {
  return session.demo
    ? DEMO_SERVICES
    : readOwnerData<ServiceOffering[]>("/services", session);
}

export const getServices = cache(async () =>
  loadServices(await verifySession()),
);

export async function fetchServicesForAction() {
  return loadServices(await requireOwnerSession());
}

export async function fetchAvailableSlots(
  serviceId: string,
  date: string,
): Promise<TimeSlot[]> {
  return loadAvailableSlots(serviceId, date, await requireOwnerSession());
}

type CreateAppointmentResult =
  | {
      ok: true;
      id: string;
      status: "confirmed" | "pending";
      emailSent: boolean;
    }
  | { ok: false; reason: "slot_taken" | "rejected" | "unavailable" };

export async function createAppointment(
  input: NewAppointment,
): Promise<CreateAppointmentResult> {
  const session = await requireOwnerSession();
  if (session.demo) {
    const service = DEMO_SERVICES.find(({ id }) => id === input.serviceId);
    if (!service) return { ok: false, reason: "rejected" };
    const schedule = await findSchedule(
      service.id,
      input.date,
      input.time,
      session,
    );
    if (!schedule) return { ok: false, reason: "slot_taken" };
    const id = crypto.randomUUID();
    const saved = await saveDemoAppointment({
      id,
      petId: input.petId,
      service: service.name,
      serviceId: service.id,
      description: service.description,
      durationMinutes: service.durationMinutes,
      status: "confirmed",
      ...schedule,
    });
    return saved
      ? { ok: true, id, status: "confirmed", emailSent: false }
      : { ok: false, reason: "unavailable" };
  }

  const result = await portalApiRequest<{
    id?: string;
    status?: "confirmed" | "pending";
    emailSent?: boolean;
  }>("owner", "/appointments", {
    method: "POST",
    body: input,
    token: session.token,
  });
  if (result.ok)
    return {
      ok: true,
      id: result.data?.id ?? "",
      status: result.data?.status === "confirmed" ? "confirmed" : "pending",
      emailSent: result.data?.emailSent === true,
    };
  if (result.status === 409) return { ok: false, reason: "slot_taken" };
  return {
    ok: false,
    reason: result.failure === "rejected" ? "rejected" : "unavailable",
  };
}

async function loadAvailableSlots(
  serviceId: string,
  date: string,
  session: OwnerSession,
) {
  const query = new URLSearchParams({ serviceId, date });
  if (!session.demo)
    return readOwnerData<TimeSlot[]>(`/availability?${query}`, session);

  const visits = await getDemoAppointments();
  const now = Date.now();
  return demoSlots(serviceId, date).map((slot) => {
    const start = appointmentStart(date, slot.time);
    const available =
      slot.available &&
      start !== null &&
      +start > now &&
      !visits.some(
        (visit) =>
          isUpcoming(visit, now) &&
          Date.parse(visit.startsAt) === +start &&
          visit.provider === slot.provider,
      );
    return { ...slot, available };
  });
}

async function findSchedule(
  serviceId: string,
  date: string,
  time: string,
  session: OwnerSession,
) {
  const start = appointmentStart(date, time);
  if (!start || +start <= Date.now()) return null;
  const slots = await loadAvailableSlots(serviceId, date, session);
  const slot = slots.find((item) => item.available && item.time === time);
  if (!slot) return null;
  return {
    startsAt: start.toISOString(),
    provider: slot.provider,
    location: slot.location,
  };
}

export async function changeAppointment(
  id: string,
  expectedStartsAt: string,
  change: AppointmentChange,
) {
  const session = await requireOwnerSession();
  const visits = await loadAppointments(session);
  const visit = visits.find((item) => item.id === id);
  if (
    !visit ||
    visit.startsAt !== expectedStartsAt ||
    !canChangeAppointment(visit, change.kind, Date.now())
  )
    return "changed";

  const status = change.kind === "cancel" ? "cancelled" : "confirmed";
  let schedule: Awaited<ReturnType<typeof findSchedule>> = null;
  if (change.kind === "reschedule") {
    if (!visit.serviceId) return "changed";
    schedule = await findSchedule(
      visit.serviceId,
      change.date,
      change.time,
      session,
    );
    if (!schedule) return "slot_taken";
  }

  if (session.demo) {
    const saved = await saveDemoAppointment({ ...visit, status, ...schedule });
    return saved ? "saved" : "failed";
  }
  const body =
    change.kind === "reschedule"
      ? { date: change.date, time: change.time }
      : { status };
  const result = await portalApiRequest(
    "owner",
    `/appointments/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body,
      token: session.token,
    },
  );
  if (result.ok) return "saved";
  if (result.status === 409)
    return change.kind === "reschedule" ? "slot_taken" : "changed";
  return "failed";
}
