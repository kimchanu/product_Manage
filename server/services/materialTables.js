const { locationCode, locationVariants, departments, error } = require('./businessLocation');
const resolved = new Map();
const defaults = { GK: 'GK', CM: 'CM', ES: 'ES', KN: '강남사업소', SW: '수원사업소' };
function key(site, department) {
  const code = locationCode(site);
  if (!code || !departments.includes(department)) throw error('사업소와 부서가 올바르지 않습니다.');
  return `${code}:${department}`;
}
function tableName(site, department, type) {
  if (!['input', 'output', 'product'].includes(type)) throw error('잘못된 테이블 종류입니다.');
  const entry = resolved.get(key(site, department));
  return entry?.[type] || `${defaults[locationCode(site)]}_${department}_${type}`;
}
async function resolveTables(db, site, department) {
  const scope = key(site, department);
  const [rows] = await db.query('SELECT TABLE_NAME AS table_name, ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()');
  const aliases = locationVariants(site).map(alias => `${alias}_${department}`.toLowerCase());
  const groups = new Map();
  for (const row of rows) {
    const name = row.table_name;
    const match = /^(.*)_(input|output|product)$/i.exec(name);
    if (!match || !aliases.includes(match[1].toLowerCase())) continue;
    if (String(row.engine).toUpperCase() !== 'INNODB') throw error(`${scope}: 안전한 재고 처리를 위해 InnoDB 테이블이 필요합니다.`, 409);
    const prefix = match[1].toLowerCase();
    const group = groups.get(prefix) || {};
    const type = match[2].toLowerCase();
    if (group[type] && group[type] !== name) throw error(`${scope}: 대소문자가 다른 중복 테이블을 확인해 주세요.`, 409);
    group[type] = name;
    groups.set(prefix, group);
  }
  if (groups.size > 1) throw error(`${scope}: 코드명과 사업소명 테이블이 중복되어 있습니다. 관리자의 확인이 필요합니다.`, 409);
  const entry = [...groups.values()][0];
  if (entry && Object.keys(entry).length !== 3) throw error(`${scope}: 입고·출고·자재 테이블 구성이 불완전합니다.`, 409);
  if (entry) resolved.set(scope, entry);
  else resolved.delete(scope);
  return entry || null;
}
module.exports = { tableName, resolveTables };
