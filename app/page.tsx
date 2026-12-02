import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import styles from "./page.module.css";
import { ROUTES } from "./shared/config/routes";
import { ButtonLink } from "./shared/ui/Button";
import {
  ChevronRightIcon,
  FileTextIcon,
  HeartIcon,
  StethoscopeIcon,
} from "./shared/ui/icons";
import { Logo } from "./shared/ui/Logo";

export const metadata: Metadata = {
  title: "VertiVet | Veterinary Care for Pets and Practices",
  description:
    "Manage your pet’s care, access the clinical portal, or run your veterinary practice with VertiVet.",
};

const workspaces = [
  {
    title: "Pet owners",
    description:
      "Manage appointments and keep your pet’s health records close.",
    action: "Pet owner sign-in",
    href: ROUTES.login,
    Icon: HeartIcon,
  },
  {
    title: "Clinical teams",
    description:
      "Access patient records and manage your clinic’s daily schedule.",
    action: "Clinical portal sign-in",
    href: ROUTES.clinicalLogin,
    Icon: StethoscopeIcon,
  },
  {
    title: "Practice managers",
    description: "Register patients and coordinate practice appointments.",
    action: "Open practice workspace",
    href: ROUTES.practice,
    Icon: FileTextIcon,
  },
] as const;

export default function Home() {
  return (
    <div>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href={ROUTES.home} aria-label="VertiVet home">
            <Logo showTagline={false} />
          </Link>
          <nav className={styles.nav} aria-label="Main navigation">
            <Link href={ROUTES.clinicalLogin}>Clinical portal</Link>
            <Link href={ROUTES.practice}>Practice workspace</Link>
          </nav>
          <ButtonLink
            className={styles.headerAction}
            href={ROUTES.login}
            variant="secondary"
            size="sm"
          >
            Pet owner sign-in
          </ButtonLink>
        </div>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="home-title">
          <div className={styles.heroContent}>
            <p className={styles.eyebrow}>Veterinary care, connected</p>
            <h1 id="home-title" className={styles.title}>
              Better care for
              <br />
              <span>every pet.</span>
            </h1>
            <p className={styles.intro}>
              One home for pet owners and veterinary teams. Manage visits, stay
              on top of health records, and keep care moving.
            </p>
            <div className={styles.heroActions}>
              <ButtonLink
                href={ROUTES.login}
                size="lg"
                endIcon={<ChevronRightIcon size={17} />}
              >
                Pet owner sign-in
              </ButtonLink>
              <Link className={styles.secondaryAction} href={ROUTES.register}>
                Create a pet owner account
                <ChevronRightIcon size={16} />
              </Link>
            </div>
          </div>

          <div className={styles.heroVisual}>
            <div className={styles.heroPhoto}>
              <Image
                src="/images/landing/vet-exam.webp"
                alt="A veterinarian examining a golden retriever"
                fill
                sizes="(max-width: 760px) 90vw, (max-width: 1280px) 45vw, 545px"
                fetchPriority="high"
                loading="eager"
              />
            </div>
          </div>
        </section>

        <section
          className={styles.workspaces}
          id="workspaces"
          aria-labelledby="workspaces-title"
        >
          <div className={styles.sectionInner}>
            <h2 id="workspaces-title">Find your workspace</h2>
            <ul className={styles.workspaceList}>
              {workspaces.map(({ title, description, action, href, Icon }) => (
                <li className={styles.workspaceCard} key={href}>
                  <span className={styles.workspaceIcon}>
                    <Icon size={23} />
                  </span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <Link className={styles.workspaceLink} href={href}>
                    {action}
                    <ChevronRightIcon size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <Link href={ROUTES.home} aria-label="VertiVet home">
          <Logo size="sm" showTagline={false} />
        </Link>
        <span>© VertiVet</span>
      </footer>
    </div>
  );
}
