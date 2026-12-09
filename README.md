# TVET Trainer Certification Monitoring System

An admin-only web application for TVET institutions to register trainers, track their
certifications, monitor expiration dates, send Gmail renewal reminders, and generate
printable/exportable reports.

The system has **no trainer or staff accounts**. A single administrator role manages all
records through a protected dashboard.

---

## Features

- **Secure admin authentication** — bcrypt password hashing (12 rounds), SQLite-backed
  sessions, CSRF protection on every state-changing request, rate-limited login, protected
  routes and a full logout flow.
- **Dashboard** — live counts for trainers, categories, active / expiring / expired
  certificates, recent trainers, upcoming expirations, recent reminder history, and
  Chart.js visualisations.
- **Trainer registration** — create, view, edit, search, sort and delete trainers with
  automatic trainer IDs and duplicate-email prevention.
- **Certificate management** — create, view, edit, search, filter and delete certificates.
  Optional certificate file upload (PDF/JPG/PNG/WEBP, max 5 MB), stored outside the public
  web root and streamed through an authenticated download route.
- **Certificate categories** — full CRUD with configurable validity periods. Categories in
  use cannot be deleted.
- **Automatic status** — every certificate is computed as **Active**, **Expiring Soon**
  (within 3 months) or **Expired**, with filtering and sorting on all list screens.
- **Expiration monitoring** — dedicated screen for expiring and expired certifications.
- **Gmail reminders** — daily scheduler and a manual "Run check now" action. One reminder
  per certificate per expiration date is enforced by a database constraint, so re-running
  the job never sends duplicates. Every attempt (sent or failed) is recorded in history.
  Includes a test-email action.
- **Reports** — trainer and certificate reports with category/date/search filters, plus
  PDF export, Excel export and print-friendly styling.
- **Admin settings** — update the admin profile, organisation name, reminder recipient,
  notification toggle, password and the **email sender (SMTP)**. The sender and App
  Password can be changed in the UI; the password is encrypted before it is stored.
  Environment variables remain supported and act as a fallback.
- **Responsive UI** — blue/white/teal sidebar layout built with Bootstrap 5, Bootstrap
  Icons and Chart.js, vendored locally so the app works offline.

---

## Technology

| Layer | Choice |
| --- | --- |
| Runtime | Node.js 26 (recommended); requires built-in `node:sqlite` |
| Web | Express 5 + EJS 7 server-side rendering |
| Database | SQLite via `node:sqlite` (`DatabaseSync`), WAL mode |
| Sessions | `express-session` with a custom SQLite session store |
| Validation | Zod 4 |
| Uploads | Multer 2 |
| Email | Nodemailer (Gmail SMTP) |
| Scheduling | node-cron |
| Reports | PDFKit (PDF) + ExcelJS (XLSX) |
| Security | Helmet, CSRF tokens, express-rate-limit, bcryptjs |
| Front end | Bootstrap 5, Bootstrap Icons, Chart.js (all local) |

> Node.js 26 is used in development. Node.js 24+ is recommended because it ships
> `node:sqlite` without an experimental flag. On early Node 22.x releases you may need
> `--experimental-sqlite`.

---

## Quick start

### 1. Install dependencies

```powershell
npm.cmd install
```

> In Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm.ps1`.

### 2. Create your environment file

Copy the example file and edit it:

```powershell
Copy-Item .env.example .env
```

At minimum set a strong `SESSION_SECRET` and your first admin account details:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

```dotenv
NODE_ENV=development
PORT=3000
SESSION_SECRET=<paste-the-generated-value>
DATABASE_PATH=data/tvet.sqlite

ADMIN_NAME=System Administrator
ADMIN_EMAIL=admin@your-institution.edu.ph
ADMIN_USERNAME=admin
ADMIN_PASSWORD=choose-a-strong-password

SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=
SMTP_PASS=
MAIL_FROM_NAME=TVET Certification Monitoring
ADMIN_NOTIFICATION_EMAIL=admin@your-institution.edu.ph

REMINDER_SCHEDULER_ENABLED=true
REMINDER_CRON=08:00
```

### 3. Initialise the database

```powershell
npm.cmd run db:init
```

This creates the SQLite schema and bootstraps the **first admin**:

- If `ADMIN_PASSWORD` is set, that password is used.
- If `ADMIN_PASSWORD` is blank, a random password is generated and printed **once** to the
  console. Save it immediately.

No admin credentials are hardcoded in the source code.

To create an additional administrator later:

```powershell
npm.cmd run create-admin -- --name "Jane Doe" --email jane@example.com --username jane
```

Omit `--password` to be prompted.

### 4. Start the app

```powershell
npm.cmd start
```

Open <http://localhost:3000/login> and sign in with the admin email/username and password
you configured.

For development with automatic restarts:

```powershell
npm.cmd run dev
```

### 5. Run the smoke test (optional but recommended)

```powershell
npm.cmd run test:smoke
```

The test boots an isolated server instance on a free port with a temporary SQLite
database, then exercises the real HTTP endpoints end to end:

- login, CSRF rejection, route protection and logout
- category, trainer and certificate creation / editing / deletion
- multipart certificate upload and authenticated download
- status filters, search and expiration monitoring
- PDF and Excel exports (validates file signatures)
- notification check without SMTP, settings update and password change

It cleans up its temporary database and uploaded files afterwards and never touches your
development data.

---

## Gmail SMTP setup

Reminders and test emails require a Google **App Password** — never your normal Google
password.

1. Enable **2-Step Verification** on the Google account.
2. Open **Google Account → Security → App passwords**.
3. Create an app password (e.g. "TVET monitoring") and copy the 16-character value.
4. Open **Admin Settings → Email sender (SMTP)**, enter:
   - **Sender email** — e.g. `certmon@tesda.gov.ph`
   - **App password** — the 16-character value
   - **Sender display name**, host `smtp.gmail.com`, port `465`, SSL/TLS

   Then click **Save sender settings**.

   Alternatively (advanced), set the same values in `.env`:

   ```dotenv
   SMTP_USER=your-address@gmail.com
   SMTP_PASS=the-16-character-app-password
   ADMIN_NOTIFICATION_EMAIL=your-address@gmail.com
   ```

   Values saved in Admin Settings take precedence over `.env`.
5. Open **Gmail Notifications** and use **Send test email**.

Until the sender email and app password are valid:

- the notification page shows a configuration warning,
- the test-email button is disabled,
- the manual reminder check reports that SMTP is not configured,
- the scheduler runs but does not send anything.

The reminder recipient can be changed in **Admin Settings → Reminder recipient email**.
If left blank, the `ADMIN_NOTIFICATION_EMAIL` value is used, then the first admin's email.

---

## How the reminder logic works

- A certificate becomes eligible when its expiration date is **today through three months
  from today**.
- The daily scheduler runs at `REMINDER_CRON` (default `08:00`, server local timezone) when
  `REMINDER_SCHEDULER_ENABLED=true`.
- The manual **Run check now** action uses the same logic.
- Each certificate is notified **once per expiration date**. The unique key
  `(certificate_id, notification_type, period_key)` prevents duplicates. If the expiration
  date is edited, the new date becomes a new period and can be notified again.
- Every attempt is stored in `email_notifications` with status `sent` or `failed`, the
  recipient, subject, timestamp and error details. Failed reminders can be retried by
  running the check again.
- Notifications can be paused in **Admin Settings**. Pausing stops both scheduled and
  manual sends.

Run the job from the command line (for an external cron/scheduler):

```powershell
npm.cmd run send-reminders
```

Exit code is `1` when SMTP is not configured or a send fails, otherwise `0`.

---

## Certificate status rules

Status is computed from the expiration date on every query, so it never goes stale:

| Status | Condition |
| --- | --- |
| **Active** | Expiration date is more than 3 months away |
| **Expiring Soon** | Expiration date is between today and 3 months from today |
| **Expired** | Expiration date is before today |

The 3-month window is defined by `statusWindowMonths` in `src/config.js`.

---

## Project structure

```text
.
├── server.js                  # Entry point: migrate DB, bootstrap admin, start server
├── scripts/
│   ├── smoke-test.js          # End-to-end HTTP smoke test
│   └── send-reminders.js      # CLI reminder job
├── src/
│   ├── app.js                 # Express app, Helmet CSP, sessions, CSRF, routes
│   ├── config.js              # Environment configuration
│   ├── db/
│   │   ├── schema.sql         # Tables, constraints and indexes
│   │   ├── index.js           # DatabaseSync helpers
│   │   ├── helpers.js         # Migrations, admin bootstrap, settings
│   │   ├── init.js            # `npm run db:init`
│   │   └── create-admin.js    # `npm run create-admin`
│   ├── lib/                   # Queries, status, validation, CSRF, mailer,
│   │                          # notifications, reports, scheduler, uploads, sessions
│   ├── middleware/errors.js   # 404 and error handling
│   └── routes/                # auth, dashboard, trainers, certificates, categories,
│                              # expirations, notifications, reports, settings
├── views/                     # EJS templates (partials, auth, modules, errors)
├── public/                    # CSS, JS, logo and vendored Bootstrap/Chart.js
├── uploads/certificates/      # Uploaded files (outside the public web root)
├── data/                      # SQLite database (created at runtime)
├── .env.example               # Environment template
└── package.json
```

---

## Database

The database is a single SQLite file (`DATABASE_PATH`, default `data/tvet.sqlite`). It is
created automatically on first start or by `npm run db:init`.

Tables:

- `admins` — hashed passwords, profile, last login
- `trainers` — trainer directory and generated trainer codes
- `certificate_categories` — category name, code, validity months
- `certificates` — trainer/category links, dates, optional file metadata
- `email_notifications` — reminder history and duplicate-prevention key
- `settings` — organisation name, notification recipient, toggle and SMTP sender (password encrypted)
- `sessions` — server-side session storage

Foreign keys are enabled. Deleting a trainer cascades to their certificates. Categories
with certificates cannot be deleted.

### Reset the database (development only)

Stop the server, then delete the database and WAL files and re-initialise:

```powershell
Remove-Item data\tvet.sqlite* -Force
npm.cmd run db:init
```

---

## Security notes

- Passwords are hashed with bcrypt (12 rounds) and never stored or logged in plain text.
- Only hashed, server-side sessions are stored; the browser holds an HttpOnly, SameSite=Lax
  session cookie. Cookies are marked `Secure` when `NODE_ENV=production`.
- CSRF tokens are generated per session and validated on every POST/PUT/DELETE request.
  Multipart forms are verified immediately after Multer parses them.
- Login is rate-limited (8 attempts / 15 minutes in production, 25 in development).
- Helmet sets a Content Security Policy. Scripts are restricted to same-origin files;
  chart data is passed through `<script type="application/json">` rather than inline JS.
- Uploads are validated by extension and MIME type, size-limited to 5 MB, renamed with
  random UUIDs, and stored in `uploads/` **outside** `public/`. They are only served through
  the authenticated `/certificates/:id/file` route.
- All SQL uses prepared statements with named parameters.
- `SESSION_SECRET` and the admin bootstrap password live in `.env`, which is git-ignored.
- The SMTP app password can be set in Admin Settings. It is encrypted with AES-256-GCM
  before being stored (key from `MAIL_ENCRYPTION_KEY`, otherwise `data/.mail-key`) and is
  never rendered back to the browser. Values from Admin Settings override `.env`.

### Before deploying to production

1. Set `NODE_ENV=production`.
2. Generate a fresh, long `SESSION_SECRET`.
3. Set `ADMIN_PASSWORD` (or create the admin interactively) and change it after first login.
4. Serve behind HTTPS so the `Secure` session cookie is sent. `trust proxy` is enabled in
   production; configure your reverse proxy accordingly.
5. Set valid Gmail SMTP credentials and confirm with a test email.
6. Back up the SQLite database and the `uploads/` directory regularly.
7. Keep `node_modules` out of version control and run `npm audit` as part of maintenance.

For a complete server/VPS deployment walkthrough (DNS, Node.js, systemd, nginx, HTTPS,
data migration and backups), see **`deploy/README.md`**. The turnover checklist is in
**`HANDOVER.md`**, and the production env template is **`.env.production.example`**.

---

## Common tasks

| Task | Command / location |
| --- | --- |
| Start production server | `npm.cmd start` |
| Development with auto-restart | `npm.cmd run dev` |
| Create/reset schema and first admin | `npm.cmd run db:init` |
| Add another admin | `npm.cmd run create-admin -- --name "..." --email ... --username ...` |
| Run reminders from CLI | `npm.cmd run send-reminders` |
| Create a backup (DB + uploads) | `npm.cmd run backup` (output in `backups/`) |
| Run end-to-end tests | `npm.cmd run test:smoke` |
| Handover / deployment checklist | `HANDOVER.md` |
| Change organisation name / recipient | Admin Settings in the UI |
| Change admin password | Admin Settings → Change password |

---

## Troubleshooting

- **`npm` is blocked in PowerShell** — use `npm.cmd` (for example `npm.cmd start`).
- **Server does not start / port in use** — change `PORT` in `.env`, or stop the process
  using the port.
- **`node:sqlite` not found** — upgrade to Node.js 24+ (26 recommended).
- **Reminders do not send** — confirm the sender email and app password in
  **Admin Settings → Email sender (SMTP)** (or `SMTP_USER`/`SMTP_PASS` in `.env`), then use
  the test email. Check that notifications are enabled in Admin Settings. If using Gmail,
  make sure you created an App Password and not a regular password.
- **Login says rate limited** — wait 15 minutes, or restart the development server to clear
  the in-memory limiter.
- **Upload rejected** — only PDF, JPG, PNG and WEBP up to 5 MB are accepted.
- **Different status than expected** — status is based on the server's local date; check the
  server timezone and the expiration date.

---

## License

This project was built for internal institutional use. Add a license appropriate for your
organisation before distributing it publicly.
