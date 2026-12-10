// Read-only metadata inspection. Does not migrate or update any table.
const { names, departments } = require('../services/businessLocation');
const { resolveTables, tableName } = require('../services/materialTables');
const { ensurePasswordStorage } = require('../services/passwords');
async function main() {
  if (!process.argv.includes('--inspect')) {
    console.log('Usage: node scripts/checkMultiOfficeReadiness.cjs --inspect (SELECT metadata only)');
    return;
  }
  const db = require('../db');
  let failures = 0;
  try {
    try { await ensurePasswordStorage(db); console.log('Password column: ready for bcrypt'); }
    catch (err) { failures++; console.log('Password column:', err.message); }
    for (const [code, name] of Object.entries(names)) {
      for (const department of departments) {
        try {
          const tables = await resolveTables(db, code, department);
          console.log(`${name} / ${department}: ${tables ? tableName(code, department, 'product') : 'NOT CONFIGURED (initial registration required)'}`);
        } catch (err) { failures++; console.log(`${name} / ${department}: ${err.message}`); }
      }
    }
    process.exitCode = failures ? 1 : 0;
  } finally { await db.end(); }
}
main().catch(err => { console.error('Inspection failed:', err.code || err.name); process.exitCode = 1; });
