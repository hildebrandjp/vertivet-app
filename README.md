<div align="center">

# VertiVet

**A veterinary care platform for pet owners and clinic teams.**

[Quick start](#quick-start) · [Features](#features) · [Configuration](#configuration) · [Development](#development) · [Deployment](#deployment)

</div>

## About VertiVet

VertiVet brings pet care and clinic workflows into one Next.js application. Pet owners can manage pets, appointments, and medical records, while clinic teams have a dedicated portal for daily operations. A separate practice workspace provides database-backed patient registration and booking.

The repository includes a React and TypeScript frontend, a shared UI kit, and a Spring Boot backend that serves practice GraphQL and clinical REST endpoints.

## Features

- **Pet owner portal:** pet profiles, appointment booking, medical records, and account settings.
- **Clinical portal:** patient and client directories, queues and schedules, prescriptions, diagnostics, and staff and practice settings, with veterinarian, staff, and administrator roles.
- **Practice workspace:** clinic membership sign-in, patient registration, and appointment booking with clinic-scoped data.
- **Local demo mode:** prefilled sign-in forms and sample data for exploring the owner and clinical portals without an API.
- **Shared UI kit:** reusable components, CSS Modules, design tokens, and light and dark themes, with a component showcase.

The demo portals use fixtures. With `API_BASE_URL` set, the `/practice` workspace uses Spring GraphQL and the owner and clinical portals use Spring REST when demo mode is disabled. The staging checks cover clinical REST. See [Clinical REST staging checks](#clinical-rest-staging-checks).

## Quick start

Use **Node.js 24** and **Bun 1.4.5**, matching the repository's Docker build and package manager configuration.

```bash
git clone https://github.com/hildebrandjp/vertivet-app.git
cd vertivet-app
bun install --frozen-lockfile
USE_DEMO_ACCOUNT=true npm run dev
```

Open [localhost:3000](http://localhost:3000), then choose a portal:

| Route | Purpose |
| --- | --- |
| [/login](http://localhost:3000/login) | Pet owner demo sign-in |
| [/clinic/login](http://localhost:3000/clinic/login) | Clinical demo sign-in; choose a veterinarian, staff, or administrator role |
| [/showcase](http://localhost:3000/showcase) | Shared UI components and themes |
| [/practice](http://localhost:3000/practice) | Database-backed workspace; complete the setup below first |

The demo login forms prefill the email and password. Submit the regular sign-in button to open the corresponding dashboard with sample data. Demo mode requires neither an API nor database setup for the owner and clinical portals.

## Practice workspace setup

### Spring GraphQL

Start the Spring backend with Java 21 and Maven, using a writable SQLite path. Then run the frontend with `API_BASE_URL` set. These commands use Bash.

```bash
# Terminal 1, from the repository root
cd clinic-backend
SPRING_DATASOURCE_URL=jdbc:sqlite:target/vertivet-dev.sqlite3 mvn spring-boot:run

# Terminal 2, from the repository root
API_BASE_URL=http://localhost:8081 npm run dev
```

Open [localhost:3000/practice](http://localhost:3000/practice). Sign in to `demo-central` or `demo-north` as `alex.rivers@example.com` with the backend's configured `DEMO_PASSWORD`. Compose sets `API_BASE_URL` automatically.

The browser sends GraphQL requests to Next.js at `/api/graphql`. Next.js forwards them to Spring at `/graphql` and keeps the session in an HttpOnly cookie. Spring resolves the clinic from the authenticated membership and stores registrations and bookings in its configured database.

### Standalone local workspace

With `API_BASE_URL` unset, the workspace uses the local TypeScript GraphQL service. Its database and credentials are separate from Spring's. Switching backends switches the records shown in the workspace. To prepare the local database, run the following in Bash.

```bash
npm run db:migrate
read -r -p 'Demo email: ' VERTIVET_SEED_EMAIL
read -r -s -p 'Demo password (12+ characters): ' VERTIVET_SEED_PASSWORD
printf '\n'
export VERTIVET_SEED_EMAIL VERTIVET_SEED_PASSWORD
npm run db:seed
unset VERTIVET_SEED_EMAIL VERTIVET_SEED_PASSWORD
npm run dev
```

If the development server is already running, skip the final command. Open [localhost:3000/practice](http://localhost:3000/practice) and sign in with clinic ID `demo-central` or `demo-north` and the credentials you supplied.

Seed only development databases. The same seeded user belongs to both clinics, allowing you to switch clinics and verify that their records remain separate. These credentials are separate from the portal demo accounts and the Spring Boot backend's seeded accounts.

The database defaults to `.data/vertivet.sqlite3`. Sessions belong to clinic memberships, and the service derives the clinic from the authenticated session. Tenant-owned records use composite keys and foreign keys. The workspace loads 20 patients and 20 upcoming appointments per page; the appointment picker uses the current patient page.

## Configuration

### Web application

Set these variables in the application server environment. For Docker Compose, configure them in the deployment directory's `.env` file and recreate the web container.

| Variable | Purpose and default |
| --- | --- |
| `USE_DEMO_ACCOUNT` | Set to `true` for fixture-based portal sign-in, or `false` for backend sign-in. When unset, demo mode is enabled only outside production when `API_BASE_URL` is absent. |
| `API_BASE_URL` | Spring base URL for REST and practice GraphQL. Compose defaults to `http://clinic-backend:8081`. |
| `VERTIVET_DB_PATH` | Practice workspace SQLite path; defaults to `.data/vertivet.sqlite3`. Use an absolute path on a persistent writable volume for deployment. |
| `VERTIVET_ORIGIN` | External HTTPS origin when the app runs behind a reverse proxy. |
| `VERTIVET_SEED_EMAIL` | Email used by `npm run db:seed` for the practice workspace. |
| `VERTIVET_SEED_PASSWORD` | Password used by the practice seed command; at least 12 characters. |

`VERTIVET_DB_PATH` applies to the Next.js practice database. The Spring Boot database is configured separately through the datasource variables below. SQLite deployment assumes a single writable database volume for each service.

### Clinic REST backend

The [Spring Boot service](clinic-backend/) uses Java 21 and listens on port `8081` by default. [Docker Compose](compose.yaml) runs it as `clinic-backend` and points the web container at it.

| Variable | Purpose and default |
| --- | --- |
| `SPRING_DATASOURCE_URL` | JDBC URL; defaults to `jdbc:sqlite:/data/vertivet.sqlite3`. Set a MySQL JDBC URL to use MySQL. |
| `SPRING_DATASOURCE_USERNAME` | Database username, when required. |
| `SPRING_DATASOURCE_PASSWORD` | Database password, when required. |
| `SPRING_DATASOURCE_DRIVER` | Defaults to `org.sqlite.JDBC`; use `com.mysql.cj.jdbc.Driver` for MySQL. |
| `DEMO_PASSWORD` | Password for the backend's seeded demo accounts; defaults to `VertivetDemo2026!`. This does not change the frontend fixture password. |
| `CORS_ORIGIN` | Allowed web origin; defaults to `http://localhost:3000`. Compose derives it from `VERTIVET_ORIGIN`. |

Seeded backend accounts authenticate at `POST /auth/login` with `email`, `password`, and `clinic` (`demo-central` or `demo-north`). To use the backend from the web app, set `USE_DEMO_ACCOUNT=false` and configure `API_BASE_URL`.

[Flyway migrations](clinic-backend/src/main/resources/db/migration/) manage the backend schema. Existing databases are automatically baselined at version `0` before pending migrations run. Migrations are forward-only in the Community edition. SQLite uses Flyway core's support; MySQL uses Flyway's database module.

## Development

### Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server. |
| `npm run build` | Create a production build. |
| `npm start` | Start the production server after building. |
| `npm run lint` | Run Biome checks. |
| `npm run format` | Format supported files with Biome. |
| `npm run db:migrate` | Apply practice database migrations. |
| `npm run db:seed` | Seed the development practice clinics using the supplied credentials. |
| `npm run test:practice` | Check the GraphQL service and tenant constraints against an in-memory SQLite database. |
| `npm run test:clinical-api` | Check the clinical REST API using configured staging fixtures. |

### Repository structure

| Path | Responsibility |
| --- | --- |
| `app/(auth)/` | Owner authentication pages and shared sign-in logic |
| `app/(app)/` | Pet owner portal |
| `app/(clinical)/` | Clinical portal |
| `app/practice/` | Practice workspace frontend |
| `app/api/graphql/` | Same-origin practice GraphQL gateway and session-cookie adapter |
| `app/shared/` | Shared UI, themes, forms, utilities, and server helpers |
| `server/practice/application/` | Practice use cases and persistence contract |
| `server/practice/infrastructure/` | Knex and SQLite persistence, migrations, and isolation tests |
| `server/practice/graphql/` | Practice GraphQL schema |
| `shared/practice/` | Shared practice contracts |
| `clinic-backend/` | Spring Boot REST and practice GraphQL services |
| `scripts/` | Practice database CLI and clinical API contract checks |

See the [UI kit guide](app/shared/ui/README.md) for component and theme conventions, and [AGENTS.md](AGENTS.md) for repository-specific agent guidance.

## Deployment

The repository provides a [web Dockerfile](Dockerfile), a [backend Dockerfile](clinic-backend/Dockerfile), and a production [Compose stack](compose.yaml).

- The web image builds a standalone Next.js server and runs practice database migrations before startup.
- Compose persists the web practice database in the `data` volume and the backend database in `clinic-data`.
- The web service binds to `127.0.0.1:3020` on the host. Put a TLS reverse proxy in front of it and set `VERTIVET_ORIGIN` to the public HTTPS origin.
- Compose pulls published images. Configure `IMAGE_REPOSITORY`, `IMAGE_TAG`, `CLINIC_IMAGE_REPOSITORY`, and `CLINIC_IMAGE_TAG` when using your own registry or release tags.

The [deployment workflow](.github/workflows/deploy.yml) builds the web image for pull requests to `master`. Runs on `master` publish both images to GHCR and deploy them to the VPS. It uses the repository secrets `GHCR_USER`, `GHCR_TOKEN`, `VPS_HOST`, `VPS_USER`, and `VPS_SSH_KEY`.

For deployments outside the provided Docker image, run practice migrations before starting the app and persist the SQLite file on a writable volume.

## Clinical REST staging checks

`npm run test:clinical-api` checks the REST backend used by `/clinic`. By default it sends read-only requests directly to the staging API, so the portal's server checks cannot hide an API permission mismatch.

Set `VERTIVET_STAGING_API_URL` to the staging API origin. In two separate staging clinics, seed one owner and one patient each. Use globally distinct patient IDs, owner IDs, and unique patient search terms. Add a chart entry and vitals to each patient so the role checks can detect accidental disclosure. Set the following environment variables through your local secret store or CI:

| Clinic A | Clinic B | Value |
| --- | --- | --- |
| `VERTIVET_A_VET_TOKEN` | `VERTIVET_B_VET_TOKEN` | Veterinarian bearer token |
| `VERTIVET_A_STAFF_TOKEN` | `VERTIVET_B_STAFF_TOKEN` | Clinic staff bearer token |
| `VERTIVET_A_ADMIN_TOKEN` | `VERTIVET_B_ADMIN_TOKEN` | Clinic administrator bearer token |
| `VERTIVET_A_PATIENT_ID` | `VERTIVET_B_PATIENT_ID` | Seeded patient ID |
| `VERTIVET_A_PATIENT_QUERY` | `VERTIVET_B_PATIENT_QUERY` | Unique search term for that patient |
| `VERTIVET_A_OWNER_ID` | `VERTIVET_B_OWNER_ID` | Seeded owner ID |

With disposable staging patients, run `VERTIVET_STAGING_WRITE_CHECKS=1 npm run test:clinical-api` to include exam-note and practice settings write checks. The run creates one labeled exam note in each clinic, verifies that denied requests leave no note, and briefly toggles and restores the audio-alert setting in each clinic. Use isolated test clinics, and reset the disposable fixtures after the run.

The staging pilot also needs checks for the remaining clinical commands. Walk one visit from staff intake through veterinarian exam and result release. Confirm the released result appears in the correct owner's medical records. Check that audit entries identify the actor, clinic, action, and record for result releases, client exports, and practice settings changes. Confirm how prescription drafts become active with the clinic team before enabling that transition.
