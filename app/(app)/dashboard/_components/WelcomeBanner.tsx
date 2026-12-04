import Image from "next/image";
import { Suspense } from "react";
import { APP_LOCALE } from "@/app/shared/config/locale";
import { ROUTES } from "@/app/shared/config/routes";
import { ButtonLink } from "@/app/shared/ui/Button";
import { formatList } from "@/app/shared/utils/text";
import { DASHBOARD_CONTENT } from "../../_lib/content";
import { getPets } from "../../_lib/data/pets";
import { getCurrentUser } from "../../_lib/data/settings";
import styles from "./WelcomeBanner.module.css";

const { eyebrow, tagline, image } = DASHBOARD_CONTENT.welcome;
const GENERIC_PETS_LINE =
  "Manage visits and keep your pets feeling their best.";

async function FirstName() {
  const user = await getCurrentUser();
  return <>, {user.firstName}</>;
}

async function PetsLine() {
  const pets = await getPets();
  const hasPets = pets.length > 0;
  return (
    <>
      <p className={styles.supporting}>
        {hasPets
          ? `Manage visits and keep ${formatList(
              pets.slice(0, 3).map((pet) => pet.name),
              APP_LOCALE,
            )} feeling their best.`
          : "Add your first pet to start managing visits."}
      </p>
      <ButtonLink
        href={hasPets ? ROUTES.newAppointment : ROUTES.newPet}
        size="lg"
        className={styles.cta}
      >
        {hasPets ? "Book appointment" : "Add your first pet"}
      </ButtonLink>
    </>
  );
}

/**
 * Hero greeting. Everything is static except the name and pet names, which
 * stream into the already-painted banner (no layout shift: inline text).
 */
export function WelcomeBanner() {
  return (
    <section className={styles.banner} aria-labelledby="welcome-title">
      <div className={styles.content}>
        <span className={styles.accentBar} aria-hidden="true" />
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h1 id="welcome-title" className={styles.title}>
          Welcome back
          <Suspense fallback={null}>
            <FirstName />
          </Suspense>
          .
        </h1>
        <p className={styles.tagline}>{tagline}</p>
        <Suspense
          fallback={<p className={styles.supporting}>{GENERIC_PETS_LINE}</p>}
        >
          <PetsLine />
        </Suspense>
      </div>
      <div className={styles.media}>
        <Image
          src={image.src}
          width={image.width}
          height={image.height}
          alt=""
          preload
          sizes="(min-width: 1024px) 380px, 100vw"
          className={styles.image}
        />
      </div>
    </section>
  );
}
