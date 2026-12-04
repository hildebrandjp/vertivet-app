import { APP_LOCALE, APP_TIME_ZONE } from "@/app/shared/config/locale";
import { ROUTES } from "@/app/shared/config/routes";
import { Badge } from "@/app/shared/ui/Badge";
import { ButtonLink } from "@/app/shared/ui/Button";
import { StatusPanel } from "@/app/shared/ui/StatusPanel";
import { getUpcomingVisits } from "../../_lib/data/appointments";
import { getPets } from "../../_lib/data/pets";
import { APPOINTMENT_STATUS, formatAppointmentTime } from "../../_lib/format";
import { AppointmentsTable } from "./AppointmentsTable";
import styles from "./DashboardPanels.module.css";

/** Streams the next appointments; renders an empty state when there are none. */
export async function UpcomingAppointments({ limit }: { limit: number }) {
  const visits = await getUpcomingVisits(limit);
  const today = new Date();

  if (visits.length === 0) {
    const hasPets = (await getPets()).length > 0;
    return (
      <div className={styles.emptyCard}>
        <StatusPanel
          tone="info"
          title="No upcoming appointments"
          headingLevel={3}
          actions={
            <ButtonLink href={hasPets ? ROUTES.newAppointment : ROUTES.newPet}>
              {hasPets ? "Book appointment" : "Add your first pet"}
            </ButtonLink>
          }
        >
          {hasPets
            ? "Book a visit and it will show up here."
            : "Add a pet before booking your first visit."}
        </StatusPanel>
      </div>
    );
  }

  const next = visits[0];
  const status = APPOINTMENT_STATUS[next.status];
  const date = new Intl.DateTimeFormat(APP_LOCALE, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: APP_TIME_ZONE,
  }).format(new Date(next.startsAt));
  return (
    <>
      <article className={styles.nextVisit} aria-label="Next visit">
        <time dateTime={next.startsAt}>
          <strong>
            {date} · {formatAppointmentTime(next.startsAt)}
          </strong>
        </time>
        <span>
          {next.pet?.name ?? "Unknown pet"} · {next.service}
        </span>
        <Badge tone={status.tone}>{status.label}</Badge>
      </article>
      <div className={styles.visitTable}>
        <AppointmentsTable
          visits={visits}
          today={today}
          caption="Upcoming appointments"
        />
      </div>
      <div>
        <ButtonLink href={ROUTES.appointments} variant="secondary" size="sm">
          View all appointments
        </ButtonLink>
      </div>
    </>
  );
}
