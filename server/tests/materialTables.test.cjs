const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canonicalTableNames, tableName, resolveTables, withNewMaterialTables } = require('../services/materialTables');
const { names } = require('../services/businessLocation');

function fake(existing = [], releaseFails = false) {
  const calls = [];
  const connection = {
    query: async (sql, args) => {
      calls.push([sql, args]);
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (sql.includes('RELEASE_LOCK') && releaseFails) throw Error('connection failed');
      if (sql.includes('information_schema')) return [existing.map(table_name => ({ table_name }))];
      return [[]];
    },
    release: () => calls.push(['release']),
    destroy: () => calls.push(['destroy']),
  };
  return { calls, connection, getConnection: async () => connection };
}

test('all office codes and full names produce the same canonical creation names', () => {
  for (const [code, name] of Object.entries(names)) {
    for (const department of ['ITS', '시설', '기전']) {
      assert.deepEqual(canonicalTableNames(code, department), canonicalTableNames(name, department));
      assert.equal(canonicalTableNames(code.toLowerCase(), department).input, `${name}_${department}_input`);
    }
  }
  assert.throws(() => canonicalTableNames('bad', 'ITS'));
});

test('legacy names remain usable but are never used to create new tables', async () => {
  const db = { query: async () => [['input','output','product'].map(type => ({ table_name:`cm_기전_${type}`,engine:'InnoDB' }))] };
  await resolveTables(db, 'CM', '기전');
  assert.equal(tableName('천마사업소', '기전', 'input'), 'cm_기전_input');
  assert.equal(canonicalTableNames('CM', '기전').input, '천마사업소_기전_input');
});

test('any old alias or canonical table blocks creation even if empty or incomplete', async () => {
  for (const existing of ['cm_기전_input','CM_기전_PRODUCT','천마사업소_기전_output']) {
    const db = fake([existing]); let created = false;
    await assert.rejects(withNewMaterialTables(db, '천마사업소','기전',async () => { created = true; }), {status:409});
    assert.equal(created,false);
    assert.equal(db.calls.at(-1)[0],'release');
  }
});

test('aliases share the creation lock and new names ignore prior resolution cache', async () => {
  const a=fake(), b=fake();
  await withNewMaterialTables(a,'CM','기전', async names => assert.equal(names.input,'천마사업소_기전_input'));
  await withNewMaterialTables(b,'천마사업소','기전',async () => {});
  assert.deepEqual(a.calls[0][1],b.calls[0][1]);
});

test('lock release failure never hides creation errors or changes a successful result', async () => {
  const a=fake([],true);
  await assert.rejects(withNewMaterialTables(a,'GK','시설',async () => { throw Error('original failure'); }), /original failure/);
  assert.equal(a.calls.at(-1)[0],'destroy');
  const b=fake([],true);
  assert.equal(await withNewMaterialTables(b,'GK','시설',async () => 7),7);
});
