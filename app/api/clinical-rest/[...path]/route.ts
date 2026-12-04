import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { PET_SPECIES } from "@/app/(app)/_lib/data/types";
import { PET_FIELDS, validatePet } from "@/app/(app)/pets/new/pet-form";
import {
  CONTACT_NAMES,
  PHOTO_LIMIT,
  validateContact,
} from "@/app/(app)/settings/_lib/settings-form";
import {
  REGISTER_FIELDS,
  validateRegistration,
} from "@/app/(auth)/_lib/register-form";
import { readOrderQuery } from "@/app/(clinical)/clinic/_lib/diagnostics";
import { isClinicalSpecies } from "@/app/(clinical)/clinic/_lib/model";
import { hasClinicalPermission } from "@/app/(clinical)/clinic/_lib/permissions";
import { validateSettingsPatch } from "@/app/(clinical)/clinic/_lib/settings";
import { routeTo } from "@/app/shared/config/routes";
import { normalizeEmail } from "@/app/shared/forms/normalize";
import { isEmail } from "@/app/shared/forms/validation";
import {
  BookingError,
  bookingServices,
  ownerBooking,
} from "@/server/clinical-rest/booking";
import { clinicDay, frontDesk } from "@/server/clinical-rest/front-desk";
import {
  clinicalOrders,
  parseOrderCommand,
} from "@/server/clinical-rest/orders";
import { ownerAccounts } from "@/server/clinical-rest/owner-accounts";
import {
  allowAuthAttempt,
  completePasswordReset,
  issuePasswordResets,
  passwordResetMailer,
} from "@/server/clinical-rest/recovery";
import {
  clinicalRestStore,
  DEFAULT_OPERATIONS,
} from "@/server/clinical-rest/store";
import { PracticeError } from "@/server/practice/application/practice";
import {
  getPracticeDatabase,
  getPracticeService,
} from "@/server/practice/infrastructure/runtime";

const roles = {
  veterinarian: "veterinarian",
  staff: "clinic_staff",
  administrator: "clinic_admin",
} as const;

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

const failure = (status: number, message: string) => json({ message }, status);
const denied = () => failure(403, "This role cannot perform that action.");

async function bufferedBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks, length);
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

function jsonObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function payload(request: Request) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  )
    return null;
  try {
    const body = await bufferedBody(request, 16_384);
    return body ? jsonObject(JSON.parse(body.toString("utf8"))) : null;
  } catch {
    return null;
  }
}

async function settingsPayload(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.startsWith("multipart/form-data;"))
    return { body: await payload(request) };
  try {
    const bytes = await bufferedBody(request, PHOTO_LIMIT + 16_384);
    if (!bytes) return { body: null };
    const form = await new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": contentType },
    }).formData();
    const raw = form.get("settings");
    const photo = form.get("photo");
    if (
      typeof raw !== "string" ||
      raw.length > 16_384 ||
      !(photo instanceof File) ||
      photo.size > PHOTO_LIMIT
    )
      return { body: null };
    const image = Buffer.from(await photo.arrayBuffer());
    const valid =
      (photo.type === "image/jpeg" &&
        image.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) ||
      (photo.type === "image/png" &&
        image
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
      (photo.type === "image/webp" &&
        image.toString("ascii", 0, 4) === "RIFF" &&
        image.toString("ascii", 8, 12) === "WEBP");
    return valid
      ? {
          body: jsonObject(JSON.parse(raw)),
          avatarUrl: `data:${photo.type};base64,${image.toString("base64")}`,
        }
      : { body: null };
  } catch {
    return { body: null };
  }
}

const string = (value: unknown) => (typeof value === "string" ? value : "");

function readFields<K extends string>(
  fields: readonly K[],
  input: Record<string, unknown>,
): Record<K, string> {
  return Object.fromEntries(
    fields.map((field) => [field, string(input[field])]),
  ) as Record<K, string>;
}

async function authRequest(request: NextRequest, route: string) {
  const body = await payload(request);
  if (!body) return failure(400, "Send a JSON request.");
  const db = getPracticeDatabase();
  const owners = ownerAccounts(db);
  const email = normalizeEmail(string(body.email));
  if (route === "auth/password-reset/confirm") {
    const token = string(body.token);
    const password = string(body.password);
    if (!(await allowAuthAttempt(db, "reset", token.slice(0, 64))))
      return failure(429, "Try again later.");
    return (await completePasswordReset(db, token, password))
      ? json({})
      : failure(400, "The password reset could not be completed.");
  }
  if (route === "auth/password-reset") {
    if (!isEmail(email) || email.length > 254) return json({});
    if (!(await allowAuthAttempt(db, "reset", email)))
      return failure(429, "Try again later.");
    const mail = passwordResetMailer();
    if (!mail) return failure(503, "Password recovery is unavailable.");
    try {
      await mail(email, await issuePasswordResets(db, email));
    } catch {
      console.error("Password recovery delivery failed.");
    }
    return json({});
  }
  if (route === "clinic-account-requests") {
    const details = readFields(
      [
        "clinicName",
        "clinicType",
        "contactName",
        "phone",
        "teamSize",
        "message",
      ],
      body,
    );
    if (
      !isEmail(email) ||
      email.length > 254 ||
      !details.clinicName.trim() ||
      !details.contactName.trim() ||
      Object.values(details).some((value) => value.length > 2000)
    )
      return failure(400, "Check the clinic request details.");
    if (!(await allowAuthAttempt(db, "register", email)))
      return failure(429, "Try again later.");
    await db("clinic_account_requests").insert({
      id: randomUUID(),
      email,
      details: JSON.stringify(details),
      created_at: new Date().toISOString(),
    });
    return json({}, 201);
  }
  if (route === "auth/register") {
    const input = readFields(REGISTER_FIELDS, body);
    const result = validateRegistration({
      ...input,
      email,
      confirmPassword: input.password,
    });
    if (!result.success) return failure(400, "Check the registration details.");
    if (!(await allowAuthAttempt(db, "register", email)))
      return failure(429, "Try again later.");
    const registered = await owners.register({
      email,
      password: input.password,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
    });
    return registered
      ? json({}, 201)
      : failure(409, "Registration could not be completed.");
  }

  const password = string(body.password);
  if (
    !isEmail(email) ||
    email.length > 254 ||
    !password ||
    password.length > 256
  )
    return failure(401, "Invalid credentials.");
  if (!(await allowAuthAttempt(db, "login", email)))
    return failure(429, "Try again later.");
  try {
    const token =
      body.portal === "clinic"
        ? await getPracticeService().signIn(
            string(body.clinic),
            email,
            password,
          )
        : await owners.signIn(email, password);
    return token ? json({ token }) : failure(401, "Invalid credentials.");
  } catch (error) {
    if (error instanceof PracticeError)
      return failure(401, "Invalid credentials.");
    throw error;
  }
}

async function ownerRequest(
  request: NextRequest,
  route: string,
  token: string,
) {
  const owners = ownerAccounts(getPracticeDatabase());
  const owner = await owners.session(token);
  if (!owner) return failure(401, "A portal session is required.");
  if (request.method === "POST" && route === "auth/logout") {
    await owners.signOut(token);
    return json({});
  }
  const booking = ownerBooking(getPracticeDatabase());
  const params = request.nextUrl.searchParams;
  if (request.method === "GET" && route === "services")
    return json(bookingServices());
  if (request.method === "GET" && route === "availability")
    return json(
      await booking.availability(
        params.get("serviceId") ?? "",
        params.get("date") ?? "",
      ),
    );
  if (request.method === "POST" && route === "appointments") {
    const input = await payload(request);
    if (!input) return failure(400, "Send the appointment details.");
    const fields = readFields(
      ["petId", "serviceId", "date", "time", "notes"],
      input,
    );
    if (
      !fields.petId ||
      fields.petId.length > 128 ||
      fields.notes.length > 1000
    )
      return failure(400, "Check the appointment details.");
    return json(await booking.book(owner, fields), 201);
  }
  if (request.method === "PATCH" && /^appointments\/[^/]+$/.test(route)) {
    const input = await payload(request);
    if (!input) return failure(400, "Send the appointment changes.");
    const fields = readFields(["status", "date", "time"], input);
    if (fields.status && !["confirmed", "cancelled"].includes(fields.status))
      return failure(400, "Choose a valid appointment status.");
    await booking.update(owner.id, route.slice("appointments/".length), fields);
    return json({});
  }
  if (request.method === "PATCH" && route === "me/settings") {
    const { body, avatarUrl } = await settingsPayload(request);
    if (!body) return failure(400, "Check your profile settings and photo.");
    const fields = readFields(CONTACT_NAMES, body);
    const validation = validateContact(fields);
    if (!validation.success || normalizeEmail(fields.email) !== owner.email)
      return failure(
        400,
        "Check the settings. Email changes require verification.",
      );
    const { email: _email, ...contact } = validation.data;
    await owners.saveSettings(
      owner.id,
      {
        ...contact,
        visitReminders: body.visitReminders === true,
        vaccinationAlerts: body.vaccinationAlerts === true,
      },
      avatarUrl,
    );
    return json(await owners.settings(owner));
  }
  if (request.method === "GET") {
    if (route === "me") return json({ ...owner, role: "owner" });
    if (route === "pets") return json(await owners.pets(owner.id));
    if (route === "me/settings") return json(await owners.settings(owner));
    if (route === "notifications") {
      const pets = await owners.pets(owner.id);
      return json(
        pets
          .flatMap((pet) =>
            (pet.clinicalRecords ?? []).map((record) => ({
              id: record.id,
              date: record.date,
              title: `Result available for ${pet.name}: ${record.title}`,
              href: routeTo.medicalRecord(pet.id, record.id),
              read: false,
            })),
          )
          .sort((left, right) => right.date.localeCompare(left.date))
          .slice(0, 10),
      );
    }
    if (route === "appointments")
      return json(await owners.appointments(owner.id));
    if (route === "me/counts")
      return json({
        pets: (await owners.pets(owner.id)).length,
        appointmentsToday: (await owners.appointments(owner.id)).filter(
          ({ status, startsAt }) =>
            status !== "cancelled" &&
            clinicDay(new Date(startsAt)) === clinicDay(),
        ).length,
      });
  }
  if (request.method === "POST" && route === "pets") {
    const body = await payload(request);
    if (!body) return failure(400, "Send a pet profile.");
    const input = readFields(PET_FIELDS, body);
    const result = validatePet(input);
    const species = PET_SPECIES.find((value) => value === input.species);
    if (!result.success || !species)
      return failure(400, "Check the pet profile.");
    return json(
      await owners.addPet(owner.id, {
        name: input.name.trim(),
        breed: input.breed.trim(),
        birthDate: input.birthDate,
        species,
      }),
      201,
    );
  }
  return route.startsWith("clinical/")
    ? denied()
    : failure(501, "This owner operation is unavailable in the local API.");
}

async function dispatch(
  request: NextRequest,
  context: RouteContext<"/api/clinical-rest/[...path]">,
) {
  if (process.env.VERTIVET_LOCAL_CLINICAL_REST !== "1")
    return failure(404, "Clinical REST API is disabled.");

  const { path } = await context.params;
  const route = path.join("/");
  if (
    request.method === "POST" &&
    [
      "auth/login",
      "auth/register",
      "auth/password-reset",
      "auth/password-reset/confirm",
      "clinic-account-requests",
    ].includes(route)
  )
    return authRequest(request, route);

  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
  if (!token) return failure(401, "A portal session is required.");
  const member = await getPracticeService().member(token);
  if (!member) return ownerRequest(request, route, token);
  if (request.method === "POST" && route === "auth/logout") {
    await getPracticeService().signOut(token);
    return json({});
  }
  if (route === "pets" || route.startsWith("pets/")) return denied();
  const role = roles[member.role];
  const canProvideCare = hasClinicalPermission(role, "clinicalCare");
  const store = clinicalRestStore(getPracticeDatabase(), member);
  const desk = frontDesk(getPracticeDatabase(), member);
  const params = request.nextUrl.searchParams;

  if (request.method === "GET") {
    switch (route) {
      case "me": {
        const [firstName, ...lastName] = member.name.trim().split(/\s+/);
        return json({
          id: member.userId,
          firstName,
          lastName: lastName.join(" "),
          role,
        });
      }
      case "clinical/overview": {
        const registry = await store.registry("", 0, 100);
        const today = clinicDay();
        const [ownerCount, entries, days] = await Promise.all([
          store.clientCount(),
          canProvideCare
            ? store.entries(registry.patients.map(({ id }) => id))
            : [],
          desk.schedule(today, today),
        ]);
        const queue = (days?.[0]?.visits ?? []).filter(
          ({ status }) => status !== "completed",
        );
        return json({
          date: today,
          clinicName: member.clinic,
          room: "",
          counts: {
            booked: days?.[0]?.visits.length ?? 0,
            patients: registry.total,
            owners: ownerCount,
            reports: 0,
          },
          patients: registry.patients,
          queue,
          alerts: [],
          entries,
        });
      }
      case "clinical/registry": {
        const tab = params.get("tab") ?? "all";
        const species = params.get("species") ?? "";
        if (
          !["all", "owners", "due"].includes(tab) ||
          (species && !isClinicalSpecies(species))
        )
          return failure(400, "Choose a valid registry filter.");
        const page = Number(params.get("page") ?? 1);
        const size = Number(params.get("pageSize") ?? 6);
        const offset = (page - 1) * size;
        if (
          !Number.isSafeInteger(page) ||
          page < 1 ||
          !Number.isInteger(size) ||
          size < 1 ||
          size > 100 ||
          !Number.isSafeInteger(offset)
        )
          return failure(400, "Choose a valid page and page size.");
        const q = (params.get("q") ?? "").trim().slice(0, 100);
        const ownerCount = await store.clientCount();
        if (tab === "owners") {
          const result = await store.ownerRegistry(
            q,
            offset,
            size,
            params.get("recent") === "1",
          );
          const { total: patientCount } = await store.registry("", 0, 1);
          return json({
            ...result,
            page,
            patients: [],
            entries: [],
            counts: { all: patientCount, due: 0, owners: ownerCount },
            clientSummary: {
              registered: ownerCount,
              associatedPets: patientCount,
              recent: result.recentCount,
            },
          });
        }
        const registry = await store.registry(
          q,
          offset,
          size,
          species || undefined,
        );
        const result = tab === "due" ? { patients: [], total: 0 } : registry;
        const entries = canProvideCare
          ? await store.entries(result.patients.map(({ id }) => id))
          : [];
        return json({
          ...result,
          page,
          entries,
          owners: [],
          counts: { all: registry.total, due: 0, owners: ownerCount },
        });
      }
      case "clinical/schedule": {
        const days = await desk.schedule(
          params.get("from") ?? "",
          params.get("to") ?? "",
        );
        if (!days) return failure(400, "Choose a valid schedule range.");
        const { patients } = await store.registry("", 0, 500);
        const entries = canProvideCare
          ? await store.entries(
              days.flatMap(({ visits }) =>
                visits.map(({ patientId }) => patientId),
              ),
            )
          : [];
        return json({
          days,
          patients,
          entries,
          rooms: [],
          walkInPatients: patients,
        });
      }
      case "clinical/registry/clients":
        return hasClinicalPermission(role, "exportClients")
          ? json(await store.exportClients())
          : denied();
      case "clinical/diagnostics":
        return canProvideCare
          ? json(
              await clinicalOrders(getPracticeDatabase(), member).list(
                readOrderQuery({
                  orders: params.get("status") ?? undefined,
                  q: params.get("q") ?? undefined,
                  page: params.get("page") ?? undefined,
                }),
              ),
            )
          : denied();
      case "clinical/settings":
        return json({
          profile: await store.profile(),
          operations: await store.operations(),
          defaults: DEFAULT_OPERATIONS,
          ...(await store.resources()),
        });
      default:
        return failure(404, "Unknown clinical route.");
    }
  }

  if (request.method === "POST" && route === "clinical/commands") {
    const input = await payload(request);
    if (!input) return failure(400, "Send a JSON command.");
    const kind = string(input.kind);
    if (
      kind === "intake" ||
      kind === "microchip" ||
      kind === "client_intake" ||
      kind === "client_update" ||
      kind === "walk_in" ||
      kind === "call" ||
      kind === "check_in" ||
      kind === "start_exam" ||
      kind === "complete_exam"
    ) {
      const allowed =
        kind === "start_exam" || kind === "complete_exam"
          ? canProvideCare
          : hasClinicalPermission(role, "frontDesk");
      if (!allowed) return denied();
      const id = await desk.change(input);
      return id
        ? json({ id })
        : failure(409, "The patient or visit is unavailable for this change.");
    }
    if (!canProvideCare) return denied();
    if (input.kind !== "note") {
      const command = parseOrderCommand(input);
      if (!command) return failure(400, "Check the clinical command.");
      const id = await clinicalOrders(getPracticeDatabase(), member).change(
        command,
      );
      return id
        ? json({ id }, command.kind === "create_order" ? 201 : 200)
        : failure(409, "The order or patient is unavailable for this change.");
    }
    const patientId =
      typeof input.patientId === "string" ? input.patientId.trim() : "";
    const text = typeof input.text === "string" ? input.text.trim() : "";
    if (!patientId || patientId.length > 128 || !text || text.length > 1000)
      return failure(400, "Choose a patient and enter up to 1,000 characters.");
    const entry = await store.addNote(patientId, text);
    return entry ? json(entry, 201) : failure(404, "Patient is unavailable.");
  }

  if (request.method === "PATCH" && route === "clinical/settings") {
    const patch = validateSettingsPatch(await payload(request));
    if (typeof patch === "string") return failure(400, patch);
    if (patch.operations && !hasClinicalPermission(role, "managePractice"))
      return denied();
    if (patch.operations) {
      const { rooms, staff, medications } = await store.resources();
      const roomIds = new Set(rooms.map(({ id }) => id));
      const staffIds = new Set(staff.map(({ id }) => id));
      const medicationIds = new Set(medications.map(({ id }) => id));
      if (
        patch.operations.allocations.some(
          ({ roomId, staffId }) =>
            !roomIds.has(roomId) || (staffId && !staffIds.has(staffId)),
        ) ||
        patch.operations.roster.some(({ staffId }) => !staffIds.has(staffId)) ||
        patch.operations.formulary.some(({ id }) => !medicationIds.has(id))
      )
        return failure(400, "Use resources and staff assigned to this clinic.");
    }
    await store.saveSettings(patch);
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  return failure(404, "Unknown clinical route.");
}

async function handle(
  request: NextRequest,
  context: RouteContext<"/api/clinical-rest/[...path]">,
) {
  try {
    return await dispatch(request, context);
  } catch (error) {
    if (error instanceof BookingError)
      return failure(error.status, error.message);
    console.error("Clinical REST request failed.", {
      method: request.method,
      route: request.nextUrl.pathname,
      errorType: error instanceof Error ? error.name : "unknown",
    });
    return failure(500, "This request could not be completed.");
  }
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
