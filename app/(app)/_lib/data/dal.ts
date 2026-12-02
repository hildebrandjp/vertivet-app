import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { OWNER_DEMO_ACCOUNT } from "@/app/shared/config/demo-accounts";
import { ROUTES, routeTo } from "@/app/shared/config/routes";
import { apiRequest } from "@/app/shared/server/api-client";
import { isDemoMode } from "@/app/shared/server/env";
import { getSessionToken } from "@/app/shared/server/session";
import { canChangeAppointment, isUpcoming } from "./appointment-policy";
import { appointmentStart } from "./appointment-time";
import {
  getDemoAppointments,
  getSavedDemoAppointments,
  saveDemoAppointment,
} from "./demo-appointments";
import {
  DEMO_NAV_COUNTS,
  DEMO_NOTIFICATIONS,
  DEMO_SERVICES,
  DEMO_USER,
  demoSlots,
} from "./demo-data";
import { addDemoPet, getDemoPets } from "./demo-pets";
import { getDemoSettings, saveDemoSettings } from "./demo-settings";
import type { OwnerPreferences, OwnerSettings } from "./settings-types";
import type {
  AppNotification,
  Appointment,
  AppointmentChange,
  NavCounts,
  NewAppointment,
  NewPet,
  Pet,
  ServiceOffering,
  TimeSlot,
  User,
} from "./types";

/**
 * Data Access Layer for the signed-in app: the only place that checks the
 * session and talks to the API. Every getter is wrapped in React `cache`,
 * so a value requested by several components is fetched once per request.
 * Callers must render inside <Suspense> (session reads are request-time).
 */

type Session = { token: string } | { demo: true };

/** Session lookup usable anywhere on the server (renders and actions). */
async function resolveSession(): Promise<Session> {
  const token = await getSessionToken();
  if (!token) redirect(ROUTES.login);
  if (isDemoMode()) {
    if (token !== OWNER_DEMO_ACCOUNT.token) redirect(ROUTES.login);
    return { demo: true };
  }
  return { token };
}

/** Keep authenticated reads outside the prerendered shell. */
export const verifySession = cache(async (): Promise<Session> => {
  await connection();
  return resolveSession();
});

async function load<T>(
  path: string,
  demoValue: T,
  session?: Session,
): Promise<T> {
  const active = session ?? (await verifySession());
  if ("demo" in active) return demoValue;

  const result = await apiRequest<T>(path, { token: active.token });
  if (result.ok && result.data !== null) return result.data;
  if (!result.ok && result.failure === "unauthorized") redirect(ROUTES.login);
  // Surfaces in the nearest error boundary (app/(app)/error.tsx).
  throw new Error(`Could not load ${path}`);
}

export const getCurrentUser = cache(async (): Promise<User> => {
  const session = await verifySession();
  if (!("demo" in session)) return load<User>("/me", DEMO_USER, session);
  const { fullName, email, avatarUrl } = await getDemoSettings();
  const [firstName, ...rest] = fullName.split(/\s+/);
  return {
    ...DEMO_USER,
    firstName,
    lastName: rest.join(" "),
    email,
    avatarUrl,
  };
});

async function loadOwnerSettings(
  session: Extract<Session, { token: string }>,
  profile = load<User>("/me", DEMO_USER, session),
): Promise<OwnerSettings> {
  const [user, preferences] = await Promise.all([
    profile,
    load<Partial<OwnerSettings>>("/me/settings", {}, session),
  ]);
  return {
    fullName: [user.firstName, user.lastName].filter(Boolean).join(" "),
    email: user.email,
    phone: "",
    clinicBranch: "",
    emergencyPhone: "",
    visitReminders: false,
    vaccinationAlerts: false,
    avatarUrl: user.avatarUrl,
    ...preferences,
  };
}

export const getOwnerSettings = cache(async () => {
  const session = await verifySession();
  return "demo" in session
    ? { settings: await getDemoSettings(), demo: true }
    : {
        settings: await loadOwnerSettings(session, getCurrentUser()),
        demo: false,
      };
});

export async function updateOwnerSettings(
  input: OwnerPreferences,
  photo?: File,
): Promise<OwnerSettings | null> {
  const session = await resolveSession();
  if ("demo" in session) return saveDemoSettings(input, photo);
  let body: OwnerPreferences | FormData = input;
  if (photo) {
    body = new FormData();
    body.set("settings", JSON.stringify(input));
    body.set("photo", photo);
  }
  const result = await apiRequest<OwnerSettings>("/me/settings", {
    method: "PATCH",
    body,
    token: session.token,
  });
  if (result.ok) return result.data ?? loadOwnerSettings(session);
  if (result.failure === "unauthorized") redirect(ROUTES.login);
  return null;
}

async function loadPets(session: Session): Promise<Pet[]> {
  return "demo" in session ? getDemoPets() : load<Pet[]>("/pets", [], session);
}

export const getPets = cache(async () => loadPets(await verifySession()));

export const getNavCounts = cache(async (): Promise<NavCounts> => {
  const session = await verifySession();
  if ("demo" in session) {
    return { ...DEMO_NAV_COUNTS, pets: (await getPets()).length };
  }
  return load<NavCounts>("/me/counts", DEMO_NAV_COUNTS, session);
});

function notificationHref(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    !/^\/(?![\s/\\])/.test(value) ||
    /[\\\t\n\r]/.test(value)
  )
    return undefined;
  // Older notifications linked to an appointment detail route that never shipped.
  const visit = /^\/appointments\/([^/?#]+)(?:[?#].*)?$/.exec(value)?.[1];
  if (!visit || visit === "new") return value;
  try {
    return routeTo.appointment(decodeURIComponent(visit));
  } catch {
    return ROUTES.appointments;
  }
}

export const getNotifications = cache(
  async (): Promise<AppNotification[] | null> => {
    const session = await verifySession();
    if ("demo" in session) {
      const changed = (await getSavedDemoAppointments()).reverse();
      const changedLinks = new Set(
        changed.map(({ id }) => routeTo.appointment(id)),
      );
      const statuses: Record<Appointment["status"], string> = {
        pending: "awaiting confirmation",
        confirmed: "confirmed",
        cancelled: "cancelled",
        completed: "completed",
      };
      return [
        ...changed.map(({ id, service, status, startsAt }) => ({
          id: `${id}:${status}:${startsAt}`,
          title: `${service} · ${statuses[status]}`,
          href: routeTo.appointment(id),
          read: false,
        })),
        ...DEMO_NOTIFICATIONS.filter(
          ({ href }) => !href || !changedLinks.has(href),
        ),
      ].slice(0, 10);
    }

    const result = await apiRequest<AppNotification[]>(
      "/notifications?limit=10",
      {
        token: session.token,
      },
    );
    if (!result.ok) {
      if (result.failure === "unauthorized") redirect(ROUTES.login);
      return null;
    }
    if (!Array.isArray(result.data)) return null;
    const notifications = new Map<string, AppNotification>();
    for (const item of result.data) {
      if (
        !item ||
        typeof item.id !== "string" ||
        !item.id ||
        typeof item.title !== "string" ||
        !item.title.trim()
      )
        continue;
      notifications.set(item.id, {
        id: item.id,
        title: item.title,
        read: item.read === true,
        href: notificationHref(item.href),
      });
      if (notifications.size === 10) break;
    }
    return [...notifications.values()];
  },
);

async function loadAppointments(session: Session, query = "") {
  if ("demo" in session) return getDemoAppointments();
  return load<Appointment[]>(`/appointments${query}`, [], session);
}

export const getUpcomingAppointments = cache(async (limit: number) => {
  const session = await verifySession();
  const visits = await loadAppointments(
    session,
    `?upcoming=true&limit=${limit}`,
  );
  if (!("demo" in session)) return visits;
  const now = Date.now();
  return visits
    .filter((visit) => isUpcoming(visit, now))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .slice(0, limit);
});

export const getAppointments = cache(async () =>
  loadAppointments(await verifySession()),
);

export interface UpcomingVisit extends Appointment {
  pet: Pet | null;
}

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

export const getServices = cache(() =>
  load<ServiceOffering[]>("/services", DEMO_SERVICES),
);

/*
 * Server Action helpers below: Server Actions are not a render pass, so
 * they resolve the session directly instead of via verifySession().
 */

export async function fetchServicesForAction(): Promise<ServiceOffering[]> {
  return load("/services", DEMO_SERVICES, await resolveSession());
}

export async function fetchPetsForAction(): Promise<Pet[]> {
  return loadPets(await resolveSession());
}

export async function fetchAvailableSlots(
  serviceId: string,
  date: string,
): Promise<TimeSlot[]> {
  return loadAvailableSlots(serviceId, date, await resolveSession());
}

export type CreateAppointmentResult =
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
  const session = await resolveSession();
  if ("demo" in session) {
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

  const result = await apiRequest<{
    id?: string;
    status?: "confirmed" | "pending";
    emailSent?: boolean;
  }>("/appointments", {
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
  if (result.failure === "unauthorized") redirect(ROUTES.login);
  if (result.status === 409) return { ok: false, reason: "slot_taken" };
  return {
    ok: false,
    reason: result.failure === "rejected" ? "rejected" : "unavailable",
  };
}

async function loadAvailableSlots(
  serviceId: string,
  date: string,
  session: Session,
) {
  const query = new URLSearchParams({ serviceId, date });
  if (!("demo" in session))
    return load<TimeSlot[]>(`/availability?${query}`, [], session);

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
  session: Session,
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
  const session = await resolveSession();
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

  if ("demo" in session) {
    const saved = await saveDemoAppointment({ ...visit, status, ...schedule });
    return saved ? "saved" : "failed";
  }
  const body =
    change.kind === "reschedule"
      ? { date: change.date, time: change.time }
      : { status };
  const result = await apiRequest(`/appointments/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
    token: session.token,
  });
  if (result.ok) return "saved";
  if (result.failure === "unauthorized") redirect(ROUTES.login);
  if (result.status === 409)
    return change.kind === "reschedule" ? "slot_taken" : "changed";
  return "failed";
}

export async function createPet(
  input: NewPet,
): Promise<"saved" | "limited" | "failed"> {
  const session = await resolveSession();
  if ("demo" in session) return (await addDemoPet(input)) ? "saved" : "limited";

  const result = await apiRequest("/pets", {
    method: "POST",
    body: input,
    token: session.token,
  });
  if (result.ok) return "saved";
  if (result.failure === "unauthorized") redirect(ROUTES.login);
  return "failed";
}
