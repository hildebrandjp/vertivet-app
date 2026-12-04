import "server-only";
import { cache } from "react";
import { ROUTES, routeTo } from "@/app/shared/config/routes";
import { portalApiRequest } from "@/app/shared/server/portal-session";
import { getSavedDemoAppointments } from "./demo-appointments";
import { DEMO_NAV_COUNTS, DEMO_NOTIFICATIONS } from "./demo-data";
import { readOwnerData, verifySession } from "./owner-session";
import { getPets } from "./pets";
import type { AppNotification, Appointment, NavCounts } from "./types";

export const getNavCounts = cache(async (): Promise<NavCounts> => {
  const session = await verifySession();
  if (session.demo) {
    return { ...DEMO_NAV_COUNTS, pets: (await getPets()).length };
  }
  return readOwnerData<NavCounts>("/me/counts", session);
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
    if (session.demo) {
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

    const result = await portalApiRequest<AppNotification[]>(
      "owner",
      "/notifications?limit=10",
      {
        token: session.token,
      },
    );
    if (!result.ok) return null;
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
