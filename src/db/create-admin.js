'use strict';

/**
 * Create an additional administrator account.
 *
 * Usage:
 *   npm run create-admin -- --name "Jane Doe" --email jane@example.com --username jane
 *   (omit --password to be prompted securely)
 *
 * Or set ADMIN_* variables in .env and run `npm run db:init` on first setup.
 */
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const bcrypt = require('bcryptjs');
const { migrate } = require('./helpers');
const { get, run } = require('./index');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

async function main() {
  migrate();
  const args = parseArgs(process.argv.slice(2));
  const rl = readline.createInterface({ input: stdin, output: stdout });

  try {
    const name = args.name || (await rl.question('Full name: ')).trim();
    const email = (args.email || (await rl.question('Email: '))).trim();
    const username = (args.username || (await rl.question('Username: '))).trim();
    let password = args.password;

    if (!password) {
      password = await rl.question('Password (min 10 characters): ');
    }

    if (!name || !email || !username) throw new Error('Name, email and username are required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid email address.');
    if (username.length < 3) throw new Error('Username must be at least 3 characters.');
    if (!password || password.length < 10) throw new Error('Password must be at least 10 characters.');

    const existing = get(
      'SELECT id FROM admins WHERE email = :email COLLATE NOCASE OR username = :username COLLATE NOCASE',
      { email, username }
    );
    if (existing) throw new Error('An admin with that email or username already exists.');

    run(
      `INSERT INTO admins (full_name, email, username, password_hash)
       VALUES (:name, :email, :username, :hash)`,
      { name, email, username, hash: await bcrypt.hash(password, 12) }
    );

    console.log('Admin account created for ' + email + '.');
  } finally {
    rl.close();
  }
}

main().catch((error) => {
  console.error('Could not create admin: ' + error.message);
  process.exit(1);
});
