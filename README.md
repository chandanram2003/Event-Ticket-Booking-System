# Gather | Event Ticket Booking System

Gather is a full-stack React SPA for discovering upcoming events, reserving tickets and managing bookings. Administrators can create, edit and delete events and add seats. The Express API uses TypeScript and a persistent SQLite file.

## Prerequisites

- Node.js 22.17+ (22.x) or 24+, npm and Git.
- Windows PowerShell or a terminal on macOS/Linux.

## Run locally

1. Clone the repository and enter the project folder. If you received the Git bundle, place it in the current folder and run:

   ```sh
   git clone Chandan-Ram.bundle event-ticket-booking
   cd event-ticket-booking
   npm ci
   ```

   If you cloned a public repository, run `npm ci` from its root.

2. Copy `.env.example` to `.env` using `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` on macOS/Linux.
3. Generate a local signing secret with the following command and paste the output into `JWT_SECRET` in `.env`. Set `ADMIN_PASSWORD` to a private password of at least eight characters. The API creates the administrator on first start with the configured email and password.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

4. Start the API in the project folder:

   ```sh
   npm run api
   ```

5. Open a second terminal in the same folder and start the frontend:

   ```sh
   npm run dev
   ```

6. Open [http://localhost:5173](http://localhost:5173). Sign in as the administrator and create a future event. Sign out and register a regular user to book and cancel tickets.

The Vite development proxy forwards `/api` to `127.0.0.1:3000`. Keep the default API port for development. To run the built app with a single server, run `npm run build`, start the API and open [http://127.0.0.1:3000](http://127.0.0.1:3000).

SQLite data is stored in `data/tickets.sqlite` by default. The same file retains records across restarts. Changing `ADMIN_PASSWORD` in `.env` only affects creation of a new administrator. For a clean local demo without affecting existing data, point `DATABASE_PATH` at a new database file.

## API and business rules

All authenticated requests use `Authorization: Bearer <token>`. Register and login both return a token and the signed-in user's role. Public registration creates regular users. Passwords are salted and hashed with scrypt.

| Method and path | Access | Purpose |
| --- | --- | --- |
| POST /api/auth/register | Public | Register with `name`, `email` and `password` |
| POST /api/auth/login | Public | Sign in with `email` and `password` |
| GET /api/events | Signed in | List upcoming events |
| GET /api/events/search | Signed in | Filter by name, venue, category, date or price |
| POST /api/events | Admin | Create an event |
| PUT /api/events/:id | Admin | Update event details |
| DELETE /api/events/:id | Admin | Remove an event from the listing |
| POST /api/events/:id/add-seats | Admin | Increase available seats with `{ "seats": 5 }` |
| POST /api/events/:id/book | Signed in | Reserve seats with `{ "tickets": 2 }` |
| GET /api/bookings/me | Signed in | List the current user's bookings |
| POST /api/bookings/:id/cancel | Booking owner | Cancel a confirmed booking before the event starts |

Event writes take `code`, `name`, `venue`, `category`, `startsAt` (ISO UTC), `price` (INR), and `seats` (available seat count). Codes are normalized to uppercase and are unique across the database. Search accepts `name`, `venue`, `category`, `from`, `to`, `minPrice` and `maxPrice`. Price and date bounds are inclusive. Date-only API filters use UTC. The browser translates local calendar selections to UTC bounds before sending them.

SQLite write transactions keep inventory and booking changes together. Booking validates quantity and event time and stores the transaction price in integer paise. Cancellation verifies ownership and event time within the same transaction that restores inventory. The admin form sends `expectedSeats` with edits so concurrent inventory changes trigger a conflict. Deletion retains historical booking records and rejects deletion of upcoming events with confirmed reservations.

## Tests

```sh
npm test
npm run coverage
npm run typecheck
npm run build
```

Tests use a real temporary SQLite file and exercise the API through HTTP. See [the test report](docs/test-report.md) for results and [the Git history](#development-history) for the TDD sequence.

## Screenshots

### Upcoming events

![Upcoming events showing filters, prices and seat availability](docs/events.png)

### My bookings

![A buyer's confirmed booking and cancellation action](docs/bookings.png)

### Administrator dashboard

![Administrator controls for editing and deleting events and adding seats](docs/admin.png)

## Development history

Run `git log --reverse --format=full` to inspect the commits. The first tests ran before the API implementation. A later test also reproduced a stale administrator edit resetting updated availability before the fix. The prepared-query refactor followed passing tests.

## My AI Usage

- **Tool used.** ChatGPT Codex assisted with this assessment.
- **Scope.** Codex read the brief, translated requirements into integration tests, ran the first failing tests, drafted the API and database implementation, built the React UI, and wrote the documentation. Codex also used browser automation to exercise the app and capture screenshots, and generated the Git bundle. AI-assisted commits carry a co-author trailer.
- **Workflow reflection.** The initial HTTP tests defined expected responses before implementation. During a later pass, a failing test exposed how a stale administrator edit could overwrite a seat count after a purchase. Reproducing that issue first made it possible to check the intended fix. The browser check then verified the handoff between the React forms and the API.
- **AI session history.** The full assessment conversation must be added under [prompts/](prompts/) before submitting. See that folder for the export step.
