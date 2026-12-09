# Deployment Guide — Server / VPS + Domain + HTTPS

Target: Ubuntu 22.04 / 24.04 LTS (adjust for other distros).
Result: `https://certmon.example.gov.ph` served by nginx → Node app on `127.0.0.1:3000`.

Replace everywhere:
- `certmon.example.gov.ph` → your real domain/subdomain
- `certmon@tesda.gov.ph` → the official sender email

---

## 1. DNS

Create an **A record** (and `AAAA` if the VPS has IPv6):

| Type | Name | Value |
| --- | --- | --- |
| A | `certmon` | `<VPS public IP>` |

Wait until `ping certmon.example.gov.ph` resolves to the server IP.

---

## 2. Server prerequisites

SSH into the VPS as a sudo user, then:

```bash
# Timezone must be Asia/Manila so the 08:00 reminder runs at Philippine time
sudo timedatectl set-timezone Asia/Manila
timedatectl

# Base packages
sudo apt update
sudo apt install -y curl git nginx certbot python3-certbot-nginx ufw

# Node.js 22 LTS (NodeSource)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # must be >= 22.5
```

Create a dedicated service user:

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin tvet
```

---

## 3. Get the code onto the server

The repository is private (recommended). Choose one:

**A. Private repo with a deploy key / token**
```bash
sudo -u tvet git clone https://github.com/Jplantar/code.git /opt/tvet
```

**B. Upload an archive** (from your laptop):
```powershell
# On Windows, after `npm.cmd run backup`, zip the project WITHOUT .env, node_modules, data, backups
Compress-Archive -Path C:\Users\Acer\OneDrive\Desktop\code\* -DestinationPath tvet-src.zip
```
```bash
sudo mkdir -p /opt/tvet && cd /opt/tvet
sudo unzip /tmp/tvet-src.zip
sudo chown -R tvet:tvet /opt/tvet
```

Install production dependencies:
```bash
cd /opt/tvet
sudo -u tvet npm ci --omit=dev
```

---

## 4. Configure environment

```bash
cd /opt/tvet
sudo -u tvet cp .env.production.example .env
sudo -u tvet nano .env
```

Fill in:
- `SESSION_SECRET` — generate:
  ```bash
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```
- `SMTP_USER`, `SMTP_PASS` — official TESDA account + App Password (section 7)
- `ADMIN_NOTIFICATION_EMAIL`
- `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` (only used on first init)

Lock permissions so only the service user can read secrets:
```bash
sudo chmod 600 /opt/tvet/.env
sudo chown tvet:tvet /opt/tvet/.env
```

---

## 5. Migrate your existing data (from this laptop)

On the Windows laptop:
```powershell
cd C:\Users\Acer\OneDrive\Desktop\code
npm.cmd run backup
```
This creates `backups\<timestamp>\tvet.sqlite` and `backups\<timestamp>\uploads\`.

Copy them to the server (use scp from the laptop):
```powershell
scp "C:\Users\Acer\OneDrive\Desktop\code\backups\<timestamp>\tvet.sqlite" tvet@<server-ip>:/tmp/tvet.sqlite
scp -r "C:\Users\Acer\OneDrive\Desktop\code\backups\<timestamp>\uploads" tvet@<server-ip>:/tmp/uploads
```

On the server:
```bash
sudo -u tvet mkdir -p /opt/tvet/data /opt/tvet/uploads/certificates /opt/tvet/backups
sudo -u tvet cp /tmp/tvet.sqlite /opt/tvet/data/tvet.sqlite
sudo -u tvet cp -r /tmp/uploads/. /opt/tvet/uploads/certificates/
sudo -u tvet chown -R tvet:tvet /opt/tvet/data /opt/tvet/uploads
```

If starting with an **empty** database instead:
```bash
cd /opt/tvet
sudo -u tvet npm run db:init
```

---

## 6. Run as a system service

```bash
sudo cp /opt/tvet/deploy/tvet.service /etc/systemd/system/tvet.service
sudo systemctl daemon-reload
sudo systemctl enable --now tvet
sudo systemctl status tvet --no-pager
```

Check it locally:
```bash
curl -s http://127.0.0.1:3000/health
```

Logs:
```bash
sudo journalctl -u tvet -f
```

---

## 7. Official TESDA / Google Workspace email

1. Sign in to the official sender account (e.g. `certmon@tesda.gov.ph`).
2. Turn **ON 2-Step Verification**.
3. Open <https://myaccount.google.com/apppasswords> → create **App Password** named `TVET Monitoring`.
4. Copy the 16 characters (remove spaces) into `.env` → `SMTP_PASS=`, or enter it later in
   **Admin Settings → Email sender (SMTP)** (stored encrypted in the database).
5. If your Workspace admin has disabled App Passwords, ask the admin to allow them
   (Admin console → Security → Authentication).
6. Restart: `sudo systemctl restart tvet`.
7. In the app: **Notifications → Send a test email**, then **Run reminder check**.
8. For better deliverability, ask the domain admin to publish **SPF, DKIM and DMARC**
   for the sending domain (`smtp.gmail.com` is handled by Google, but the domain's DNS
   must authorise Google Workspace).

Workspace sending limit is about **2,000 recipients/day** (free Gmail ~500).

---

## 8. nginx + HTTPS

```bash
sudo cp /opt/tvet/deploy/nginx.conf /etc/nginx/sites-available/tvet
sudo nano /etc/nginx/sites-available/tvet      # replace the domain
sudo ln -sf /etc/nginx/sites-available/tvet /etc/nginx/sites-enabled/tvet
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
```

Get a free certificate:
```bash
sudo certbot --nginx -d certmon.example.gov.ph --redirect -m admin@tesda.gov.ph --agree-tos
```

Reload and test:
```bash
sudo systemctl reload nginx
curl -I https://certmon.example.gov.ph/health
```

Firewall:
```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

> The app sets `trust proxy` in production, so it correctly detects HTTPS behind nginx
> (needed for `Secure` session cookies and correct client IPs).

---

## 9. Backups

Create a nightly backup (the script snapshots SQLite safely while the app runs):

```bash
sudo crontab -e -u tvet
```
Add:
```cron
30 1 * * * cd /opt/tvet && /usr/bin/node scripts/backup.js >> /opt/tvet/backups/backup.log 2>&1
```

Keep copies off the server (encrypted) and **test a restore** at least once:
1. `sudo systemctl stop tvet`
2. replace `data/tvet.sqlite`, restore `uploads/certificates/`
3. `sudo systemctl start tvet`

---

## 10. Updating the app

```bash
cd /opt/tvet
sudo -u tvet git pull
sudo -u tvet npm ci --omit=dev
sudo systemctl restart tvet
sudo journalctl -u tvet -n 50 --no-pager
```

Always run `npm.cmd run test:smoke` on a staging copy before updating production.

---

## 11. Go-live checklist

- [ ] Domain resolves; `https://` works with a valid certificate
- [ ] `curl https://.../health` returns `{"status":"ok", ...}`
- [ ] Login works; `admin/admin` has already been changed
- [ ] Each staff member has their own admin account
- [ ] Test email arrives; reminder check records `sent`
- [ ] Existing trainers/certificates appear after data migration
- [ ] Nightly backup runs and a restore was tested
- [ ] `sudo systemctl enable tvet` (auto-start on reboot)
- [ ] Repo is private; `.env` is `chmod 600`
