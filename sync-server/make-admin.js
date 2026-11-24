#!/usr/bin/env node
/**
 * Udělí (nebo povýší) admin roli pro daný e-mail.
 *
 * Proč samostatný skript: admin role nežije na uživatelském účtu, ale ve
 * vlastní tabulce `admin_users`. Přes web ji umí přidat jen někdo, kdo už
 * adminem je — a první admin se jinak vytvoří jen při prázdné tabulce.
 * Tenhle skript je cesta, jak se z toho kruhu dostat.
 *
 * Mobil roli pozná podle shody e-mailu s aplikačním účtem, takže e-mail musí
 * sedět přesně s tím, kterým se přihlašuješ v aplikaci.
 *
 * Použití (lokálně i přes `railway run`):
 *
 *   node sync-server/make-admin.js <e-mail> [jméno] [--role=admin|moderator|editor]
 *
 * Heslo se negeneruje: pokud účet vzniká nově, skript ho vypíše a je potřeba
 * si ho uložit — do webového adminu se jím přihlašuješ. Existujícímu účtu se
 * heslo nemění.
 */
const crypto = require('crypto');
const { query, ensureDatabaseReady } = require('./db');
const { createAdminUser, updateAdminUser } = require('./auth');

function parseArgs(argv) {
  const positional = [];
  let role = 'admin';
  for (const arg of argv) {
    if (arg.startsWith('--role=')) {
      role = arg.slice('--role='.length).trim();
    } else {
      positional.push(arg);
    }
  }
  return { email: positional[0], name: positional[1], role };
}

async function main() {
  const { email, name, role } = parseArgs(process.argv.slice(2));

  if (!email) {
    console.error('Chybí e-mail.\n');
    console.error('  node sync-server/make-admin.js <e-mail> [jméno] [--role=admin]');
    process.exit(1);
  }

  await ensureDatabaseReady();

  const existing = await query(
    `SELECT id, email, name, role, active FROM admin_users WHERE LOWER(email) = LOWER($1)`,
    [email]
  );

  if (existing.rowCount > 0) {
    const row = existing.rows[0];
    if (row.role === role && row.active) {
      console.log(`Účet "${row.email}" už roli "${role}" má a je aktivní. Nic se nemění.`);
      return;
    }
    await updateAdminUser(row.id, { role, active: true });
    console.log(`Účet "${row.email}": role ${row.role} -> ${role}, aktivní.`);
    console.log('Heslo zůstalo beze změny.');
    return;
  }

  // 18 bajtů v base64url je 24 znaků bez nejednoznačných oddělovačů.
  const password = crypto.randomBytes(18).toString('base64url');
  const created = await createAdminUser({
    email,
    name: name || email.split('@')[0],
    role,
    password,
  });

  console.log(`Vytvořen admin účet "${created.email}" s rolí "${created.role}".`);
  console.log('');
  console.log(`  heslo: ${password}`);
  console.log('');
  console.log('Ulož si ho — podruhé se nezobrazí. Mění se ve webovém adminu.');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Nepovedlo se:', error.message);
    process.exit(1);
  });
