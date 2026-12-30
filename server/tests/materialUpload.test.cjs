const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateUpload, createUploadHandler } = require('../services/materialUpload');

const payload = () => ({ businessLocation: 'GK', department: 'ITS', username: '교육', selectedYear: 2026, csvData: [{ id: 'one', 품명: '램프', 단가: 1000, inputCarryover: 5, monthlyInputs: Array(12).fill(0), monthlyOutputs: Array(12).fill(0) }] });
function harness({ existing = [], occupied = [], acquired = 1, failInsert = false, failCreate = false, lockPeriod = '' } = {}) {
  const calls = []; const periods = [];
  const connection = { query: async (sql, args) => { calls.push([sql, args]);
    if (sql.includes('GET_LOCK')) return [[{ acquired }]];
    if (sql.includes('information_schema')) return [existing.map(table_name => ({ table_name }))];
    if (sql.startsWith('SELECT 1')) return [occupied.some(name => sql.includes('`' + name + '`')) ? [{ present: 1 }] : []];
    return [[]]; }, release: () => calls.push(['release']), destroy: () => calls.push(['destroy']) };
  const deps = { db: { getConnection: async () => { calls.push(['connect']); return connection; } },
    assertPeriodUnlocked: async ({ date }) => { periods.push(date); if (date === lockPeriod) throw new Error('잠금'); },
    createTables: async (...args) => { calls.push(['create', args]); if (failCreate) throw new Error('DDL failure'); },
    insertDataWithTransaction: async (...args) => { calls.push(['insert', args]); if (failInsert) throw new Error('insert failure'); return { products: 1, inputTransactions: 1, outputTransactions: 1 }; } };
  const response = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  return { calls, periods, connection, response, run: body => createUploadHandler(deps)({ body }, response) };
}
test('server rejects numeric corruption, fractional quantities and duplicate IDs before any DB access', async () => {
  for (const value of ['bad', Infinity, -1, 2.5, 2147483648, {}, true]) {
    const body = payload(); body.csvData[0].단가 = value;
    const h = harness(); await h.run(body); assert.equal(h.response.code, 400); assert.equal(h.calls.length, 0);
  }
  const body = payload(); body.csvData.push(body.csvData[0]); assert.throws(() => validateUpload(body), /중복/);
});
test('validates period, shape, name and DB text length', () => {
  for (const change of [body => body.selectedYear = 1999, body => body.department = 'bad', body => body.csvData[0].품명 = '', body => body.csvData[0].규격 = 'a'.repeat(101), body => body.csvData[0].monthlyInputs = [1]]) {
    const body = payload(); change(body); assert.throws(() => validateUpload(body));
  }
});
test('existing empty tables are blocked rather than reused', async () => {
  const h = harness({ existing: ['GK_ITS_input', 'GK_ITS_output', 'GK_ITS_product'] });
  await h.run(payload()); assert.equal(h.response.code, 409);
  assert.ok(!h.calls.some(([name]) => name === 'create' || name === 'insert'));
  assert.equal(h.calls.at(-1)[0], 'release');
});
test('new registrations use full office names and the same locked connection', async () => {
  const h = harness(); const body = payload(); body.businessLocation = 'CM';
  await h.run(body); assert.equal(h.response.code, 200);
  assert.deepEqual(h.calls.find(([name]) => name === 'create')[1].slice(0,3), ['천마사업소_ITS_input', '천마사업소_ITS_output', '천마사업소_ITS_product']);
  assert.equal(h.calls.find(([name]) => name === 'create')[1].at(-1), h.connection);
  assert.equal(h.calls.find(([name]) => name === 'insert')[1][3], '천마사업소');
  assert.equal(h.calls.find(([name]) => name === 'insert')[1].at(-1), h.connection);
});

test('any populated table prevents overwriting even if the input table is missing', async () => {
  for (const table of ['GK_ITS_input', 'GK_ITS_product', 'GK_ITS_output']) {
    const h = harness({ existing: [table], occupied: [table] }); await h.run(payload());
    assert.equal(h.response.code, 409); assert.ok(!h.calls.some(([name]) => name === 'create' || name === 'insert'));
  }
});
test('concurrent upload is refused and releases the connection without releasing an unowned lock', async () => {
  const h = harness({ acquired: 0 }); await h.run(payload()); assert.equal(h.response.code, 409);
  assert.ok(!h.calls.some(([name]) => name === 'insert' || name.includes('RELEASE_LOCK')));
  assert.equal(h.calls.at(-1)[0], 'release');
});
test('failed creation or insert releases advisory lock and connection', async () => {
  for (const options of [{ failCreate: true }, { failInsert: true }]) {
    const h = harness(options); await h.run(payload()); assert.equal(h.response.code, 500);
    assert.ok(h.calls.some(([name]) => name.includes('RELEASE_LOCK'))); assert.equal(h.calls.at(-1)[0], 'release');
  }
});
test('checks active monthly periods as well as carryover before writing', async () => {
  const body = payload(); body.csvData[0].monthlyInputs[1] = 1; body.csvData[0].monthlyOutputs[11] = 1;
  const h = harness(); await h.run(body); assert.deepEqual(h.periods, ['2025-12-31', '2026-02-01', '2026-12-01']);
  const locked = harness({ lockPeriod: '2026-02-01' }); await locked.run(body); assert.equal(locked.response.code, 500); assert.equal(locked.calls.length, 0);
});

test('real upload router rolls back failed inserts and refuses reuse of leftover tables', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const path = require('node:path');
  const { createRequire } = require('node:module');
  const file = path.resolve(__dirname, '../routes/upload.js');
  const localRequire = createRequire(file);
  const tables = new Set(); const calls = []; let pending = []; let committed = []; let fail = true;
  const conn = {
    query: async (sql, args) => {
      calls.push(sql);
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (sql.includes('information_schema')) return [[...tables].map(table_name => ({table_name}))];
      if (sql.startsWith('SELECT 1')) return [[]];
      if (sql.includes('CREATE TABLE')) tables.add(sql.match(/`([^`]+)`/)[1]);
      if (sql.startsWith('INSERT')) { pending.push(args[0]); if (fail && sql.includes('_output')) throw new Error('mock write failure'); }
      return [[]];
    },
    beginTransaction: async () => { calls.push('begin'); pending = []; },
    commit: async () => { calls.push('commit'); committed = pending; },
    rollback: async () => { calls.push('rollback'); pending = []; },
    release: () => calls.push('release'),
  };
  const sandbox = { module: { exports: {} }, console: { log() {}, error() {} }, require: id => id === '../db' ? { getConnection: async () => conn } : id === '../services/statementApprovalService' ? { assertPeriodUnlocked: async () => {} } : localRequire(id) };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
  const handler = sandbox.module.exports.stack.find(layer => layer.route?.path === '/' && layer.route.methods.post).route.stack[0].handle;
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  const body = payload(); body.csvData[0].monthlyInputs[1] = 3;
  await handler({ body }, res); assert.equal(res.code, 500); assert.equal(committed.length, 0); assert.equal(pending.length, 0); assert.equal(tables.size, 3);
  assert.equal(calls.filter(value => value === 'begin').length, 1);
  assert.ok(calls.indexOf('begin') > calls.findLastIndex(value => value.includes('CREATE TABLE')));
  fail = false;
  await handler({ body }, res); assert.equal(res.code, 409); assert.equal(committed.length, 0);
  assert.equal(calls.filter(value => value.includes('CREATE TABLE')).length, 3);
  assert.equal(calls.filter(value => value === 'rollback').length, 1);
});
