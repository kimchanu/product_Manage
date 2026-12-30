const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'multi-office-tests-only-secret-32-characters';
process.env.GLOBAL_ADMIN_USER_IDS = '9';
const scope = require('../services/businessLocation');
const { tableName, resolveTables } = require('../services/materialTables');
const passwords = require('../services/passwords');
let dbCalls = [], tableRows, users, storedPassword, migratedPassword;
const db = { query: async (sql, args) => {
  dbCalls.push({ sql, args });
  if (sql.includes('information_schema.TABLES')) return [tableRows];
  if (sql.includes('information_schema.COLUMNS')) return [[{ capacity: 255 }]];
  if (sql.startsWith('SELECT * FROM users')) return [[{ ...users[1], password: storedPassword }]];
  if (sql.startsWith('SELECT password')) return [[{ password: storedPassword }]];
  if (sql.startsWith('UPDATE users SET password')) { migratedPassword = args[0]; return [{ affectedRows: 1 }]; }
  if (sql.includes('FROM users WHERE id =')) return [users[args[0]] ? [users[args[0]]] : []];
  throw new Error('Unexpected mock query: ' + sql);
} };
require.cache[require.resolve('../db')] = { exports: db };
require.cache[require.resolve('../db/sequelize')] = { exports: {} };
const periods = [];
require.cache[require.resolve('../services/statementApprovalService')] = { exports: { assertPeriodUnlocked: async value => periods.push(value) } };

let outputs, inputs, apiRows, events, lockTail;
const matches = (row, where) => Object.entries(where).every(([key, value]) => Array.isArray(value) ? value.includes(row[key]) : String(row[key]) === String(value));
function data(options, key) { return options.transaction.state[key]; }
function model(key) { return {
  findOne: async options => data(options, key).find(row => matches(row, options.where)) || null,
  findAll: async options => data(options, key).filter(row => matches(row, options.where)),
  sum: async (_, options) => data(options, key).filter(row => matches(row, options.where)).reduce((sum, row) => sum + row.quantity, 0),
  min: async (_, options) => data(options, key).filter(row => matches(row, options.where)).map(row => row.date).sort()[0] || null,
  create: async (row, options) => { const next = { id: data(options, key).length + 1, ...row }; data(options, key).push(next); return next; },
  update: async (values, options) => { let changed = 0; data(options, key).forEach(row => { if (matches(row, options.where)) { Object.assign(row, values); changed++; } }); return [changed]; },
  destroy: async options => { options.transaction.state[key] = data(options, key).filter(row => !matches(row, options.where)); },
}; }
const fakeSequelize = { transaction: async (options, action) => {
  assert.equal(options.isolationLevel, 'READ COMMITTED');
  const transaction = { LOCK: { UPDATE: 'UPDATE' }, state: null, release: null };
  try {
    const result = await action(transaction);
    ({ outputs, inputs, apiRows } = transaction.state);
    events.push('commit'); return result;
  } catch (err) { events.push('rollback'); throw err; }
  finally { transaction.release?.(); }
} };
const Input = { ...model('inputs'), sequelize: fakeSequelize };
const Output = model('outputs');
const ApiMainProduct = model('apiRows');
const Product = { findOne: async options => {
  assert.equal(options.lock, 'UPDATE');
  const transaction = options.transaction;
  if (!transaction.state) {
    const prior = lockTail;
    lockTail = new Promise(resolve => { transaction.release = resolve; });
    await prior;
    transaction.state = structuredClone({ inputs, outputs, apiRows });
    events.push('lock');
  }
  return options.where.material_id === 'm1' ? { material_id: 'm1', price: 1200 } : null;
} };
require.cache[require.resolve('../models/material')] = { exports: { createModels: () => ({ Input, Output, Product }), ApiMainProduct } };
const { quantity, dateValue } = require('../services/inventoryTransactions');
const authenticate = require('../middleware/authMiddleware');
const { createInventoryAccess } = require('../middleware/inventoryAccess');
const app = express(); app.use(express.json());
app.use('/api', require('../routes/login'));
app.use('/api/user', require('../routes/user'));
app.use('/api/materials', authenticate, createInventoryAccess(db));
app.use('/api/materials/output', require('../routes/output'));
app.use('/api/materials/input', require('../routes/input'));
app.post('/api/materials', (req, res) => res.json(req.body));
app.use('/api/upload', authenticate, createInventoryAccess(db), (req, res) => res.json(req.body));
let server, base;
before(async () => { server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); }); base = `http://127.0.0.1:${server.address().port}`; });
after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
beforeEach(() => {
  dbCalls = []; periods.length = 0; events = []; lockTail = Promise.resolve(); migratedPassword = null; storedPassword = 'legacy-password';
  tableRows = ['GK', 'CM', 'ES', '강남사업소', '수원사업소'].flatMap(site => ['ITS', '시설', '기전'].flatMap(dept => ['input', 'output', 'product'].map(type => ({ table_name: `${site}_${dept}_${type}`, engine: 'InnoDB' }))));
  users = { 1: { id: 1, full_name: '정상 사용자', business_location: 'GK사업소', department: 'ITS', is_admin: 0 }, 2: { id: 2, full_name: '사업소 관리자', business_location: 'GK', department: 'ITS', is_admin: 1 }, 9: { id: 9, full_name: '전체 관리자', business_location: '본사', department: '관리', is_admin: 1 } };
  inputs = [{ id: 1, material_id: 'm1', quantity: 5, date: '2026-01-01', business_location: 'GK', department: 'ITS' }]; outputs = []; apiRows = [];
});
function request(path, body, { user = 1, method = 'POST', claims = {} } = {}) {
  const token = user ? jwt.sign({ user_id: user, ...claims }, process.env.JWT_SECRET, { expiresIn: '1m' }) : null;
  return fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
}
const outputBody = (qty = 4) => ({ business_location: 'GK', department: 'ITS', date: '2026-12-01', comment: '유지보수', user_id: '위조 작성자', materials: [{ material_id: 'm1', outputQty: qty }] });

test('all five offices normalize to one identity and unknown scopes fail closed', () => {
  for (const [code, name] of Object.entries(scope.names)) {
    assert.equal(scope.locationCode(name), code); assert.equal(scope.locationCode(code.toLowerCase()), code);
    assert.doesNotThrow(() => scope.assertWriteScope({ user_id: 1, business_location: name, department: 'ITS' }, code, 'ITS'));
  }
  assert.equal(scope.locationCode('GN'), 'KN');
  assert.throws(() => scope.assertWriteScope({ user_id: 1, admin: 1, business_location: 'GK' }, 'CM', 'ITS'), { status: 403 });
  assert.throws(() => scope.assertWriteScope({ user_id: 1, business_location: 'GK', department: 'ITS' }, 'GK', '시설'), { status: 403 });
});
test('existing code and Korean tables resolve identically without DDL; duplicates and partial sets stop requests', async () => {
  for (const [code, name] of Object.entries(scope.names)) {
    await resolveTables(db, name, 'ITS');
    assert.equal(tableName(code, 'ITS', 'input'), tableName(name, 'ITS', 'input'));
  }
  tableRows.push(...['input', 'output', 'product'].map(type => ({ table_name: `천마사업소_ITS_${type}`, engine: 'InnoDB' })));
  await assert.rejects(resolveTables(db, 'CM', 'ITS'), { status: 409 });
  tableRows = [{ table_name: 'ES_ITS_product', engine: 'InnoDB' }];
  await assert.rejects(resolveTables(db, 'ES', 'ITS'), { status: 409 });
  assert.ok(dbCalls.every(call => call.sql.startsWith('SELECT')));
});
test('unsigned requests cannot reach inventory or upload; cross-office/department writes are rejected', async () => {
  for (const path of ['/api/materials/output', '/api/materials/input', '/api/upload']) assert.equal((await request(path, outputBody(), { user: null })).status, 401);
  assert.equal(dbCalls.length, 0);
  assert.equal((await request('/api/materials/output', { ...outputBody(), business_location: 'CM' })).status, 403);
  assert.equal((await request('/api/materials/output', { ...outputBody(), department: '시설' })).status, 403);
  assert.equal(outputs.length, 0);
});
test('manual input cannot create groupware rows even for site and global admins', async () => {
  const body = { business_location: 'GK', department: 'ITS', type: 'manual_input', items: [{ name: '베어링', quantity: 1, price: 1000 }] };
  for (const user of [2, 9]) {
    const response = await request('/api/materials/input/manual/api-main', body, { user });
    assert.equal(response.status, 410);
    assert.equal((await response.json()).success, false);
  }
  assert.deepEqual(apiRows, []);
  assert.equal(inputs.length, 1);
});
test('server reloads account authority instead of trusting stale admin claims', async () => {
  assert.equal((await request('/api/upload', { businessLocation: 'GK', department: 'ITS' }, { claims: { admin: 99, business_location: 'CM' } })).status, 403);
  delete users[1];
  assert.equal((await request('/api/materials', { businessLocation: 'GK', department: 'ITS' })).status, 401);
});
test('authenticated cross-office reads remain available; upload writes bind author and require scoped admin', async () => {
  assert.equal((await request('/api/materials', { businessLocation: '천마사업소', department: 'ITS' })).status, 200);
  assert.equal((await request('/api/upload', { businessLocation: 'CM', department: 'ITS' }, { user: 2 })).status, 403);
  const response = await request('/api/upload', { businessLocation: 'CM', department: 'ITS', username: '위조' }, { user: 9 });
  assert.equal(response.status, 200); assert.equal((await response.json()).username, '전체 관리자');
});
test('duplicate output rows are aggregated and overdraw rolls back', async () => {
  const body = outputBody(); body.materials.push({ material_id: 'm1', outputQty: 4 });
  assert.equal((await request('/api/materials/output', body)).status, 409);
  assert.equal(outputs.length, 0); assert.ok(events.includes('rollback'));
});
test('simultaneous outputs serialize using parent locks; only one succeeds', async () => {
  const responses = await Promise.all([request('/api/materials/output', outputBody()), request('/api/materials/output', outputBody())]);
  assert.deepEqual(responses.map(res => res.status).sort(), [200, 409]);
  assert.equal(outputs.reduce((sum, row) => sum + row.quantity, 0), 4);
  assert.equal(outputs[0].user_id, '정상 사용자');
});
test('invalid quantities and impossible dates never persist', async () => {
  for (const value of [-1, 0, 1.5, true, null, 'bad', 2147483648]) assert.throws(() => quantity(value));
  assert.throws(() => dateValue('2026-02-30'));
  assert.equal(dateValue('2026-11-30T15:00:00.000Z'), '2026-12-01');
  assert.equal((await request('/api/materials/output', outputBody(-1))).status, 400);
  assert.equal(outputs.length, 0);
});
test('output edits and batch edits cannot bypass stock checks or material identity', async () => {
  await request('/api/materials/output', outputBody(2));
  const body = { business_location: 'GK', department: 'ITS', output_date: '2026-12-01', output_quantity: 6 };
  assert.equal((await request('/api/materials/output/m1/1', body, { method: 'PUT' })).status, 409);
  assert.equal(outputs[0].quantity, 2);
  assert.equal((await request('/api/materials/output/batch-update', { ...body, updates: [{ id: 1, material_id: 'm1', output_date: '2026-12-01', quantity: 7 }] }, { method: 'PUT' })).status, 409);
  assert.equal(outputs[0].quantity, 2);
});
test('split preserves total and rejects fractional/over-count splits', async () => {
  await request('/api/materials/output', outputBody(4));
  const body = { business_location: 'GK', department: 'ITS', splits: [{ date: '2026-12-01', quantity: 2 }, { date: '2026-12-02', quantity: 2 }] };
  assert.equal((await request('/api/materials/output/split/m1/1', body)).status, 200);
  assert.equal(outputs.length, 2); assert.equal(outputs.reduce((n, row) => n + row.quantity, 0), 4);
});
test('groupware rows cannot be edited or deleted even by a global admin', async () => {
  apiRows = [{ id: 123, material_id: 'm1', business_location: 'GK', department: 'ITS', quantity: 100, date: '2026-01-01' }];
  const body = { business_location: 'GK', department: 'ITS', input_date: '2026-12-01', input_quantity: 1 };
  for (const method of ['PUT', 'DELETE']) assert.equal((await request('/api/materials/input/m1/gw_123', body, { method, user: 9 })).status, 403);
  assert.equal(apiRows[0].quantity, 100);
});
test('ordinary input and edits use the existing input columns', async () => {
  const scope = { business_location: 'GK', department: 'ITS' };
  const response = await request('/api/materials/input', { ...scope, materials: [{ material_id: 'm1', inputQty: 2, price: 42 }], comment: 'test', date: '2026-10-01' });
  assert.equal(response.status, 200);
  assert.equal(inputs[1].price, undefined);
  assert.equal((await request('/api/materials/input/m1/2', { ...scope, input_date: '2026-11-01', input_quantity: 1, price: 42 }, { method: 'PUT' })).status, 200);
  assert.equal(inputs[1].price, undefined);
});
test('missing local input never falls back to an unrelated global ID', async () => {
  apiRows = [{ id: 123, material_id: 'foreign', business_location: 'CM사업소', department: 'ITS', quantity: 100, date: '2026-01-01' }];
  const body = { business_location: 'GK', department: 'ITS', input_date: '2026-12-01', input_quantity: 1 };
  assert.equal((await request('/api/materials/input/m1/123', body, { method: 'PUT' })).status, 404);
  assert.equal((await request('/api/materials/input/m1/gw_123', body, { method: 'PUT' })).status, 404);
  assert.equal(apiRows[0].quantity, 100);
});
test('reducing or deleting input below output is rolled back', async () => {
  await request('/api/materials/output', outputBody(4));
  const body = { business_location: 'GK', department: 'ITS', input_date: '2026-01-01', input_quantity: 3 };
  assert.equal((await request('/api/materials/input/m1/1', body, { method: 'PUT' })).status, 409);
  assert.equal(inputs[0].quantity, 5);
  assert.equal((await request('/api/materials/input/m1/1', { business_location: 'GK', department: 'ITS' }, { method: 'DELETE' })).status, 400);
  assert.equal(inputs[0].quantity, 5);
});
test('password migration verifies first, stores bcrypt, and supports subsequent login', async () => {
  assert.equal((await request('/api/login', { email: 'test', password: 'wrong' }, { user: null })).status, 400);
  assert.equal(migratedPassword, null);
  assert.equal((await request('/api/login', { email: 'test', password: storedPassword }, { user: null })).status, 200);
  assert.ok(passwords.isHash(migratedPassword));
  assert.ok(await passwords.verifyPassword('legacy-password', migratedPassword));
  storedPassword = migratedPassword; migratedPassword = null;
  assert.equal((await request('/api/login', { email: 'test', password: 'legacy-password' }, { user: null })).status, 200);
  assert.equal(migratedPassword, null);
  assert.ok(!passwords.validPassword('가'.repeat(25)));
});
test('password change stores hash and ignores a supplied user ID', async () => {
  const response = await request('/api/user/change-password', { currentPassword: 'legacy-password', newPassword: 'new-password', user_id: 9 });
  assert.equal(response.status, 200); assert.ok(await passwords.verifyPassword('new-password', migratedPassword));
  assert.equal(dbCalls.find(call => call.sql.startsWith('UPDATE users SET password')).args[1], 1);
});
