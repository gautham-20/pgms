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
- Common complaint dashboard with thumbs-up support for shared issues.
- Dual-confirmation complaint resolution and automatic escalation to the owner.
- Daily food menus, weekly food feedback and meal skipping.
- Dynamic rent calculation based on food eligibility.
- Notice board and individual in-app notifications.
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
| Monitor PG operations | Process vacating requests and checkout | View rent, notices and notifications |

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

The warden marks the repair as complete, but only the original reporter can confirm final resolution. If the resident selects Not Fixed, the complaint returns to In Progress. Other residents in the same PG can support an open complaint without creating duplicate reports.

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

Monthly rent = base room rent + INR 2,000 if food is included.

Residents can submit or update tomorrow's meal-skipping preferences before 9 PM IST. Reminders are generated from 6 PM until 9 PM, and wardens receive a summary from 9 PM. Expected meal counts exclude residents who are not eligible for food and those skipping the relevant meal. No submission means expected attendance. Skipping meals does not reduce rent.

### Notifications and Vacating

Notifications are stored in the database and retrieved by the frontend through polling approximately every five seconds. Users can mark their own notifications as read. Vacating requests accept today or future dates only, with independent backend validation.

## Database Design

The Sequelize models represent ten main entities:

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
```

Never commit `.env` or actual credentials. For Supabase, use your working PostgreSQL connection URL and configure TLS as required by the provider; the bundled `config/db.js` is configured for local PostgreSQL.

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
| PATCH | `/api/owner/wardens/:id` | Manage warden approval |
| PATCH | `/api/warden/residents/:id` | Manage resident approval/allocation |
| POST | `/api/resident/complaints` | Raise complaint |
| GET | `/api/common/complaints` | View shared complaints |
| POST | `/api/common/complaints/:id/like` | Support complaint |
| PATCH | `/api/warden/complaints/:id` | Update complaint status |
| PATCH | `/api/resident/complaints/:id/confirm` | Confirm repair |
| POST | `/api/food/mine` | Save meal-skipping preferences |
| GET | `/api/food/summary` | View expected meal counts |
| POST | `/api/resident/vacating` | Submit vacating request |
| GET | `/api/notifications` | Retrieve notifications |
| PATCH | `/api/notifications/:id` | Mark notification as read |

Protected requests use `Authorization: Bearer <token>`.

## Deployment

Push the project to GitHub and configure a Render Node.js web service with build command `npm ci` and start command `npm start`. Set the environment variables in Render and use a reachable PostgreSQL database, such as Supabase, with its required TLS configuration. Keep `services/migrate.js` in the deployment.

## Verification Checklist

- Verify owner, warden and resident login and approval workflows.
- Check PG isolation, room allocation and rent calculation.
- Test complaint creation, shared support, both confirmation outcomes and escalation.
- Test signup for every role and food plan, including switching selections.
- Verify meal skipping, reminders and expected meal counts.
- Confirm past vacating dates cannot be selected or submitted.
- Verify notification retrieval and read status.

The corrected signup and vacating logic has been syntax-checked and tested with mocked models in the preceding correction. Full browser integration and live database verification remain necessary. No automated test suite is configured in package.json.

## Limitations and Future Enhancements

- Notifications currently use in-app polling; complete background browser/mobile push delivery is not implemented.
- Scheduled jobs require a running server; sleeping hosting services can miss reminder windows.
- Food charges are fixed in the application; payment processing and meal-skip discounts are not implemented.
- Future improvements include configurable food pricing, complete Web Push, rent payment tracking and automated integration tests.

