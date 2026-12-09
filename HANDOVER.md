# Turnover Guide — TVET Trainer Certification Monitoring System

This document is for handing the system over to TESDA (or the receiving office).
Follow it top to bottom. Items marked **[REQUIRED]** must be done before the system
is used with real data by the receiving office.

---

## 1. What the system is

- Admin-only web system that tracks TVET trainers, their certificates, expiration
  dates, email reminders and reports.
- Technology: Node.js (Express) + SQLite + EJS. No separate database server needed.
- Entry point: `server.js`. Start with `npm.cmd start` (Windows) or `npm start`.
- Default address: `http://localhost:3000`
- Data lives in `data/tvet.sqlite`; uploaded certificate files in `uploads/certificates/`.

---

## 2. What to give the receiving office (handover package)

| Item | Where / how |
| --- | --- |
| Source code | This folder, or a GitHub repository (transfer ownership or add them as collaborator) |
| Database snapshot | Created by `npm.cmd run backup` → `backups/<timestamp>/tvet.sqlite` |
| Uploaded certificate files | Same backup folder → `backups/<timestamp>/uploads/` |
| Config template | `.env.example` (never hand over the real `.env` by email) |
| Secrets | Hand over in person or via sealed envelope / password manager, never chat or email |
| Documentation | `README.md` (setup + usage) and this `HANDOVER.md` |
| User manual | Short 1–2 page guide for daily use (see section 9) |
| Acceptance record | Signed checklist (see section 10) |

**Never hand over:** your personal Google/Gmail password, your Windows password,
or the `.env` file over chat/email.

---

## 3. Choose where it will run **[REQUIRED]**

Pick one before turnover:

### Option A — One dedicated office PC (simplest, LAN only)
- The app runs on a single always-on PC in the TESDA office.
- Staff open `http://<office-pc-ip>:3000` from office computers.
- Cheapest, but no access outside the office network and no automatic HTTPS.

### Option B — Server / VPS with a domain (recommended for real use)
- Runs on a TESDA server, a government-hosted VM, or a VPS.
- Access through `https://certmon.<tesda-domain>`.
- Requires: a domain/subdomain, HTTPS certificate, and a reverse proxy (nginx/Caddy).

Ready-to-use deployment files are in `deploy/`:
- `deploy/README.md` — full step-by-step (DNS, Node, nginx, HTTPS, backups)
- `deploy/tvet.service` — systemd service (auto-start, `Asia/Manila` timezone)
- `deploy/nginx.conf` — reverse proxy with HTTP→HTTPS redirect
- `.env.production.example` — production environment template

Whichever you choose, the machine must stay **on** for the daily 8:00 AM reminder job,
or you switch reminders to a scheduled task/cron (section 6).

---

## 4. Production configuration **[REQUIRED]**

Create a production `.env` on the target machine from `.env.production.example`, then:

1. `NODE_ENV=production`
2. Generate a strong session secret:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
   Paste the result into `SESSION_SECRET=`.
3. Set `PORT` (default 3000) and `DATABASE_PATH=data/tvet.sqlite`.
4. Set SMTP values (see section 5).
5. If using a reverse proxy/HTTPS, terminate TLS there and forward to the app port.

Start:
```powershell
npm.cmd install --omit=dev
npm.cmd start
```

### Run it automatically on boot
- **Windows (office PC):** use NSSM or Task Scheduler ("At startup", run `node server.js`,
  working directory = project folder). Do not rely on someone opening a terminal.
- **Linux (VPS):** use `pm2` or a `systemd` service.

---

## 5. Email notifications **[REQUIRED — decide the sender account]**

### Do NOT use a personal Gmail account for official TESDA notifications.
Use one of these instead:

- **Preferred:** an official Google Workspace account (e.g. `certmon@tesda.gov.ph`)
  with 2-Step Verification + App Password.
- **Fallback:** a transactional email service (Brevo, SendGrid, Mailgun) — better
  deliverability and audit trail, works with the same SMTP settings.

Then:
1. Turn on 2-Step Verification for the sender account.
2. Create a dedicated App Password (name it `TVET Monitoring`).
3. Enter the sender email and App Password in **Admin Settings → Email sender (SMTP)**
   (encrypted in the database), or set `SMTP_PASS=` in `.env`. Never chat/email it.
4. Set `ADMIN_NOTIFICATION_EMAIL` to the office inbox that should receive reminders.
5. Restart the server.
6. **Test:** Notifications → "Send a test email", then "Run reminder check".
7. Confirm the inbox received both emails, and the history row shows `sent`.

Notes:
- Gmail free accounts are limited to ~500 recipients/day and are flagged as personal.
- If the App Passwords page is unavailable, that account cannot send via Gmail SMTP.

---

## 6. Reminder reliability **[REQUIRED]**

- Built-in scheduler runs daily at 08:00 server local time (`REMINDER_CRON`).
- It only runs while the server process is running.
- If the machine may be off, add a system-level schedule:
  - Windows Task Scheduler → daily → `node scripts/send-reminders.js`
  - Linux cron → `0 8 * * * cd /path && node scripts/send-reminders.js`
- Duplicate reminders are suppressed per certificate + expiry date, so extra runs are safe.

---

## 7. Accounts and security **[REQUIRED]**

- [ ] Change the default admin password (`admin` / `admin`) before turnover.
- [ ] Create one named admin per staff member (`npm.cmd run create-admin -- --name "..." --email ... --username ...`). Avoid sharing one account.
- [ ] Set `NODE_ENV=production` (enables `Secure` cookies + stricter login limits).
- [ ] Set a fresh `SESSION_SECRET` (never reuse the development one).
- [ ] Serve over HTTPS (Option B) or restrict to the office LAN (Option A).
- [ ] Make the GitHub repository **private** (it is public today) and grant access only to maintainers.
- [ ] Run `npm.cmd audit` and update dependencies as maintenance.
- [ ] Keep OS, Node.js and antivirus updated on the host machine.

---

## 8. Data privacy (RA 10173 — Data Privacy Act) **[REQUIRED]**

The system stores personal data (names, contact numbers, emails, certificate scans).

- [ ] Confirm the office has a lawful basis / consent to process trainer data.
- [ ] Limit admin accounts to authorised personnel only.
- [ ] Store the database and uploads on an access-controlled device.
- [ ] Define a retention period and a deletion procedure for trainers who leave.
- [ ] Encrypt backups and keep them in a secure location.
- [ ] Do not send reminder emails to personal addresses unless consented.

---

## 9. Documentation and training

Minimum handover documents:
1. **Quick start** — how to start the app and log in.
2. **Daily user guide** — add trainer, add certificate, upload file, read dashboard, run reminders.
3. **Admin guide** — settings, categories, backup, restore, add admin.
4. **Credentials sheet** — URLs, admin usernames, where secrets are stored (sealed).

Run a short training session and have the receiving staff do a live demo of:
add trainer → add certificate → upload file → run reminder → export report.

---

## 10. Acceptance checklist (sign-off)

- [ ] App starts on the target machine without errors.
- [ ] Login works with the new admin account; default password no longer valid.
- [ ] Dashboard, Trainers, Certificates, Categories, Expirations, Reports load.
- [ ] A certificate can be added and its file uploaded/downloaded.
- [ ] Test email arrives in the configured inbox.
- [ ] Reminder check records a `sent` row in notification history.
- [ ] PDF and Excel reports export correctly.
- [ ] Backup command produces a valid database + uploads snapshot.
- [ ] Restore from backup tested once on a spare machine.
- [ ] HTTPS (if Option B) or LAN access (if Option A) verified.
- [ ] Receiving office signs the acceptance record.

---

## 11. Backup and restore

Create a consistent backup (safe while the server is running):
```powershell
npm.cmd run backup
```
Output: `backups/<timestamp>/tvet.sqlite` and `backups/<timestamp>/uploads/`

**Restore:**
1. Stop the server.
2. Copy the backed-up `tvet.sqlite` into `data/` (remove old `tvet.sqlite-wal` / `-shm`).
3. Copy the backed-up `uploads/` contents into `uploads/certificates/`.
4. Start the server.

Schedule a backup daily and keep copies off the host machine (encrypted).

---

## 12. Known limitations (tell the receiving office)

- One reminder recipient email per configuration (set in Admin Settings or `.env`).
  Per-trainer/per-client sending is **not** implemented yet.
- Certificate numbers are entered manually; the system does not auto-generate them.
- SQLite is single-machine; it is not designed for many simultaneous users across
  multiple servers. For heavier use, migrate to PostgreSQL/MySQL.
- Reports are generated on demand (PDF/Excel); there is no scheduled report email yet.

---

## 13. Repository

- GitHub: `https://github.com/Jplantar/code`
- Recommended: transfer the repository to the office's GitHub organisation, or make it
  private and add maintainers.
- `.env`, `data/tvet.sqlite`, `uploads/certificates/*` and `backups/` are intentionally
  excluded from version control.

---

*Prepared for turnover — update the contact/ownership details before signing.*
