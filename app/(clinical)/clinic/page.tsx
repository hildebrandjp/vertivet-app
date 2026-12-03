import type { Metadata } from "next";
import { Suspense } from "react";
import { formatFullDay } from "@/app/(app)/_lib/format";
import { ROUTES } from "@/app/shared/config/routes";
import { isLocalPortalBackend } from "@/app/shared/server/env";
import { Alert } from "@/app/shared/ui/Alert";
import { SectionHeader } from "@/app/shared/ui/SectionHeader";
import { Skeleton } from "@/app/shared/ui/Skeleton";
import { TextLink } from "@/app/shared/ui/TextLink";
import { ClientDirectory } from "./_components/ClientDirectory";
import { ClinicalAction } from "./_components/ClinicalAction";
import { ClinicalSettings } from "./_components/ClinicalSettings";
import { Diagnostics } from "./_components/Diagnostics";
import {
  AlertsPanel,
  SummaryCards,
  VitalsPanel,
} from "./_components/OverviewPanels";
import { PatientRegistry } from "./_components/PatientRegistry";
import { PracticeShell, readPracticeView } from "./_components/PracticeShell";
import { QueuePanel } from "./_components/QueuePanel";
import { QueueSchedule } from "./_components/QueueSchedule";
import { getPractice } from "./_lib/data";
import { readOrderQuery } from "./_lib/diagnostics";
import { getOrders } from "./_lib/diagnostics-data";
import { CLINICAL_ROLES, hasClinicalPermission } from "./_lib/permissions";
import { readRegistryQuery } from "./_lib/registry";
import { getRegistry } from "./_lib/registry-data";
import { readScheduleQuery } from "./_lib/schedule";
import { getSchedule } from "./_lib/schedule-data";
import { getClinicalSettings } from "./_lib/settings-data";
import styles from "./clinic.module.css";

export const metadata: Metadata = {
  title: "Clinical Practice Dashboard · VertiVet",
};

async function Practice({
  searchParams,
}: Pick<PageProps<"/clinic">, "searchParams">) {
  const params = await searchParams;
  const view = readPracticeView(params.view);
  const inRegistry = view === "patients" || view === "owners";
  const filters = readRegistryQuery(params);
  const orderFilters = readOrderQuery(params);
  const [
    { clinician, overview, demo, notificationScope },
    registry,
    orders,
    practiceSettings,
  ] = await Promise.all([
    getPractice(),
    inRegistry ? getRegistry(filters) : null,
    view === "diagnostics" ? getOrders(orderFilters) : null,
    view === "settings" ? getClinicalSettings() : null,
  ]);
  const { role } = clinician;
  const canProvideCare = hasClinicalPermission(role, "clinicalCare");
  const canExport = hasClinicalPermission(role, "exportClients");
  const scheduleQuery = readScheduleQuery(params, overview.date);
  const schedule = view === "queue" ? await getSchedule(scheduleQuery) : null;
  const inExam = overview.queue.filter(({ status }) => status === "in_exam");
  const inExamIds = new Set(inExam.map(({ patientId }) => patientId));
  const activePatients = overview.patients.filter(({ id }) =>
    inExamIds.has(id),
  );
  const titles = {
    overview: "Clinical Practice Dashboard",
    patients: "Patients & Pets",
    owners: "Pet Owners",
    queue: "Queue Schedule",
    diagnostics: "Rx & Diagnostics",
    settings: "Clinic Settings",
  };
  return (
    <PracticeShell
      clinician={clinician}
      overview={overview}
      notificationScope={notificationScope}
      view={view}
      query={filters.query}
    >
      {demo && (
        <Alert variant="callout" tone="info">
          Demo workspace with sample records. Use fictional patient information.
        </Alert>
      )}
      {!inRegistry && !schedule && !orders && !practiceSettings && (
        <SectionHeader
          as="h1"
          title={titles[view]}
          description={
            view === "overview"
              ? `${formatFullDay(overview.date)} · ${overview.counts.booked} consultations booked · ${overview.room}`
              : undefined
          }
          actions={
            view === "overview" ? (
              <ClinicalAction kind="intake" label="+ New Patient Intake" />
            ) : undefined
          }
        />
      )}
      {view === "overview" && (
        <>
          <Alert variant="callout" tone="info" title={CLINICAL_ROLES[role]}>
            {canProvideCare ? (
              <>
                Review patient charts and record exam notes. Use{" "}
                <TextLink href={`${ROUTES.clinicalDashboard}?view=diagnostics`}>
                  Rx &amp; Diagnostics
                </TextLink>{" "}
                to place orders, release results, and authorize refills.
              </>
            ) : canExport ? (
              <>
                Manage intake and the consultation queue. Use{" "}
                <TextLink href={`${ROUTES.clinicalDashboard}?view=settings`}>
                  Clinic Settings
                </TextLink>{" "}
                for practice-wide changes and Pet Owners for directory exports.
              </>
            ) : (
              <>
                Register patients and update owner contacts. Use{" "}
                <TextLink href={`${ROUTES.clinicalDashboard}?view=queue`}>
                  Queue Schedule
                </TextLink>{" "}
                to add walk-ins and call patients.
              </>
            )}
          </Alert>
          <SummaryCards
            counts={overview.counts}
            inExam={inExam.length}
            canProvideCare={canProvideCare}
          />
          <div className={canProvideCare ? styles.grid : undefined}>
            <QueuePanel
              overview={overview}
              canViewCharts={canProvideCare}
              localWorkflow={!demo && isLocalPortalBackend()}
            />
            {canProvideCare && (
              <div className={styles.panel}>
                {activePatients.length ? (
                  activePatients.map((patient) => (
                    <VitalsPanel
                      key={patient.id}
                      patient={patient}
                      room={overview.room}
                    />
                  ))
                ) : (
                  <VitalsPanel room={overview.room} />
                )}
                <AlertsPanel alerts={overview.alerts} />
              </div>
            )}
          </div>
        </>
      )}
      {schedule && (
        <QueueSchedule
          schedule={schedule}
          query={scheduleQuery}
          today={overview.date}
          demo={demo}
          canViewCharts={canProvideCare}
        />
      )}
      {registry &&
        (view === "owners" ? (
          <ClientDirectory
            filters={filters}
            registry={registry}
            practiceCounts={overview.counts}
            canExport={canExport}
          />
        ) : (
          <PatientRegistry
            filters={filters}
            registry={registry}
            canExport={canExport}
            canViewCharts={canProvideCare}
          />
        ))}
      {orders && (
        <Diagnostics
          data={orders}
          filters={orderFilters}
          canManage={canProvideCare}
        />
      )}
      {view === "diagnostics" && !canProvideCare && (
        <Alert
          variant="callout"
          tone="info"
          title="Veterinarian access required"
        >
          Only veterinarians can review charts and manage prescriptions and
          diagnostics.{" "}
          <TextLink href={ROUTES.clinicalDashboard}>
            Back to clinical overview
          </TextLink>
        </Alert>
      )}
      {practiceSettings && (
        <ClinicalSettings
          initial={practiceSettings.settings}
          name={[clinician.firstName, clinician.lastName]
            .filter(Boolean)
            .join(" ")}
          canManage={practiceSettings.canManage}
        />
      )}
    </PracticeShell>
  );
}

export default function ClinicalDashboard({
  searchParams,
}: PageProps<"/clinic">) {
  return (
    <Suspense
      fallback={
        <div className={styles.loading} aria-busy="true">
          <span className="sr-only">Loading clinical workspace…</span>
          <Skeleton shape="rect" height="10rem" />
        </div>
      }
    >
      <Practice searchParams={searchParams} />
    </Suspense>
  );
}
