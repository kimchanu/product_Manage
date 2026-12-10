const test = require('node:test');
const assert = require('node:assert/strict');
const {expectedTables,verifyTables} = require('../scripts/migrateGkElectromechanicalNames.cjs');

function fixture() {
  return {tables:{
    'gk_기전_product':[{id:1,material_id:'m1',name:'old ',specification:'10W',price:20}],
    api_main_product:[{id:2,name:'unchanged',quantity:3}],
    'gk_기전_input':[{id:1,quantity:10}],
    'gk_기전_output':[{id:1,quantity:2}]
  }};
}
const changes=[{table:'gk_기전_product',id:1,fields:{name:{before:'old ',after:'new'},specification:{before:'10W',after:'10W, detail'}}}];

test('only approved names and specifications differ; quantities are preserved',()=>{
  const before=fixture();
  const after=expectedTables(before,changes);
  assert.equal(after['gk_기전_product'][0].name,'new');
  assert.equal(after['gk_기전_product'][0].price,20);
  assert.deepEqual(after['gk_기전_input'],before.tables['gk_기전_input']);
  assert.deepEqual(after['gk_기전_output'],before.tables['gk_기전_output']);
  assert.deepEqual(after.api_main_product,before.tables.api_main_product);
  assert.equal(before.tables['gk_기전_product'][0].name,'old ');
});
test('rollback restores exact original whitespace and specifications',()=>{
  const before=fixture();
  const after=expectedTables(before,changes);
  verifyTables(expectedTables({tables:after},changes,true),before.tables);
});
test('stale values and subsequent name edits block apply and rollback',()=>{
  const before=fixture();
  before.tables['gk_기전_product'][0].name='old';
  assert.throws(()=>expectedTables(before,changes),/Field drift/);
  const after=expectedTables(fixture(),changes);
  after['gk_기전_product'][0].name='later edit';
  assert.throws(()=>expectedTables({tables:after},changes,true),/Field drift/);
});
test('full-table verification catches quantity, price, added and missing rows',()=>{
  const expected=fixture().tables;
  for(const mutate of [
    t=>{t['gk_기전_input'][0].quantity++;},
    t=>{t['gk_기전_product'][0].price++;},
    t=>{t.api_main_product.push({id:3});},
    t=>{t['gk_기전_output']=[];}
  ]) {
    const actual=structuredClone(expected);mutate(actual);
    assert.throws(()=>verifyTables(actual,expected));
  }
});
