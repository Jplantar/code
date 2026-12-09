'use strict';

/**
 * Creates a consistent backup of the SQLite database and uploaded certificates.
 * The database is snapshotted with VACUUM INTO, which is safe while the server runs.
 *
 * Usage: npm.cmd run backup
 * Output: backups/<timestamp>/tvet.sqlite  +  backups/<timestamp>/uploads/
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../src/config');

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function main() {
  const stamp = timestamp();
  const outDir = path.join(config.rootDir, 'backups', stamp);
  fs.mkdirSync(outDir, { recursive: true });

  const dbSource = config.databasePath;
  if (!fs.existsSync(dbSource)) {
    console.error(`Database not found: ${dbSource}`);
    process.exit(1);
  }

  const dbTarget = path.join(outDir, path.basename(dbSource));
  const db = new DatabaseSync(dbSource);
  try {
    db.exec(`VACUUM INTO '${dbTarget.replace(/'/g, "''")}'`);
  } finally {
    db.close();
  }

  const uploadsSource = path.join(config.rootDir, 'uploads', 'certificates');
  const uploadsTarget = path.join(outDir, 'uploads');
  if (fs.existsSync(uploadsSource)) {
    fs.cpSync(uploadsSource, uploadsTarget, { recursive: true });
  }

  let dbSize = 0;
  try { dbSize = fs.statSync(dbTarget).size; } catch { /* ignore */ }
  console.log('Backup created:', outDir);
  console.log(`Database : ${dbTarget} (${(dbSize / 1024).toFixed(1)} KB)`);
  console.log(`Uploads  : ${uploadsTarget}`);
}

main();
