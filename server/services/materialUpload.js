const { createHash } = require('node:crypto');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const identifier = name => `\`${name.replace(/`/g, '``')}\``;

function number(value, label) {
  if (value == null || value === '' || (typeof value === 'string' && !value.trim())) return 0;
  const raw = String(value).trim();
  if (!['number', 'string'].includes(typeof value) || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)) throw fail(`${label}: 올바른 숫자가 아닙니다.`);
  const parsed = Number(raw.replace(/,/g, ''));
  if (!Number.isSafeInteger(parsed) || parsed > 2147483647) throw fail(`${label}: 0~2,147,483,647의 정수만 등록할 수 있습니다.`);
  return parsed;
}

function validateUpload(body = {}) {
  const { businessLocation, department, username, csvData } = body;
  const year = Number(body.selectedYear);
  const sites = ['GK', 'CM', 'ES', 'KN', 'SW', 'GK사업소', '천마사업소', '을숙도사업소', '강남사업소', '수원사업소'];
  if (!sites.includes(businessLocation) || !['ITS', '시설', '기전'].includes(department)) throw fail('유효한 사업소와 부서를 선택해주세요.');
  if (typeof username !== 'string' || !username.trim() || username.length > 50) throw fail('사용자 정보를 확인해주세요.');
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw fail('유효한 기준 연도를 선택해주세요.');
  if (!Array.isArray(csvData) || !csvData.length) throw fail('업로드 데이터가 필요합니다.');
  const ids = new Set();
  const fields = { 자재코드: 50, 위치: 50, 대분류: 50, 중분류: 50, 소분류: 50, 품명: 100, 규격: 100, 제조사: 50, 거래처: 50, 단위: 20 };
  const rows = csvData.map((item, index) => {
    const label = `자재 ${index + 1}`;
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim() || item.id.length > 50 || ids.has(item.id)) throw fail(`${label}: 자재 식별자가 없거나 중복되었습니다.`);
    ids.add(item.id);
    const row = { ...item };
    for (const [key, max] of Object.entries(fields)) {
      if (item[key] != null && typeof item[key] !== 'string') throw fail(`${label} ${key}: 문자열이어야 합니다.`);
      row[key] = (item[key] || '').trim();
      if (row[key].length > max) throw fail(`${label} ${key}: ${max}자를 초과합니다.`);
    }
    if (!row.품명) throw fail(`${label}: 품명이 비어 있습니다.`);
    for (const key of ['단가', '적정수량']) row[key] = number(item[key], `${label} ${key}`);
    row.inputCarryover = number(item.inputCarryover ?? item.입고수량, `${label} 이월 입고`);
    row.outputCarryover = number(item.outputCarryover ?? item.출고수량, `${label} 이월 출고`);
    for (const key of ['monthlyInputs', 'monthlyOutputs']) {
      if (item[key] !== undefined && (!Array.isArray(item[key]) || item[key].length !== 12)) throw fail(`${label}: 월별 수량은 12개월이어야 합니다.`);
      row[key] = Array.from({ length: 12 }, (_, month) => number(item[key]?.[month], `${label} ${month + 1}월 ${key === 'monthlyInputs' ? '입고' : '출고'}`));
    }
    return row;
  });
  return { businessLocation, department, username: username.trim(), csvData: rows, year };
}

function createUploadHandler({ db, assertPeriodUnlocked, createTables, insertDataWithTransaction }) {
  return async (req, res) => {
    let connection;
    let lockName;
    try {
      const { businessLocation, department, username, csvData, year } = validateUpload(req.body);
      const tables = ['input', 'output', 'product'].map(suffix => require('./materialTables').tableName(businessLocation, department, suffix));
      // Check every period actually written, not only the prior-year carryover.
      const dates = [`${year - 1}-12-31`];
      for (let month = 0; month < 12; month++) {
        if (csvData.some(row => row.monthlyInputs[month] || row.monthlyOutputs[month])) dates.push(`${year}-${String(month + 1).padStart(2, '0')}-01`);
      }
      for (const date of dates) await assertPeriodUnlocked({ businessLocation, department, date, actionLabel: '등록' });
      connection = await db.getConnection();
      const name = `materials-upload:${createHash('sha256').update(tables[0]).digest('hex').slice(0, 32)}`;
      const [locks] = await connection.query('SELECT GET_LOCK(?, 0) AS acquired', [name]);
      if (Number(locks[0].acquired) !== 1) throw fail('같은 사업소·부서의 등록이 진행 중입니다. 완료 후 현황을 확인해주세요.', 409);
      lockName = name;
      for (const table of tables) {
        const [exists] = await connection.query('SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [table]);
        if (Number(exists[0].count)) {
          const [rows] = await connection.query(`SELECT 1 AS present FROM ${identifier(table)} LIMIT 1`);
          if (rows.length) throw fail('이미 등록된 자재 또는 입출고 자료가 있습니다. 최초 등록 화면에서는 추가·덮어쓰기를 할 수 없습니다.', 409);
        }
      }
      // MySQL DDL commits implicitly. Empty tables left after failure are reusable.
      await createTables(...tables, connection);
      const summary = await insertDataWithTransaction(...tables, businessLocation, department, username, csvData, year, connection);
      res.status(200).json({ message: `${year}년 자재 데이터가 저장되었습니다.`, summary });
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || '자재 등록 중 오류가 발생했습니다.' });
    } finally {
      if (lockName) {
        try { await connection.query('SELECT RELEASE_LOCK(?)', [lockName]); }
        catch { connection.destroy(); connection = null; }
      }
      connection?.release();
    }
  };
}

module.exports = { validateUpload, createUploadHandler };
