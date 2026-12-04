This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Demo sign-in

The deployable clinic backend is now a separate Spring Boot service in `clinic-backend/`. It supports SQLite by default and MySQL through `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, and `SPRING_DATASOURCE_DRIVER=com.mysql.cj.jdbc.Driver`. `compose.yaml` runs it as `clinic-backend` and points the web container at it. Schema changes are managed by Flyway under `clinic-backend/src/main/resources/db/migration`; migrations are forward-only in the Community edition. Existing databases are automatically baselined at version `0` before pending migrations run. The seeded demo clinic accounts use the shared `DEMO_PASSWORD` (default `VertivetDemo2026!`) and can authenticate at `POST /auth/login` with `email`, `password`, and `clinic` (`demo-central` or `demo-north`). The GitHub workflow publishes both the web and clinic-backend images before deployment.

Set `USE_DEMO_ACCOUNT=true` in the application server environment to enable demo sign-in at `/login` and `/clinic/login`. The login forms prefill the demo email and password. Submit the regular login button to open the corresponding dashboard with sample data. The clinical portal defaults to the veterinarian and also offers clinic staff and administrator roles.

For Docker Compose, set the flag in the deployment directory’s `.env` and recreate the web container. Demo mode uses fixtures and needs no `API_BASE_URL`. Set `USE_DEMO_ACCOUNT=false` and configure `API_BASE_URL` to use the real backend. When the flag is unset, local development without an API keeps its demo behavior and production defaults to regular sign-in.

## Database-backed practice workspace

Use Node.js 24 and Bun 1.4.5. Install dependencies and prepare a local SQLite database:

```sh
bun install --frozen-lockfile
npm run db:migrate
read -r -p 'Demo email: ' VERTIVET_SEED_EMAIL
read -r -s -p 'Demo password (12+ characters): ' VERTIVET_SEED_PASSWORD
printf '\n'
export VERTIVET_SEED_EMAIL VERTIVET_SEED_PASSWORD
npm run db:seed
unset VERTIVET_SEED_EMAIL VERTIVET_SEED_PASSWORD
npm run dev
```

Open `/practice` and sign in with clinic ID `demo-central` or `demo-north` and the credentials you supplied. Seed only development databases. The same demo user belongs to both clinics so you can switch clinics and verify that their records are separate.

SQLite files default to `.data/vertivet.sqlite3`. Set `VERTIVET_DB_PATH` to an absolute path on a persistent writable volume when the database must survive redeploys. For a deployment behind a reverse proxy, set `VERTIVET_ORIGIN` to the external HTTPS origin. Run migrations before starting the app.

- `server/practice/application` contains the use cases and persistence contract.
- `server/practice/infrastructure` implements the contract with Knex and SQLite migrations.
- `server/practice/graphql` exposes the use cases through the GraphQL schema. The Next.js route at `/api/graphql` is the HTTP and session-cookie adapter.
- `app/practice` is the frontend for staff sign-in, patient registration, and booking. The owner and clinical portals use REST contracts that can be served by the built-in backend.

Run `npm run test:practice` to verify the GraphQL service and tenant constraints against an in-memory SQLite database.

A session belongs to a clinic membership. Tenant-owned records use composite keys and foreign keys, and the service derives the clinic from the authenticated session. The workspace loads 20 patients and 20 upcoming appointments per page. The appointment picker uses the current patient page. SQLite deployment assumes a single writable database volume.

## Clinical REST staging checks

`npm run test:clinical-api` checks the REST backend used by `/clinic`. By default it sends read-only requests directly to the staging API, so the portal's server checks cannot hide an API permission mismatch.

Set `VERTIVET_STAGING_API_URL` to the staging API origin. In two separate staging clinics, seed one owner and one patient each. Use globally distinct patient IDs, owner IDs, and unique patient search terms. Add a chart entry and vitals to each patient so the role checks can detect accidental disclosure. Set the following environment variables through your local secret store or CI:

| Clinic A | Clinic B | Value |
| --- | --- | --- |
| `VERTIVET_A_VET_TOKEN` | `VERTIVET_B_VET_TOKEN` | Veterinarian bearer token |
| `VERTIVET_A_STAFF_TOKEN` | `VERTIVET_B_STAFF_TOKEN` | Clinic Staff bearer token |
| `VERTIVET_A_ADMIN_TOKEN` | `VERTIVET_B_ADMIN_TOKEN` | Clinic Administrator bearer token |
| `VERTIVET_A_PATIENT_ID` | `VERTIVET_B_PATIENT_ID` | Seeded patient ID |
| `VERTIVET_A_PATIENT_QUERY` | `VERTIVET_B_PATIENT_QUERY` | Unique search term for that patient |
| `VERTIVET_A_OWNER_ID` | `VERTIVET_B_OWNER_ID` | Seeded owner ID |

With disposable staging patients, run `VERTIVET_STAGING_WRITE_CHECKS=1 npm run test:clinical-api` to include exam-note and practice settings write checks. The run creates one labeled exam note in each clinic, verifies that denied requests leave no note, and briefly toggles and restores the audio-alert setting in each clinic. Use isolated test clinics, and reset the disposable fixtures after the run.

The staging pilot also needs checks for the remaining clinical commands. Walk one visit from staff intake through veterinarian exam and result release. Confirm the released result appears in the correct owner's medical records. Check that audit entries identify the actor, clinic, action, and record for result releases, client exports, and practice settings changes. Confirm how prescription drafts become active with the clinic team before enabling that transition.

### Built-in Next.js REST backend

Set `VERTIVET_LOCAL_CLINICAL_REST=1` and `USE_DEMO_ACCOUNT=false` to use the Knex/SQLite backend. In this mode Next.js defaults to calling its own REST handlers over loopback. Leave `API_BASE_URL` unset unless you need to override that address. The Docker entry point runs migrations before accepting traffic. For a local Node process, run `npm run db:migrate` first.

Provision the first clinic administrator with `npm run db:provision` (or `node practice-db.mjs provision` inside the deployment image). Supply `VERTIVET_CLINIC_ID` (slug), `VERTIVET_CLINIC_NAME`, `VERTIVET_STAFF_NAME`, `VERTIVET_STAFF_EMAIL`, and a secret-store sourced `VERTIVET_STAFF_PASSWORD`. The optional `VERTIVET_STAFF_ROLE` accepts `administrator`, `veterinarian`, or `staff`. To configure a clinic's room and medication catalog while provisioning, set `VERTIVET_CLINIC_RESOURCES` to JSON with `rooms` and `medications` arrays, each containing entries with an `id` and `name`. Staff sign in with the clinic slug. Owners can register via the app. Clinic account requests are stored for operator review and never create staff credentials automatically.

| Setting | Purpose |
| --- | --- |
| `VERTIVET_BOOKING_CLINIC` | Slug of the clinic accepting online bookings. The current owner flow books into one configured clinic. |
| `VERTIVET_BOOKING_SERVICES` | JSON array of clinic-approved services. Each entry needs `id`, `name`, `description`, `durationMinutes`, `priceCents`, and an `icon` of `checkup`, `vaccination`, `grooming`, or `consultation`. |
| `APP_TIME_ZONE` | Clinic IANA time zone for availability and queue dates. Defaults to UTC. |
| `VERTIVET_ORIGIN` | Public HTTPS site origin for recovery links and proxy configuration. |
| `VERTIVET_MAIL_API_KEY`, `VERTIVET_MAIL_FROM` | Resend key and verified sender for password recovery. Configure these through your normal secret store. |

Appointments are persisted in the owner's account and the clinic's queue. The booking service uses clinic hours, service duration, and the cleanup buffer to guard a single consultation lane. Clinic staff check in and call patients, and veterinarians start and complete exams. Veterinarians can record a lab result and then release it, or activate an internal prescription draft and record refill authorizations. Results are visible in the owner portal only after release and only through the pet link formed at booking. Staff-entered patients have no automatic owner account link. Prescription actions record clinic decisions and do not transmit prescriptions to a pharmacy.

Password reset links expire after 30 minutes, are single-use, and revoke prior sessions on completion. The local suite exercises reset completion without sending email. Before rollout, confirm delivery from the configured sender to a staging mailbox, confirm the clinic's service catalog, and run the workflow checks. Use one app instance with a persistent SQLite volume and verify backups through a restore rehearsal.

Run `npm run build`, `npm run test:clinical-api:local`, and `npm run test:practice`. The HTTP suite creates and removes a temporary database, runs the role contract across two clinics, and exercises bookings, queue changes, order release, prescription transitions, session revocation, and rate limiting. External REST configurations remain available when the built-in backend is disabled.
