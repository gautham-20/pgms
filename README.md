# PGMS — updated version

1. Back up your existing database and project. Extract this ZIP into a new folder.
2. Copy your original `.env` into this folder (not supplied for security). The uploaded config/db.js uses DATABASE_URL and the local PostgreSQL configuration; it is unchanged. For Supabase use your working connection configuration.
3. Run `npm ci` then `npm start`. Startup sync creates the food-skipping table and a non-destructive migration adds complaint and notification fields. The database user must own the relevant tables/type or have permission to alter them.
4. Open the URL using the PORT in your .env.

## Defaults
- Reported: 24 hours; In Progress: 48 hours; Awaiting Confirmation: 24 hours. Escalate once per unchanged status, checked every minute. Existing Fixed records remain closed. Older complaint status age is initialized from updatedAt.
- Only the original reporter confirms Fixed or reopens. Others can join open issues once and see affected names. Owner sees only owned PGs.
- Tomorrow's meal skipping form closes at 9 PM IST. Reminder at/after 6 PM, summary at/after 9 PM; each daily reminder is deduplicated. No submission means expected attendance. Today's and tomorrow's expected meal counts are shown to warden.
- Notifications are in-app and polled every five seconds. The server must be running for scheduled checks; sleeping hosting services can miss the evening reminder window. No browser push while closed.
- Existing unrelated modules are preserved. No live database or browser integration test was performed.

## Browser verification
1. Owner creates PG, approves warden; warden approves two residents.
2. Resident A raises complaint; resident B joins; check names/count and warden/owner notification.
3. Warden starts and marks Fixed; verify Awaiting Confirmation. Resident A selects Not Fixed, then repeat and confirm Fixed. Resident B cannot confirm.
4. In a test database, backdate status_changed_at on an open complaint beyond its threshold; verify owner receives one escalation after scheduler check.
5. Before 9 PM IST, save/update meal choices and compare warden summary. Verify reminders at scheduled times with server running.

## Food facility and rent
- Owner selects optional, mandatory or no food when creating a PG. Existing PGs become optional and existing residents retain food access by default.
- Warden can change approved residents in an optional-food PG through Residents. No-food and mandatory-food PG rules cannot be overridden.
- Monthly rent is base room rent plus Rs. 2000 for food. No meal-skip discounts or payment processing.
- Food menu, skipping, feedback and reminders are restricted to eligible accounts; meal counts exclude unsubscribed residents. Current/future skip records are cleared when a resident switches off food.
- Existing database migration adds two columns without dropping tables. Back up before deployment.
- Uploaded push helper/service worker are preserved, but the source does not implement complete push subscriptions or delivery.
- Syntax checks only; live database and browser tests still required.

## Signup and vacating fixes
- Signup food preference is visible, enabled and required only for residents selecting an optional-food PG. Switching role or PG clears stale selections. Mandatory/no-food plans are applied by the server, and wardens never receive a food preference.
- The vacating form uses today's IST date as its minimum; earlier dates cannot be submitted. Native date pickers may still show earlier days greyed out. Server validation independently rejects earlier or invalid dates.
- No schema changes are needed for these fixes. Existing startup migration is preserved. All JavaScript files passed syntax checks; route logic was tested with mocked models. Full browser and live database testing remain necessary.
