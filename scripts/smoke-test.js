'use strict';

/**
 * End-to-end smoke test.
 *
 * Boots a throwaway server instance on a free port with its own SQLite
 * database, then exercises the real HTTP endpoints: login, CSRF, categories,
 * trainers, certificate uploads, status filters, reports (PDF/Excel),
 * notification check, settings, password change and deletion.
 *
 * Usage: npm run test:smoke
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ADMIN_EMAIL = 'smoke-admin@tvet.local';
const ADMIN_USERNAME = 'smokeadmin';
const ADMIN_PASSWORD = 'SmokeTestAdmin!2026';
const NEW_PASSWORD = 'SmokeTestAdmin!2027';
const ORG_NAME = 'Smoke Test TVET Institute';
const CATEGORY_NAME = 'Smoke Test Category';
const CATEGORY_NAME_EDITED = 'Smoke Test Category (Edited)';
const CATEGORY_CODE = 'SMK';

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');

let checks = 0;

function ok(condition, message) {
  checks += 1;
  if (!condition) throw new Error(message);
  console.log(`  \u2713 ${message}`);
}

function iso(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysFromToday(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return iso(date);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function createCookieJar() {
  const cookies = new Map();

  function store(response) {
    const list = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [];
    for (const line of list) {
      const pair = line.split(';')[0];
      const index = pair.indexOf('=');
      if (index === -1) continue;
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      if (!value) cookies.delete(name);
      else cookies.set(name, value);
    }
  }

  function header() {
    return Array.from(cookies.entries()).map(([name, value]) => `${name}=${value}`).join('; ');
  }

  return { store, header, cookies };
}

function extractCsrf(html) {
  const match = html.match(/name="_csrf"\s+value="([^"]+)"/);
  return match ? match[1] : null;
}

function formBody(fields) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) params.append(key, String(value));
  return params;
}

async function main() {
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dbRel = `data/smoke-test-${process.pid}.sqlite`;
  const dbPath = path.join(ROOT, dbRel);
  const uploadDir = path.join(ROOT, 'uploads', 'certificates');
  const uploadsBefore = new Set(fs.existsSync(uploadDir) ? fs.readdirSync(uploadDir) : []);

  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${dbPath}${suffix}`, { force: true });
  }

  const env = {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(port),
    DATABASE_PATH: dbRel,
    SESSION_SECRET: 'smoke-test-session-secret-not-for-production',
    ADMIN_NAME: 'Smoke Test Administrator',
    ADMIN_EMAIL,
    ADMIN_USERNAME,
    ADMIN_PASSWORD,
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: '',
    SMTP_PASS: '',
    ADMIN_NOTIFICATION_EMAIL: '',
    REMINDER_SCHEDULER_ENABLED: 'false'
  };

  let serverOutput = '';
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
  child.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });

  const exited = new Promise((resolve) => child.once('exit', resolve));

  try {
    // Wait for the app to boot.
    let healthy = false;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      try {
        const response = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(1500) });
        if (response.ok) { healthy = true; break; }
      } catch {
        /* not up yet */
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (!healthy) throw new Error(`Server did not start.\n${serverOutput}`);

    const jar = createCookieJar();

    async function request(urlPath, { method = 'GET', fields, multipart, token, headers = {} } = {}) {
      const requestHeaders = { ...headers };
      if (jar.header()) requestHeaders.cookie = jar.header();

      let body;
      if (multipart) {
        body = multipart;
      } else if (fields) {
        body = formBody(fields);
        requestHeaders['content-type'] = 'application/x-www-form-urlencoded';
      }

      const response = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: requestHeaders,
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(20000)
      });
      jar.store(response);
      return response;
    }

    async function getHtml(urlPath) {
      const response = await request(urlPath);
      const html = await response.text();
      return { response, html };
    }

    // ---------------------------------------------------------------------
    console.log('\nAuthentication');
    // ---------------------------------------------------------------------
    let page = await getHtml('/login');
    ok(page.response.status === 200, 'GET /login renders (200)');
    ok(page.html.includes('Admin sign in'), 'login page shows the sign-in form');
    let csrf = extractCsrf(page.html);
    ok(Boolean(csrf), 'login form includes a CSRF token');

    let response;
    response = await request('/login', {
      method: 'POST',
      fields: { identifier: ADMIN_EMAIL, password: 'definitely-wrong-password', _csrf: csrf }
    });
    let invalidHtml = await response.text();
    ok(response.status === 401, 'invalid credentials are rejected (401)');
    ok(invalidHtml.includes('Invalid email/username or password'), 'invalid login shows a generic error message');

    response = await request('/login', {
      method: 'POST',
      fields: { identifier: ADMIN_EMAIL, password: ADMIN_PASSWORD, _csrf: csrf }
    });
    ok(response.status === 302 && response.headers.get('location') === '/dashboard', 'valid credentials redirect to dashboard');

    page = await getHtml('/dashboard');
    ok(page.response.status === 200, 'GET /dashboard renders (200)');
    ok(page.html.includes('Dashboard'), 'dashboard content is present');
    csrf = extractCsrf(page.html);
    ok(Boolean(csrf), 'authenticated session exposes a CSRF token');

    response = await request('/dashboard');
    ok(response.status === 200, 'session cookie keeps the admin signed in');

    // Unauthorized access check in a clean cookie jar.
    const anon = createCookieJar();
    const anonResponse = await fetch(`${baseUrl}/certificates`, { redirect: 'manual' });
    ok(anonResponse.status === 302 && String(anonResponse.headers.get('location')).startsWith('/login'),
      'protected routes redirect anonymous visitors to login');
    void anon;

    // CSRF rejection check (must not create data).
    response = await request('/categories', {
      method: 'POST',
      fields: { name: 'Should Not Exist', code: 'NOPE', validity_months: '12', _csrf: 'wrong-token' }
    });
    ok(response.status === 403, 'invalid CSRF token is rejected with 403');

    // ---------------------------------------------------------------------
    console.log('\nCategories');
    // ---------------------------------------------------------------------
    page = await getHtml('/categories/new');
    ok(page.response.status === 200, 'GET /categories/new renders the form');

    response = await request('/categories', {
      method: 'POST',
      fields: { name: CATEGORY_NAME, code: CATEGORY_CODE, description: 'Created by the smoke test.', validity_months: '24', _csrf: csrf }
    });
    ok(response.status === 302 && response.headers.get('location') === '/categories', 'POST /categories creates a category');

    page = await getHtml('/categories');
    ok(page.html.includes(CATEGORY_NAME), 'new category appears in the category list');
    const categoryMatch = page.html.match(/href="\/categories\/(\d+)\/edit"/);
    ok(Boolean(categoryMatch), 'category edit link is present');
    const categoryId = categoryMatch[1];

    page = await getHtml(`/categories/${categoryId}/edit`);
    ok(page.response.status === 200 && page.html.includes(CATEGORY_NAME), 'category edit form renders');

    response = await request(`/categories/${categoryId}`, {
      method: 'POST',
      fields: {
        name: CATEGORY_NAME_EDITED,
        code: CATEGORY_CODE,
        description: 'Updated by the smoke test.',
        validity_months: '30',
        _csrf: csrf
      }
    });
    ok(response.status === 302, 'POST /categories/:id updates the category');
    page = await getHtml('/categories');
    ok(page.html.includes(CATEGORY_NAME_EDITED), 'category update is persisted');

    // ---------------------------------------------------------------------
    console.log('\nTrainers');
    // ---------------------------------------------------------------------
    page = await getHtml('/trainers/new');
    ok(page.response.status === 200, 'GET /trainers/new renders the form');

    response = await request('/trainers', {
      method: 'POST',
      fields: {
        full_name: 'Smoke Test Trainer',
        contact_number: '+63 917 555 0100',
        email: 'smoke.trainer@example.com',
        address: '123 Test Street, Manila',
        notes: 'Created by smoke test.',
        _csrf: csrf
      }
    });
    ok(response.status === 302, 'POST /trainers creates a trainer');
    const trainerLocation = response.headers.get('location') || '';
    const trainerMatch = trainerLocation.match(/^\/trainers\/(\d+)$/);
    ok(Boolean(trainerMatch), `trainer redirect points to the new record (${trainerLocation})`);
    const trainerId = trainerMatch[1];

    page = await getHtml(`/trainers/${trainerId}`);
    ok(page.response.status === 200 && page.html.includes('Smoke Test Trainer'), 'trainer detail page shows the trainer');
    ok(page.html.includes('123 Test Street'), 'trainer detail page shows the address');

    page = await getHtml(`/trainers/${trainerId}/edit`);
    ok(page.response.status === 200 && page.html.includes('Smoke Test Trainer'), 'trainer edit form renders');

    response = await request(`/trainers/${trainerId}`, {
      method: 'POST',
      fields: {
        full_name: 'Smoke Test Trainer',
        contact_number: '+63 917 555 0100',
        email: 'smoke.trainer@example.com',
        address: '456 Updated Avenue, Quezon City',
        notes: 'Updated by smoke test.',
        _csrf: csrf
      }
    });
    ok(response.status === 302, 'POST /trainers/:id updates the trainer');
    page = await getHtml(`/trainers/${trainerId}`);
    ok(page.html.includes('456 Updated Avenue'), 'trainer update is persisted');

    page = await getHtml('/trainers?search=Smoke+Test');
    ok(page.html.includes('Smoke Test Trainer'), 'trainer search finds the record');

    page = await getHtml('/trainers?sort=name');
    ok(page.response.status === 200 && page.html.includes('Smoke Test Trainer'), 'trainer sorting renders');

    // ---------------------------------------------------------------------
    console.log('\nCertificates');
    // ---------------------------------------------------------------------
    page = await getHtml(`/certificates/new?trainer_id=${trainerId}`);
    ok(page.response.status === 200, 'GET /certificates/new renders the form');

    async function createCertificate(number, issueDate, expirationDate, withFile) {
      const form = new FormData();
      form.append('trainer_id', trainerId);
      form.append('category_id', categoryId);
      form.append('certificate_number', number);
      form.append('issue_date', issueDate);
      form.append('expiration_date', expirationDate);
      form.append('notes', `Created by smoke test (${number}).`);
      form.append('_csrf', csrf);
      if (withFile) {
        form.append('certificate_file', new Blob([PNG_BYTES], { type: 'image/png' }), 'smoke-certificate.png');
      }
      return request('/certificates', { method: 'POST', multipart: form });
    }

    const activeNumber = 'SMK-ACTIVE-001';
    const expiringNumber = 'SMK-EXPIRING-001';
    const expiredNumber = 'SMK-EXPIRED-001';

    response = await createCertificate(activeNumber, daysFromToday(-365), daysFromToday(730), true);
    ok(response.status === 302, 'POST /certificates creates an active certificate (with file upload)');
    const activeId = (response.headers.get('location') || '').match(/^\/certificates\/(\d+)$/)[1];

    response = await createCertificate(expiringNumber, daysFromToday(-305), daysFromToday(60), false);
    ok(response.status === 302, 'POST /certificates creates an expiring certificate');
    const expiringId = (response.headers.get('location') || '').match(/^\/certificates\/(\d+)$/)[1];

    response = await createCertificate(expiredNumber, daysFromToday(-395), daysFromToday(-30), false);
    ok(response.status === 302, 'POST /certificates creates an expired certificate');
    const expiredId = (response.headers.get('location') || '').match(/^\/certificates\/(\d+)$/)[1];

    page = await getHtml(`/certificates/${activeId}`);
    ok(page.response.status === 200 && page.html.includes(activeNumber), 'certificate detail page shows the certificate');
    ok(page.html.includes('smoke-certificate.png'), 'uploaded file is listed on the certificate');

    page = await getHtml(`/certificates/${activeId}/edit`);
    ok(page.response.status === 200 && page.html.includes(activeNumber), 'certificate edit form renders');

    response = await request(`/certificates/${activeId}/file`);
    const downloaded = Buffer.from(await response.arrayBuffer());
    ok(response.status === 200, 'GET /certificates/:id/file serves the upload');
    ok(downloaded.equals(PNG_BYTES), 'downloaded file matches the uploaded bytes');
    ok(String(response.headers.get('content-type')).includes('image/png'), 'download keeps the uploaded MIME type');

    page = await getHtml('/certificates?status=active');
    ok(page.html.includes(activeNumber), 'active filter includes the active certificate');
    ok(!page.html.includes(expiredNumber), 'active filter excludes expired certificates');

    page = await getHtml('/certificates?status=expiring');
    ok(page.html.includes(expiringNumber), 'expiring filter includes the expiring certificate');

    page = await getHtml('/certificates?status=expired');
    ok(page.html.includes(expiredNumber), 'expired filter includes the expired certificate');

    page = await getHtml(`/certificates?search=${encodeURIComponent(expiringNumber)}`);
    ok(page.html.includes(expiringNumber), 'certificate search finds the certificate');

    page = await getHtml('/certificates?sort=expiration_desc');
    ok(page.response.status === 200 && page.html.includes(activeNumber) && page.html.includes(expiredNumber),
      'certificate sorting renders all records');

    page = await getHtml('/expirations?status=expiring');
    ok(page.response.status === 200 && page.html.includes(expiringNumber), 'expiration monitor lists expiring certificates');
    page = await getHtml('/expirations?status=expired');
    ok(page.html.includes(expiredNumber), 'expiration monitor lists expired certificates');

    // Edit without uploading a replacement should keep the existing file.
    const editForm = new FormData();
    editForm.append('trainer_id', trainerId);
    editForm.append('category_id', categoryId);
    editForm.append('certificate_number', activeNumber);
    editForm.append('issue_date', daysFromToday(-365));
    editForm.append('expiration_date', daysFromToday(800));
    editForm.append('notes', 'Certificate edited by smoke test.');
    editForm.append('_csrf', csrf);
    response = await request(`/certificates/${activeId}`, { method: 'POST', multipart: editForm });
    ok(response.status === 302, 'POST /certificates/:id updates the certificate');
    page = await getHtml(`/certificates/${activeId}`);
    ok(page.html.includes('Certificate edited by smoke test.'), 'certificate update is persisted');
    ok(page.html.includes('smoke-certificate.png'), 'editing without a file keeps the existing upload');

    // ---------------------------------------------------------------------
    console.log('\nReports & exports');
    // ---------------------------------------------------------------------
    page = await getHtml('/reports?type=all_certificates');
    ok(page.response.status === 200, 'GET /reports renders');
    ok(page.html.includes(activeNumber) && page.html.includes(expiredNumber), 'certificate report lists all records');

    page = await getHtml('/reports?type=all_trainers');
    ok(page.html.includes('Smoke Test Trainer'), 'trainer report lists the trainer');

    response = await request('/reports/export/pdf?type=all_certificates');
    const pdf = Buffer.from(await response.arrayBuffer());
    ok(response.status === 200, 'PDF export responds successfully');
    ok(String(response.headers.get('content-type')).includes('application/pdf'), 'PDF export has the PDF content type');
    ok(pdf.slice(0, 5).toString() === '%PDF-', 'PDF export contains a valid PDF header');

    response = await request('/reports/export/excel?type=all_certificates');
    const excel = Buffer.from(await response.arrayBuffer());
    ok(response.status === 200, 'Excel export responds successfully');
    ok(String(response.headers.get('content-type')).includes('spreadsheetml'), 'Excel export has the XLSX content type');
    ok(excel.slice(0, 2).toString() === 'PK', 'Excel export is a valid ZIP/XLSX container');

    // ---------------------------------------------------------------------
    console.log('\nNotifications');
    // ---------------------------------------------------------------------
    page = await getHtml('/notifications');
    ok(page.response.status === 200, 'GET /notifications renders');
    ok(page.html.includes(expiringNumber), 'notification centre lists the certificate due for a reminder');

    response = await request('/notifications/run', { method: 'POST', fields: { _csrf: csrf } });
    ok(response.status === 302, 'POST /notifications/run completes and redirects');
    page = await getHtml('/notifications');
    ok(page.html.includes('Gmail SMTP is not configured'), 'reminder run reports that SMTP is not configured');

    page = await getHtml('/notifications?status=sent');
    ok(page.response.status === 200, 'notification status filter renders');

    // ---------------------------------------------------------------------
    console.log('\nSettings');
    // ---------------------------------------------------------------------
    page = await getHtml('/settings');
    ok(page.response.status === 200, 'GET /settings renders');

    response = await request('/settings/profile', {
      method: 'POST',
      fields: {
        full_name: 'Smoke Test Administrator',
        email: ADMIN_EMAIL,
        username: ADMIN_USERNAME,
        org_name: ORG_NAME,
        notification_email: '',
        notifications_enabled: '1',
        _csrf: csrf
      }
    });
    ok(response.status === 302, 'POST /settings/profile saves the profile');
    page = await getHtml('/settings');
    ok(page.html.includes(ORG_NAME), 'organisation name update is persisted');

    // ---------------------------------------------------------------------
    console.log('\nDeletion');
    // ---------------------------------------------------------------------
    for (const id of [activeId, expiringId, expiredId]) {
      response = await request(`/certificates/${id}/delete`, { method: 'POST', fields: { _csrf: csrf } });
      ok(response.status === 302, `certificate ${id} deleted`);
    }
    response = await request(`/trainers/${trainerId}/delete`, { method: 'POST', fields: { _csrf: csrf } });
    ok(response.status === 302, 'trainer deleted');

    response = await request(`/categories/${categoryId}/delete`, { method: 'POST', fields: { _csrf: csrf } });
    ok(response.status === 302, 'category deleted');

    page = await getHtml('/certificates');
    ok(!page.html.includes(activeNumber), 'deleted certificates no longer appear');

    // ---------------------------------------------------------------------
    console.log('\nPassword change & re-login');
    // ---------------------------------------------------------------------
    response = await request('/settings/password', {
      method: 'POST',
      fields: {
        current_password: ADMIN_PASSWORD,
        new_password: NEW_PASSWORD,
        confirm_password: NEW_PASSWORD,
        _csrf: csrf
      }
    });
    ok(response.status === 302, 'password change succeeds');

    response = await request('/logout', { method: 'POST', fields: { _csrf: csrf } });
    ok(response.status === 302, 'logout redirects');

    response = await request('/dashboard');
    ok(response.status === 302 && String(response.headers.get('location')).startsWith('/login'),
      'dashboard is protected after logout');

    page = await getHtml('/login');
    csrf = extractCsrf(page.html);
    response = await request('/login', {
      method: 'POST',
      fields: { identifier: ADMIN_USERNAME, password: NEW_PASSWORD, _csrf: csrf }
    });
    ok(response.status === 302 && response.headers.get('location') === '/dashboard', 'login works with the new password');

    page = await getHtml('/settings');
    csrf = extractCsrf(page.html);
    response = await request('/settings/password', {
      method: 'POST',
      fields: {
        current_password: NEW_PASSWORD,
        new_password: ADMIN_PASSWORD,
        confirm_password: ADMIN_PASSWORD,
        _csrf: csrf
      }
    });
    ok(response.status === 302, 'password restored to the original value');

    page = await getHtml('/this-page-does-not-exist');
    ok(page.response.status === 404, 'unknown routes render the 404 page');
  } finally {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
    try { child.kill('SIGKILL'); } catch { /* ignore */ }

    // Remove uploads created by this run that were not cleaned up by deletions.
    if (fs.existsSync(uploadDir)) {
      for (const file of fs.readdirSync(uploadDir)) {
        if (!uploadsBefore.has(file)) fs.rmSync(path.join(uploadDir, file), { force: true });
      }
    }

    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    }
  }

  console.log(`\nSmoke test passed: ${checks} checks.\n`);
}

main().catch((error) => {
  console.error('\nSmoke test FAILED:');
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
