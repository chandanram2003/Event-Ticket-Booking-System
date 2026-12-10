# Test report

The API suite ran on Node.js 24 against a temporary file-backed SQLite database. It exercises authentication, administrator privileges, unique event codes, combined filters, ticket quantity checks, historical prices, booking ownership, cancellation, event start boundaries, concurrent purchases, stale edits and persistence across process-level app restarts.

## API test and coverage output

Run `npm run coverage` from the project root. The report covers the API logic, SQLite setup, security and validation modules. It excludes the production server entry point and frontend code.

```text

> coverage
> node --test --experimental-test-coverage --test-coverage-include='server/*.ts' --test-coverage-exclude=server/index.ts test/*.test.ts

✔ authentication rejects bad tokens, duplicate emails and incorrect passwords (230.440545ms)
✔ admin manages events and unique codes, including updates (22.620527ms)
✔ upcoming list and combined search honor all filters and inclusive price bounds (13.332815ms)
✔ booking validates quantities, preserves historical price and isolates ownership (24.477027ms)
✔ booking and cancellation are blocked once the event starts (8.314552ms)
✔ simultaneous requests cannot oversell and bookings survive a restart (56.531139ms)
✔ an admin edit with stale availability cannot undo a concurrent booking (8.158873ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 806.258664
ℹ start of coverage report
ℹ -----------------------------------------------------------------
ℹ file           | line % | branch % | funcs % | uncovered lines
ℹ -----------------------------------------------------------------
ℹ server         |        |          |         |
ℹ  app.ts        |  97.42 |    87.65 |   96.67 | 182-183 227-230
ℹ  db.ts         | 100.00 |   100.00 |  100.00 |
ℹ  security.ts   | 100.00 |   100.00 |  100.00 |
ℹ  validation.ts |  92.31 |    90.24 |  100.00 | 24-25 40-41 67-68
ℹ -----------------------------------------------------------------
ℹ all files      |  96.69 |    89.15 |   97.78 |
ℹ -----------------------------------------------------------------
ℹ end of coverage report
```

## Browser and build verification

- `npm run build` completed successfully.
- A Chromium smoke check against the production build verified admin sign-in, create/edit/delete, seat addition, buyer registration, the sold-out state, date and name filters, ticket purchase, cancellation, and restored seats.
- At a 390-pixel viewport the buyer dashboard fit without horizontal overflow. The browser reported no uncaught page errors during the check.
- Screenshots in the README were captured from this browser run with synthetic accounts and events.
