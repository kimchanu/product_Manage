const { test } = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const express = require('express');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseWorkbook, scanFolder, yearValue } = require('../services/fundingImport');
const { createFundingRouter, allowed, validateBudgets } = require('../routes/fundingRouter');
const source = { id: 'test', businessLocation: 'GK사업소', locationCode: 'GK', department: 'ITS' };
async function fixture({ badTotal = false, missingResult = false, empty = false, extraAmount = false } = {}) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  sheet.getCell('B1').value = '( 4 )월 소요자금 내역서';
  sheet.getRow(5).values = ['파트명', '구분', '소요내역', '거래처', '소요자금', '', '', '완료일자', '비고'];
  sheet.getRow(6).values = ['', '', '', '', '공급가액', '부가세', '계'];
  if (!empty) {
    sheet.getRow(7).values = ['ITS', '고장수리', '장비 수리', '거래처', 1000, 100, 1100, '5/10', ''];
    sheet.getCell('F7').value = { formula: 'E7*0.1', ...(missingResult ? {} : { result: 100 }) };
    sheet.getCell('G7').value = { formula: 'SUM(E7:F7)', result: badTotal ? 1200 : 1100 };
  }
  if (extraAmount) sheet.getCell('E8').value = 200;
  sheet.getCell('F9').value = { formula: 'E9*0.1', result: 0 };
  sheet.getCell('G9').value = { formula: 'SUM(E9:F9)', result: 0 };
  sheet.getRow(17).values = ['', '계', '', '', empty ? 0 : 1000, empty ? 0 : 100, empty ? 0 : 1100];
  workbook.addWorksheet('Sheet2');
  return workbook.xlsx.writeBuffer();
}
test('filename month owns period; formulas, provenance, empty rows and aliases are preserved', async () => {
  const parsed = await parseWorkbook(await fixture(), '소요자금청구서(5월 ITS).xlsx', source, 2026);
  assert.equal(parsed.month, 5); assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].category, 'ITS시설물 고장수리비');
  assert.equal(parsed.rows[0].rawCategory, '고장수리');
  assert.equal(parsed.rows[0].row, 7); assert.equal(parsed.rows[0].total, 1100);
  assert.match(parsed.warnings[0], /파일명 5월/);
});
test('invalid totals and unavailable formula cache cannot be imported', async () => {
  for (const options of [{ badTotal: true }, { missingResult: true }, { extraAmount: true }]) {
    await assert.rejects(parseWorkbook(await fixture(options), '소요자금청구서(5월 ITS).xlsx', source, 2026), error => error.status === 422);
  }
});
test('valid zero activity month is distinct from missing file', async () => {
  const parsed = await parseWorkbook(await fixture({ empty: true }), '소요자금청구서(5월 ITS).xlsx', source, 2026);
  assert.equal(parsed.rows.length, 0); assert.equal(parsed.month, 5);
});
test('filename and year validation reject wrong department, invalid month and traversal', async () => {
  const buffer = await fixture();
  for (const name of ['소요자금청구서(13월 ITS).xlsx', '소요자금청구서(5월 시설).xlsx', 'unknown.xlsx']) await assert.rejects(parseWorkbook(buffer, name, source, 2026));
  for (const year of ['../2026', '2026년', '', null, 1999, 2101]) assert.throws(() => yearValue(year));
});
test('folder scan ignores lock files, detects duplicate month, and changes fingerprint on source change', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'funding-test-'));
  try {
    await fs.mkdir(path.join(root, '2026년'));
    const file = path.join(root, '2026년', '소요자금청구서(5월 ITS).xlsx');
    await fs.writeFile(file, await fixture());
    await fs.writeFile(path.join(root, '2026년', '~$소요자금청구서(5월 ITS).xlsx'), 'lock');
    const first = await scanFolder({ ...source, basePath: root }, 2026);
    assert.equal(first.canImport, true); assert.equal(first.files.length, 1);
    assert.equal((await scanFolder({ ...source, basePath: root }, 2026)).fingerprint, first.fingerprint);
    await fs.writeFile(file, await fixture({ empty: true }));
    assert.notEqual((await scanFolder({ ...source, basePath: root }, 2026)).fingerprint, first.fingerprint);
    await fs.writeFile(path.join(root, '2026년', '소요자금청구서(05월 ITS).xlsx'), await fixture());
    assert.equal((await scanFolder({ ...source, basePath: root }, 2026)).canImport, false);
    await assert.rejects(scanFolder({ ...source, basePath: root }, 2025), error => error.status === 404);
  } finally {
    // Only remove this test's mkdtemp directory, never a configured source folder.
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(root).startsWith('funding-test-'));
    await fs.rm(root, { recursive: true, force: true });
  }
});
test('scope permissions and budget validation preserve zero vs unregistered', () => {
  assert.equal(allowed({ business_location: 'GK', department: 'ITS' }, source), true);
  assert.equal(allowed({ business_location: 'GK사업소', department: '시설' }, source), false);
  assert.equal(allowed({ admin: 1 }, source), true);
  assert.deepEqual(validateBudgets({ basis: 'total', budgets: { 잡자재비: 0 } }), { basis: 'total', budgets: { 잡자재비: 0 } });
  for (const value of [-1, 1.5, '1000', null, 1e15]) assert.throws(() => validateBudgets({ basis: 'supply', budgets: { 잡자재비: value } }));
});
test('API blocks unauthorized scans, stale previews and concurrent updates; repeat import replaces not appends', async () => {
  let saved = { version: 0, snapshot: null, budgets: {}, basis: 'supply' }, hash = 'first', scans = 0;
  const app = express(); app.use(express.json());
  app.use(createFundingRouter({ sources: [source], authenticate: (req, res, next) => { req.user = { user_id: 1, admin: Number(req.headers['x-admin'] || 0), business_location: req.headers['x-site'] || 'GK', department: 'ITS' }; next(); },
    scan: async () => { scans++; return { fingerprint: hash, rows: [{ total: 1 }], files: [], errors: [], canImport: true }; },
    store: { read: async () => saved, update: async (id, year, version, user, changes) => { if (version !== saved.version) throw Object.assign(new Error('conflict'), { status: 409 }); saved = { ...saved, ...changes, version: version + 1 }; return saved; } },
  }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const request = (route, body, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}${route}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-admin': '1', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    assert.equal((await request('/test/2026/preview', {}, { 'x-admin': '0' })).status, 403);
    assert.equal((await request('/test/2026', null, { 'x-admin': '0', 'x-site': 'CM' })).status, 403);
    assert.equal(scans, 0);
    const preview = await (await request('/test/2026/preview', {})).json();
    hash = 'changed'; assert.equal((await request('/test/2026/import', preview)).status, 409);
    hash = 'first'; assert.equal((await request('/test/2026/import', preview)).status, 200);
    assert.equal((await request('/test/2026/import', preview)).status, 409);
    const repeat = await (await request('/test/2026/preview', {})).json(); assert.equal(repeat.unchanged, true);
    assert.equal((await request('/test/2026/import', repeat)).status, 200); assert.equal(saved.snapshot.rows.length, 1);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
