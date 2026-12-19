# PG Management System (PGMS)

## About the Project

PG Management System (PGMS) is a web-based application designed to simplify the daily operations of Paying Guest (PG) accommodations. It connects owners, wardens and residents through a common platform for managing accommodation, maintenance complaints, food services, notices and notifications.

The main objective is to improve communication, ensure accountability in complaint resolution and reduce food wastage through advance meal-skipping information. The application provides role-based access so that users can perform operations according to their responsibilities and assigned PG.

**Live website:** https://pgms-q31g.onrender.com/  
**GitHub repository:** https://github.com/gautham-20/pgms

## Problem Statement

Traditional PG management often depends on verbal communication, paper records and messaging groups. Complaints may be overlooked or marked resolved without resident confirmation, and kitchens may prepare excess food because residents' meal preferences are not known in advance.

PGMS addresses these problems through centralized complaint tracking, dual-confirmation resolution, automatic escalation and meal attendance planning.

## Key Features

- Role-based authentication and authorization for owners, wardens and residents.
- Multiple PG management, room capacity, allocation and rent management.
- Public and private complaints, predefined issue categories, optional photos and shared support for public issues.
- Dual-confirmation complaint resolution and automatic escalation to the owner.
- Daily food menus, weekly food feedback and meal skipping.
- Dynamic rent display, owner-generated monthly bills and warden-recorded collections verified by the owner.
- Notice board, in-app notifications and optional opt-in browser push alerts.
- Resident vacating requests and checkout management.
- PG-specific signup food options and prevention of past vacating dates.

## User Roles

| Owner | Warden | Resident |
| --- | --- | --- |
| Create and manage multiple PGs | Manage assigned PG | View common complaint dashboard |
| Create rooms and set rent | Approve residents and allocate rooms | Raise and support complaints |
| Approve wardens | Update complaint status | Confirm complaint resolution |
| Monitor complaints and escalations | Publish menus and notices | View menus and submit feedback |
| Configure PG food facilities | Manage food preferences and meal counts | Submit meal-skipping preferences |
| Verify PG rent collections | Record rent collections and manage checkout | View bill and collection status |

## Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express.js |
| ORM | Sequelize |
| Database | PostgreSQL (local or Supabase with appropriate connection configuration) |
| Authentication | JSON Web Token (JWT) |
| Password security | bcrypt |
| API security | Helmet, authentication rate limiting, role-based middleware |
| Deployment | Render, GitHub |

## Application Architecture

```text
Owner / Warden / Resident
           |
HTML / CSS / JavaScript
           |
Fetch API (HTTP / JSON)
           |
Express server and middleware
           |
Routes and business services
           |
Sequelize ORM
           |
PostgreSQL database
```

The frontend sends REST API requests to Express. Protected routes verify the JWT and user permissions. Sequelize performs database operations, and the backend returns JSON responses that the frontend uses to update the interface.

## Core Workflows

### Complaint Management

```text
Reported -> In Progress -> Awaiting Confirmation -> Fixed
                ^                    |
                +---- Not Fixed -----+
```

The warden marks the repair as complete, but only the original reporter can confirm final resolution. If the resident selects Not Fixed, the complaint returns to In Progress. Other residents in the same PG can support an open public complaint without creating duplicate reports.

#### Complaint visibility and photo evidence

Residents select **Public** or **Private** when submitting a complaint. Public complaints appear on the common board for approved members of the same PG and its management. A private complaint is visible to its original reporter in My Complaints, the assigned warden and the owner of that PG. Residents cannot join private complaints, including by calling the like API directly. Owners cannot see other owners' PGs.

Public complaints provide Wi-Fi, water supply, electricity, bathroom/plumbing, cleaning/hygiene, food/dining, pest control, common area maintenance, laundry, security/safety, noise and Other categories. The category can prefill the editable complaint title. Other lets residents enter their own title and multiline description. Private complaints have a free-text title and description. Both modes support one optional JPG, PNG or WebP photo up to 5 MB.

Photos are uploaded server-side to Cloudinary as authenticated assets. The app stores the asset ID and format in PostgreSQL, not image bytes or a public URL. The browser loads photo bytes through the JWT-protected PGMS endpoint, which checks the complaint's PG and visibility before fetching the image. See [Cloudinary access control](https://cloudinary.com/documentation/control_access_to_media) and [request signing](https://cloudinary.com/documentation/authentication_signatures). Never place the API secret in frontend JavaScript. No unsigned upload preset is needed.

Existing complaints stay public (their original behavior); the startup migration adds the new columns without dropping complaint records. The existing dual-confirmation and escalation workflow applies to both visibility types. The desktop dashboard uses a left sidebar from 1024px; smaller screens retain the original top navigation.

| Unchanged status | Escalation threshold |
| --- | --- |
| Reported | 24 hours |
| In Progress | 48 hours |
| Awaiting Confirmation | 24 hours |

The scheduler checks approximately every minute and escalates once per unchanged status.

### Food Management and Rent

| PG food plan | Resident signup behaviour |
| --- | --- |
| Without food | Automatically without food |
| Mandatory food | Automatically with food |
| Optional food | Resident selects with or without food |

Wardens do not select a personal food preference. Food features for residents are restricted according to eligibility, and the warden can change an approved resident's preference in an optional-food PG.

Monthly rent = base room rent + the PG-specific food charge if food is included. New arrivals are prorated from their allocation date through the last billable day (month end or approved vacating date, whichever is earlier). Existing residents without a recorded joining date retain the full-month rate. Bills are due on the final day of the billing month. The owner generates a bill for the current month from approved residents and their current rooms. Each bill saves a snapshot of the amount; later rent changes do not change an existing bill. An owner or the assigned PG warden records a **full payment** with amount, method and reference. Warden collections are shown as **Collected** until verified. Direct owner receipts are recorded as final payments, not presented as independent verification. The owner checks cash handed over or the bank record, then **Verifies** or **Rejects** the collection. Rejection shows **Disputed** rather than claiming that the resident still owes money; the reason and attempt remain visible, and a corrected collection can be recorded. No payment gateway or automatic collection is included. Older bills previously marked Paid remain historical records; they are not silently relabelled as verified.

Residents can submit or update tomorrow's meal-skipping preferences before 9 PM IST. Reminders are generated from 6 PM until 9 PM, and wardens receive a summary from 9 PM. Expected meal counts exclude residents who are not eligible for food and those skipping the relevant meal. No submission means expected attendance. Skipping meals does not reduce rent.

### Notifications and Vacating

Notifications are stored in the database and retrieved by the frontend through polling approximately every five seconds. The header bell shows the unread count. With VAPID variables configured, a signed-in user can also opt into browser push alerts over HTTPS (or localhost). A service worker delivers those alerts when the dashboard is closed; browser permission and a valid subscription are required. Logout removes that browser's subscription. Users can mark their own notifications as read. Vacating requests accept today or future dates only; checkout is allowed on or after the approved date only after all bills are settled, including the approved final month. Former residents retain read-only rent history.

All displayed timestamps use `YYYY-MM-DD, HH:mm IST`, including bill payments, collection history, complaint creation and notification times. Calendar-only fields such as feedback week and vacating date remain `YYYY-MM-DD`. The database continues to store its timestamps normally; this is a browser display change.

## Database Design

The Sequelize models represent these entities:

| Model | Purpose |
| --- | --- |
| PG | Accommodation and food facility details |
| Room | Room capacity and base rent |
| User | Owner, warden and resident accounts |
| Complaint | Maintenance issues and resolution status |
| ComplaintLike | Residents supporting shared complaints |
| Menu | Daily food menu |
| Feedback | Food feedback |
| Announcement | PG notices |
| Notification | Individual messages and read status |
| FoodSkipping | Daily meal-skipping preferences |
| RentBill | Monthly amount snapshot and manually recorded payment state |
| RentCollection | Each collection attempt, collector, method and owner decision |
| PushSubscription | Browser endpoint for optional alerts |

The relationships are defined in `models/index.js`. The previous `config/db.png` depicted an older schema and has been removed. PostgreSQL enforces one approved warden per PG, one feedback per resident per week, and unique room numbers and menu days within a PG. On an existing database, startup stops with a clear error if conflicting records must be resolved before these constraints can be created.

```mermaid
erDiagram
    User }o--|| PG : resides_in
    User }o--o| Room : occupies
    PG ||--o{ Room : contains
    PG ||--o{ Complaint : receives
    Complaint ||--o{ ComplaintLike : supported_by
    PG ||--o{ Menu : publishes
    PG ||--o{ Announcement : publishes
    User ||--o{ Feedback : submits
    User ||--o{ FoodSkipping : chooses
    User ||--o{ RentBill : billed
    RentBill ||--o{ RentCollection : attempts
    User ||--o{ Notification : receives
    User ||--o{ PushSubscription : subscribes
```

## Project Structure

```text
PGMS/
├── config/           # Database connection
├── models/           # Sequelize models and associations
├── middleware/       # Authentication and food eligibility
├── routes/           # REST API endpoints
├── services/         # Complaint, food, scheduled job and migration logic
├── public/           # HTML, CSS and client-side JavaScript
├── server.js         # Application entry point
├── package.json      # Dependencies and scripts
├── package-lock.json # Locked dependency versions
├── .env.example      # Environment configuration template
└── README.md         # Project documentation
```

## Installation and Setup

Prerequisites: Node.js, npm and an existing PostgreSQL database with a user permitted to create and alter the application's tables.

```bash
git clone https://github.com/gautham-20/pgms.git
cd pgms
npm ci
cp .env.example .env
```

Alternatively, extract the project ZIP, enter the extracted directory and run the last two commands. If upgrading an existing installation, back up the project and database first and retain the working `.env` and database configuration.

Configure `.env` using your own values:

```dotenv
DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/pgms
JWT_SECRET=replace-with-a-long-random-secret
OWNER_NAME=Owner
OWNER_EMAIL=owner@example.com
OWNER_PASSWORD=replace-with-a-strong-password
PORT=3000
DB_SSL=false
# For a provider requiring TLS: DB_SSL=true
# Optional provider CA file: DB_CA_FILE=/absolute/path/to/provider-ca.crt
# Optional browser push keys: VAPID_EMAIL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
# Optional Cloudinary complaint photos:
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

Never commit `.env` or actual credentials. For a hosted PostgreSQL service requiring TLS, set `DB_SSL=true`. A provider CA may be supplied with `DB_CA_FILE`; certificate verification remains enabled. Configure all three VAPID variables to offer browser alerts. Generate a pair with `npx web-push generate-vapid-keys` and keep the private key secret. The public key may be served to the browser.

For complaint photos, create a Cloudinary account and copy its cloud name, API key and API secret from the product environment's dashboard into the three corresponding server environment variables. For Render, add them in Environment settings and redeploy. Without these values, text-only complaints work normally; attaching a photo returns a configuration error. The server uses native Node.js fetch (Node.js 22+ recommended), so no additional npm dependency is required. Check Cloudinary storage/bandwidth limits. If an upload or cloud deletion is interrupted, an orphaned authenticated asset may remain; it can be removed through Cloudinary's Media Library.

```bash
npm start
```

Open http://localhost:3000 (or the port configured in `.env`). On startup the application connects to PostgreSQL, synchronizes missing tables, runs its schema migration, creates the initial owner if none exists, starts scheduled jobs and begins listening for HTTP requests. The owner credentials are used only when creating the initial owner.

## Main API Routes

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/auth/signup` | Register warden or resident |
| POST | `/api/auth/login` | Authenticate and obtain JWT |
| GET | `/api/auth/pgs` | List PGs for signup |
| GET | `/api/auth/me` | Retrieve authenticated user |
| POST | `/api/owner/pgs` | Create PG |
| POST | `/api/owner/rooms` | Create room |
| PATCH | `/api/owner/pgs/:id` | Edit PG details |
| PATCH | `/api/owner/rooms/:id` | Edit room details |
| PATCH | `/api/owner/wardens/:id` | Manage warden approval |
| PATCH | `/api/warden/residents/:id` | Manage resident approval/allocation |
| POST | `/api/resident/complaints` | Raise complaint |
| GET | `/api/resident/complaint-categories` | List predefined categories |
| GET | `/api/resident/complaints` | View own public and private reports |
| GET | `/api/common/complaints` | View permitted complaints |
| GET | `/api/common/complaints/:id/image` | View authorized photo |
| POST | `/api/common/complaints/:id/like` | Support complaint |
| PATCH | `/api/warden/complaints/:id` | Update complaint status |
| PATCH | `/api/resident/complaints/:id/confirm` | Confirm repair |
| POST | `/api/food/mine` | Save meal-skipping preferences |
| GET | `/api/food/summary` | View expected meal counts |
| POST | `/api/resident/vacating` | Submit vacating request |
| GET | `/api/notifications` | Retrieve notifications |
| PATCH | `/api/notifications/:id` | Mark notification as read |
| POST | `/api/notifications/subscribe` | Save browser push subscription |
| POST | `/api/rent/pgs/:id/generate` | Generate current month's bills |
| GET | `/api/rent/pgs/:id` | Owner view of PG bills |
| GET | `/api/rent/assigned` | Warden views assigned PG bills |
| POST | `/api/rent/bills/:id/collect` | Owner or assigned warden records payment |
| PATCH | `/api/rent/collections/:id` | Owner verifies or rejects collection |
| GET | `/api/rent/mine` | Resident views own bills |

Protected requests use `Authorization: Bearer <token>`.

## Deployment

Push the project to GitHub and configure a Render Node.js web service with build command `npm ci` and start command `npm start`. Set the environment variables in Render and use a reachable PostgreSQL database, such as Supabase, with its required TLS configuration. Keep `services/migrate.js` in the deployment.

## Verification Checklist

- Verify owner, warden and resident login and approval workflows.
- Check PG isolation, simultaneous room and warden approvals, and rent billing.
- Test public and private complaint creation, custom Other title, multiline description, photo attachment and viewing, shared support, both confirmation outcomes and escalation.
- Sign in as a second resident and as staff in a different PG to verify that private text and photo endpoints cannot be accessed.
- On a phone and desktop, verify top navigation versus left sidebar. Test live Cloudinary upload with your own credentials before deployment.
- Test signup for every role and food plan, including switching selections.
- Verify meal skipping, reminders and expected meal counts.
- Confirm past vacating dates cannot be selected or submitted.
- Verify notification retrieval, read status, optional browser alerts and logout cleanup.

Run `npm test` for checks that do not need a database. Run `TEST_DATABASE_URL=<disposable-postgresql-url> npm test` for the integration checks; use a dedicated disposable test database, never your production connection. Full browser and production-hosting verification still require your environment.

## Limitations and Future Enhancements

- Scheduled jobs require a running server; sleeping hosting services can miss reminder windows. Use an always-on process or external scheduler for reliable scheduled delivery.
- Browser push requires VAPID configuration, HTTPS or localhost, permission, a subscription and a browser with Push API support. It is not a native mobile app notification system.
- Food charges are configurable per PG (legacy default INR 2,000). Collection is recorded manually and verified by the owner; the application does not process payments or support partial payments or meal-skip discounts.
- Existing bills cannot be recalculated automatically after a food-plan change. Future improvements include configurable food pricing and historical occupancy records.



## December 17 correction notes

- Warden → Announcements → Publish Announcement and Notice Board; all notices are scoped to the assigned PG. Owners can also see notices in PG Monitoring.
- Food charge is editable in Manage PGs. Existing bills preserve their original pricing snapshots; approval of a vacating date can reduce charges without rewriting collection history. Preference and price changes affect bills not yet generated. Warden confirms optional food preference at room allocation.
- Checkout requires a final-month bill and all bills paid or verified. The approved departure date is stored in allocation history. Historical allocations cannot be reconstructed: existing active allocations without a known joining date are recorded starting from migration day only.
- The owner can close an awaiting-confirmation complaint from an inactive resident in PG Monitoring with a mandatory recorded reason.
- For reliable reminders while the web server sleeps, run `npm run jobs` every minute on an independent always-on scheduler with the same database and push settings. Set `DISABLE_INTERNAL_JOBS=true` on the web server only after that scheduler is working. Missed time windows are not retroactively delivered.
- Set `TRUST_PROXY_HOPS` to the exact number of trusted reverse proxies in your deployment (leave unset for a direct local server); never trust arbitrary proxy headers.
- Browser push uses an allowlist of common push provider hosts. Unsupported providers require a deliberate allowlist update.
- The browser now uses session storage rather than persistent local storage. This reduces persistence, not XSS exposure; a production cookie-based session design is still recommended.
- Tables paginate in the browser (25 per page); server-side pagination for large installations is not implemented.
- For forgotten passwords, a trusted operator with database access verifies identity and runs `npm run reset-password -- user@example.com`, securely communicates the generated replacement password, then asks the user to change it in the dashboard. Old sessions are invalidated. Automated email recovery is not configured. Avoid running the command in a public or logged terminal.
- Back up your database before starting the updated server. Startup adds new fields and allocation records without deleting existing data. If case-insensitive email duplicates already exist, resolve them before retrying migration.

## Reporting improvements

- **Rent Bills**: clean bill table with billed, settled and not-yet-settled totals across the displayed months. A separate Collection History table retains each successful, pending or rejected attempt, including resident, month, amount, payment method, reference, collector, reviewer, IST timestamps and rejection reason. Existing collect/verify/reject actions remain available to authorized users.
- **Room Availability**: dedicated owner and warden navigation tab. Owner sees each owned PG; warden sees only the assigned PG. Each room displays capacity, occupancy, vacancy, monthly base rent per resident (excluding food), and status. Counts are recalculated on open or Refresh Availability, using approved residents only.
- **Food Skipping Summary**: select Today or Tomorrow, view eligible/submitted/not submitted counts, meal-wise skipping and required quantities, and resident-wise preferences with room numbers. Residents who have not submitted are counted as eating; their details explicitly say Not submitted. This is a current-roster estimate, not a historical attendance log.
- **Resident Food Skipping**: clear Eating/Skipping selection table, read-only saved preferences after the 9 PM IST deadline.
- No new database columns or tables are needed for these reporting changes. Existing application schema migrations are unchanged.

New read-only endpoints:
- `GET /api/owner/availability` (owner's PGs)
- `GET /api/warden/availability` (assigned PG)
- `GET /api/food/summary` retains its existing aggregate fields and adds resident-wise details and a closed flag.

Run the isolated reporting tests with `node --test test/reports.test.js`. Run the full suite against a disposable database using the existing TEST_DATABASE_URL setup; do not point integration tests at production.

## Final rent and checkout correction

- Rent and food are charged by calendar days, inclusive of joining and approved vacating dates. Sam's December 18 same-day example (room 2500, food 2000) is now 80.65 + 64.52 = INR 145.17.
- Warden approval adjusts already-issued final-month bills. Startup also reconciles existing active approved vacating requests (including Sam). Owner can use Generate / Refresh Rent Bills to generate a missing final bill or refresh existing ones.
- New bills store monthly-rate snapshots; previously issued legacy bills are adjusted proportionally using their original rounded amount, which can differ from exact monthly-rate calculation by a paisa. The original bill charges remain visible, and collection records are never rewritten.
- If a previously collected payment exceeds the revised bill, the owner first reviews the actual collection, and a verified overpayment is displayed as refund due. After returning the money outside PGMS, the owner records the full refund with a receipt reference. This is a manual record, not a payment gateway. Refunds do not prevent administrative checkout.
- The approved vacating date is treated as the agreed last day of occupancy. Checkout is an administrative action on or after that date and checks for the final month's bill and all outstanding bills; the agreed departure date is stored in allocation history. If the resident stays longer, a separate date-extension workflow would be needed; do not use the original date for an extended stay.
- The owner can generate a missing final-month bill after the calendar changes, using the currently configured rates when no historical bill was issued. Earlier missing historical months are not automatically reconstructed.
- Checkout reminders notify the warden and resident the day before departure and daily on or after departure until checkout, using the existing scheduler and event-key deduplication. Browser push still depends on browser permission and configuration.
- Existing databases are upgraded additively on start. Back up the database before deployment. Run `node --test test/final-rent.test.js` for billing regression tests and the full disposable-database suite for integration verification.
