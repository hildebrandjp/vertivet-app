import Link from "next/link";
import type { ReactNode } from "react";
import { MobileNav } from "@/app/(app)/_components/MobileNav";
import shellStyles from "@/app/(app)/app-shell.module.css";
import { ROUTES } from "@/app/shared/config/routes";
import type { Clinician } from "@/app/shared/server/clinical-session";
import { Avatar } from "@/app/shared/ui/Avatar";
import { Badge } from "@/app/shared/ui/Badge";
import { Button } from "@/app/shared/ui/Button";
import { InputGroup } from "@/app/shared/ui/InputGroup";
import {
  CalendarIcon,
  FileTextIcon,
  HeartIcon,
  HomeIcon,
  LogOutIcon,
  SearchIcon,
  SettingsIcon,
  StethoscopeIcon,
} from "@/app/shared/ui/icons";
import { Logo } from "@/app/shared/ui/Logo";
import { NotificationsMenu } from "@/app/shared/ui/NotificationsMenu";
import { Sidebar } from "@/app/shared/ui/Sidebar";
import { TextInput } from "@/app/shared/ui/TextInput";
import { Text } from "@/app/shared/ui/Typography";
import { cx } from "@/app/shared/utils/cx";
import type { PracticeOverview } from "../_lib/model";
import { CLINICAL_ROLES, hasClinicalPermission } from "../_lib/permissions";
import { logoutClinician } from "../actions";
import styles from "../clinic.module.css";

const VIEWS = [
  { id: "overview", label: "Clinical Overview", icon: HomeIcon },
  { id: "patients", label: "Patients & Pets", icon: HeartIcon },
  { id: "owners", label: "Pet Owners", icon: StethoscopeIcon },
  { id: "queue", label: "Queue Schedule", icon: CalendarIcon },
  { id: "diagnostics", label: "Rx & Diagnostics", icon: FileTextIcon },
  { id: "settings", label: "Clinic Settings", icon: SettingsIcon },
] as const;

export type PracticeView = (typeof VIEWS)[number]["id"];
export function readPracticeView(value: unknown): PracticeView {
  return VIEWS.find(({ id }) => id === value)?.id ?? "overview";
}

const hrefFor = (view: PracticeView) =>
  view === "overview"
    ? ROUTES.clinicalDashboard
    : `${ROUTES.clinicalDashboard}?view=${view}`;

function PracticeSidebar({
  clinician,
  counts,
  view,
}: {
  clinician: Clinician;
  counts: PracticeOverview["counts"];
  view: PracticeView;
}) {
  const { firstName, lastName, role } = clinician;
  const name =
    [firstName, lastName].filter(Boolean).join(" ") || "Clinic team member";
  const badges = {
    patients: counts.patients,
    owners: counts.owners,
    queue: `${counts.booked} Today`,
  };
  return (
    <Sidebar
      variant="light"
      sectionLabel="Clinical Management"
      aria-label="Clinical navigation"
      activeHref={hrefFor(view)}
      items={VIEWS.filter(
        ({ id }) =>
          id !== "diagnostics" || hasClinicalPermission(role, "clinicalCare"),
      ).map(({ id, label, icon: Icon }) => ({
        href: hrefFor(id),
        label,
        icon: <Icon />,
        match: "exact",
        badge:
          id === "patients" || id === "owners" || id === "queue" ? (
            <Badge size="sm" shape="pill" variant="soft">
              {badges[id]}
            </Badge>
          ) : undefined,
      }))}
      header={
        <Link
          href={ROUTES.clinicalDashboard}
          className={styles.brand}
          aria-label="VertiVet Clinical Portal"
        >
          <Logo size="sm" />
          <Text variant="eyebrow" tone="muted">
            Clinical Portal
          </Text>
        </Link>
      }
      footer={
        <div className={styles.sidebarFooter}>
          <div className={styles.clinician}>
            <Avatar name={name} decorative />
            <div>
              <Text variant="label" tone="heading">
                {name}
              </Text>
              <Text variant="small" tone="muted">
                {CLINICAL_ROLES[role]}
              </Text>
            </div>
          </div>
          <form action={logoutClinician}>
            <Button
              type="submit"
              startIcon={<LogOutIcon />}
              variant="secondary"
              fullWidth
            >
              Log Out
            </Button>
          </form>
        </div>
      }
    />
  );
}

export function PracticeShell({
  clinician,
  overview,
  notificationScope,
  view,
  query,
  children,
}: {
  clinician: Clinician;
  overview: PracticeOverview;
  notificationScope: string;
  view: PracticeView;
  query: string;
  children: ReactNode;
}) {
  const name =
    [clinician.firstName, clinician.lastName].filter(Boolean).join(" ") ||
    "Clinic team member";
  const sidebar = (
    <PracticeSidebar
      clinician={clinician}
      counts={overview.counts}
      view={view}
    />
  );
  return (
    <div className={cx(shellStyles.shell, styles.shell)}>
      <a href="#clinical-main" className={shellStyles.skipLink}>
        Skip to content
      </a>
      <div className={shellStyles.sidebarSlot}>{sidebar}</div>
      <div className={shellStyles.body}>
        <header className={cx(shellStyles.topbar, styles.topbar)}>
          <MobileNav key={view}>{sidebar}</MobileNav>
          <search
            aria-label="Clinical patient lookup"
            className={styles.search}
          >
            <form
              action={ROUTES.clinicalDashboard}
              className={styles.searchForm}
            >
              <input type="hidden" name="view" value="patients" />
              <InputGroup
                className={styles.searchInput}
                size="sm"
                startAddon={<SearchIcon />}
              >
                <TextInput
                  name="q"
                  type="search"
                  maxLength={100}
                  defaultValue={query}
                  placeholder="Search patient, Pet ID, or owner…"
                  aria-label="Search patient, Pet ID, or owner"
                />
              </InputGroup>
            </form>
          </search>
          {hasClinicalPermission(clinician.role, "clinicalCare") && (
            <NotificationsMenu
              key={notificationScope}
              scope={notificationScope}
              notifications={overview.alerts
                .slice(0, 10)
                .map(({ id, title }) => ({
                  id,
                  title,
                  href: `${ROUTES.clinicalDashboard}#clinical-alert-${encodeURIComponent(id)}`,
                }))}
            />
          )}
          <div className={styles.account}>
            <Avatar name={name} decorative />
            <Text variant="label" tone="heading">
              {name}
            </Text>
          </div>
        </header>
        <main
          id="clinical-main"
          tabIndex={-1}
          className={cx(shellStyles.main, styles.main)}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
