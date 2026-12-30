const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');

let failed, writes;
const products = [1000, 1500, 0].map((price, index) => ({ price, material_id: 'm' + index, get: () => '기타' }));
const date = new Date(2026, 1, 8);
const Input = {
  findOne: async ({ where, lock }) => {
    assert.equal(lock, 'UPDATE');
    assert.equal(where.quantity[Op.gt], 0);
    return where.material_id.includes('m1') ? { id: 5 } : null;
  },
  findAll: async ({ where }) => {
    if (failed) throw Object.assign(new Error('missing table'), { original: { code: 'ER_NO_SUCH_TABLE' } });
    const filter = where.date;
    const [start, end] = filter[Op.between] || [filter[Op.gte], filter[Op.lte]];
    if (date < start || date > end) return [];
    return products.map(product => ({ product, date, material_id: product.material_id, quantity: 2 }));
  },
};
const Product = {
  findAll: async ({ where, lock }) => {
    if (!where) return products;
    assert.equal(lock, 'UPDATE');
    return products.filter(row => where.material_id.includes(row.material_id));
  },
  update: async values => writes.push(values),
  sequelize: { transaction: async fn => fn({ LOCK: { UPDATE: 'UPDATE' } }) },
};
const ApiMainProduct = { findAll: async () => [], findOne: async ({ where }) => where.material_id.includes('gw') ? { id: 1 } : null, update: async values => writes.push(values) };
const createModels = () => ({ Input, Product, Output: { findAll: async () => [] } });
require.cache[require.resolve('../models/material')] = { exports: { createModels, ApiMainProduct } };
require.cache[require.resolve('../db2')] = { exports: {} };
const statement = require('../routes/statement');
const annual = require('../routes/yearlyStatement');
const statistics = require('../routes/inputStatistics');
const { updateMaterialField } = require('../services/materialService');
beforeEach(() => { failed = false; writes = []; });

async function read(router, path = '/', month = 2) {
  const handler = router.stack.find(layer => layer.route.path === path).route.stack[0].handle;
  const body = { year: 2026, month, department: 'ITS', businessLocation: 'GK', categories: ['기타', '합 계'], includeAllInputs: true };
  const res = { code: 200, status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
  await handler({ body }, res);
  return res;
}

test('reports and trend use the existing product prices including zero', async () => {
  const monthly = await read(statement);
  assert.equal(monthly.data.yearTotalInputAmount, 5000);
  assert.equal((await read(statement, '/', 3)).data.byCategory['합 계'].prevStock, 5000);
  assert.equal((await read(annual)).data.monthlyData[3]['합 계'].remaining, 5000);
  assert.equal(monthly.data.byCategory['합 계'].input, 5000);
  assert.equal((await read(statement, '/all-part-monthly')).data.departmentYearTotalInputAmount.ITS, 5000);
  assert.equal((await read(statement, '/yearly-trend')).data[1].byDept.ITS.input, 5000);
  assert.equal((await read(annual)).data.yearlyTotals['합 계'].input, 5000);
  const stats = (await read(statistics)).data;
  assert.equal(stats.monthlyInputAmount, 5000);
  assert.equal(stats.allInputs.reduce((sum, item) => sum + item.amount, 0), 5000);
});
test('missing data fails the report, a valid empty month returns zero', async () => {
  assert.equal((await read(statement, '/', 1)).data.yearTotalInputAmount, 0);
  failed = true;
  for (const [router, path] of [[statement], [statement, '/all-part-monthly'], [statement, '/yearly-trend'], [annual], [statistics]]) {
    const result = await read(router, path);
    assert.equal(result.code, 500);
    assert.equal(result.data.yearTotalInputAmount, undefined);
  }
});
test('a mixed selection cannot partially update prices or groupware fields', async () => {
  await assert.rejects(updateMaterialField(['m0','gw'], 'price', 12, 'GK', 'ITS'), { status: 403 });
  assert.deepEqual(writes, []);
  await updateMaterialField(['gw'], 'location', 'A', 'GK', 'ITS');
  assert.deepEqual(writes, [{ location: 'A' }, { location: 'A' }]);
});
test('a receipt blocks repricing the whole selection without any new columns', async () => {
  await assert.rejects(updateMaterialField(['m0', 'm1'], 'price', 1800, 'GK', 'ITS'), { status: 409 });
  assert.deepEqual(writes, []);
  await updateMaterialField(['m0'], 'price', 1800, 'GK', 'ITS');
  assert.deepEqual(writes, [{ price: 1800 }]);
});
test('unchanged unit prices do not block a batch', async () => {
  await updateMaterialField(['m1'], 'price', '1500', 'GK', 'ITS');
  assert.equal(writes.length, 1);
});
