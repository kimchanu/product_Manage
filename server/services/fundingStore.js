const db = require('../db');
const { fail } = require('./fundingImport');
let ready;
function ensureTables() {
  if (!ready) ready = db.query(`CREATE TABLE IF NOT EXISTS funding_years (
    source_id VARCHAR(80) NOT NULL, report_year INT NOT NULL, version INT NOT NULL DEFAULT 0,
    snapshot LONGTEXT NULL, budgets TEXT NULL, basis VARCHAR(10) NOT NULL DEFAULT 'supply',
    imported_at DATETIME NULL, updated_by INT NULL,
    PRIMARY KEY (source_id, report_year)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(error => { ready = null; throw error; });
  return ready;
}
const decode = row => row ? { version: row.version, snapshot: row.snapshot ? JSON.parse(row.snapshot) : null,
  budgets: row.budgets ? JSON.parse(row.budgets) : {}, basis: row.basis, importedAt: row.imported_at } : { version: 0, snapshot: null, budgets: {}, basis: 'supply', importedAt: null };
async function read(sourceId, year) {
  await ensureTables();
  const [rows] = await db.query('SELECT * FROM funding_years WHERE source_id = ? AND report_year = ?', [sourceId, year]);
  return decode(rows[0]);
}
async function update(sourceId, year, version, userId, changes) {
  await ensureTables();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query('INSERT IGNORE INTO funding_years (source_id, report_year) VALUES (?, ?)', [sourceId, year]);
    const [rows] = await connection.query('SELECT * FROM funding_years WHERE source_id = ? AND report_year = ? FOR UPDATE', [sourceId, year]);
    if (rows[0].version !== version) fail(409, '다른 사용자가 자료를 변경했습니다. 새로고침 후 다시 시도해 주세요.');
    if (changes.snapshot) {
      await connection.query('UPDATE funding_years SET snapshot = ?, imported_at = NOW(), version = version + 1, updated_by = ? WHERE source_id = ? AND report_year = ?', [JSON.stringify(changes.snapshot), userId, sourceId, year]);
    } else {
      await connection.query('UPDATE funding_years SET budgets = ?, basis = ?, version = version + 1, updated_by = ? WHERE source_id = ? AND report_year = ?', [JSON.stringify(changes.budgets), changes.basis, userId, sourceId, year]);
    }
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  return read(sourceId, year);
}
module.exports = { read, update };
