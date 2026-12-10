const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '../..');
const TABLES = ['gk_기전_product', 'api_main_product', 'gk_기전_input', 'gk_기전_output'];
const PRODUCT_TABLES = TABLES.slice(0, 2);
const SOURCE = 'C:/Users/user/Desktop/기-완, 소-완, 전-완, 기타-완.xlsx';
const SOURCE_HASH = '43c375851fd3b8ef8f9301d213834c5d990c035b0a0be392b58690299bbec359';
const ANALYSIS = path.join(ROOT, 'tmp/gk-electromechanical-review/analysis.json');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2);
const canonical = value => JSON.stringify(value, Object.keys(value).sort());
const plain = value => JSON.parse(JSON.stringify(value));
const ident = value => {
  assert(/^[\p{L}\p{N}_]+$/u.test(value), 'Invalid SQL identifier');
  return `\`${value}\``;
};
function durable(file, value) {
  const fd = fs.openSync(file, 'wx');
  try { fs.writeFileSync(fd, value); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function sameRow(actual, expected, description) {
  assert.equal(canonical(actual), canonical(expected), description);
}
function buildChanges(analysis, snapshot) {
  assert.equal(analysis.summary.source_sha256, SOURCE_HASH);
  const changes = [];
  const seen = new Set();
  for (const row of analysis.rows) {
    if (!['품명 변경 후보', '동일 품명'].includes(row.status)) continue;
    const changeName = row.status === '품명 변경 후보';
    const changeSpec = row.source_differences.includes('specification');
    if (!changeName && !changeSpec) continue;
    const d = row.db;
    assert(d && PRODUCT_TABLES.includes(d.table));
    assert(d.table === 'gk_기전_product' || (['GK', 'GK사업소'].includes(d.business_location) && d.department === '기전'));
    const current = snapshot.tables[d.table].find(r => r.id === d.pk);
    assert(current, `Missing target ${d.table}/${d.pk}`);
    const baseline = Object.fromEntries(Object.keys(current).map(k => [k, d[k]]));
    sameRow(current, baseline, `Preflight drift ${d.table}/${d.pk}`);
    const fields = {};
    if (changeName) fields.name = {before: current.name, after: row.after.name};
    if (changeSpec) fields.specification = {before: current.specification, after: row.after.specification};
    for (const [key, value] of Object.entries(fields)) {
      assert(['name', 'specification'].includes(key));
      assert.equal(typeof value.after, 'string');
      assert(value.after.trim() && [...value.after].length <= 100);
      assert.notEqual(value.before, value.after);
    }
    const key = `${d.table}/${d.pk}`;
    assert(!seen.has(key), `Duplicate target ${key}`);
    seen.add(key);
    changes.push({table: d.table, id: d.pk, no: row.no, sourceRow: row.target_row,
      identity: Object.fromEntries(['material_id','material_code','business_location','department'].map(k => [k,current[k]])),
      fields});
  }
  assert.equal(changes.length, 1641);
  assert.equal(changes.filter(c => c.fields.name).length, 1638);
  assert.equal(changes.filter(c => c.fields.specification).length, 692);
  return changes.sort((a,b) => TABLES.indexOf(a.table)-TABLES.indexOf(b.table) || a.id-b.id);
}
function expectedTables(snapshot, changes, reverse = false) {
  const result = plain(snapshot.tables);
  for (const c of changes) {
    const row = result[c.table].find(r => r.id === c.id);
    assert(row);
    for (const [key, value] of Object.entries(c.fields)) {
      assert.equal(row[key], reverse ? value.after : value.before, `Field drift ${c.table}/${c.id}/${key}`);
      row[key] = reverse ? value.before : value.after;
    }
  }
  return result;
}
function verifyTables(actual, expected) {
  for (const table of TABLES) {
    const x = [...actual[table]].sort((a,b) => a.id-b.id);
    const y = [...expected[table]].sort((a,b) => a.id-b.id);
    assert.equal(x.length, y.length, `Row count changed ${table}`);
    x.forEach((r,i) => sameRow(r, y[i], `Unexpected change ${table}/${r.id}`));
  }
}
function loadBatch(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
  for (const [file, checksum] of Object.entries(manifest.files)) {
    assert.equal(hash(fs.readFileSync(path.join(dir,file))), checksum, `Checksum mismatch: ${file}`);
  }
  return {manifest, backup:JSON.parse(fs.readFileSync(path.join(dir,'backup.json'),'utf8')),
    changes:JSON.parse(fs.readFileSync(path.join(dir,'changes.json'),'utf8'))};
}
async function withConnection(task) {
  const db = require('../db2');
  let connection;
  try {
    connection = await db.connectionManager.getConnection();
    const q = (sql, params = []) => new Promise((resolve,reject) => connection.query(sql,params,(e,r)=>e?reject(e):resolve(r)));
    return await task(q);
  } finally {
    if (connection) {
      await new Promise(resolve => connection.query('ROLLBACK', () => resolve()));
      await db.connectionManager.releaseConnection(connection);
    }
    await db.close();
  }
}
async function metadata(q) {
  const params=TABLES.map(()=>'?').join(',');
  const engines=await q(`SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${params})`,TABLES);
  assert.equal(engines.length,4);
  assert(engines.every(r=>r.ENGINE==='InnoDB'), 'Nontransactional table');
  const triggers=await q(`SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND EVENT_OBJECT_TABLE IN (${params})`,TABLES);
  assert.equal(triggers.length,0,'Triggers require separate review');
  const fks=await q(`SELECT TABLE_NAME,COLUMN_NAME,REFERENCED_TABLE_NAME,REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL AND ((TABLE_NAME IN (?,?) AND COLUMN_NAME IN ('name','specification')) OR (REFERENCED_TABLE_NAME IN (?,?) AND REFERENCED_COLUMN_NAME IN ('name','specification')))`,[...PRODUCT_TABLES,...PRODUCT_TABLES]);
  assert.equal(fks.length,0,'Name/specification foreign key requires review');
  const schemas={},columns={};
  for(const table of TABLES) {
    schemas[table]=(await q(`SHOW CREATE TABLE ${ident(table)}`))[0]['Create Table'];
    columns[table]=await q(`SHOW COLUMNS FROM ${ident(table)}`);
    assert.equal(columns[table].find(c=>c.Key==='PRI')?.Field,'id');
  }
  return {engines,schemas,columns};
}
async function readTables(q, locks=false, map={}) {
  const result={};
  for(const table of TABLES) result[table]=plain(await q(`SELECT * FROM ${ident(map[table]||table)} ORDER BY id${locks?' FOR UPDATE':''}`));
  return result;
}
async function updateRows(q, changes, reverse=false, map={}) {
  for(const c of changes) {
    const keys=Object.keys(c.fields);
    assert(keys.length && keys.every(k=>['name','specification'].includes(k)));
    const values=keys.map(k=>c.fields[k][reverse?'before':'after']);
    const result=await q(`UPDATE ${ident(map[c.table]||c.table)} SET ${keys.map(k=>`${ident(k)}=?`).join(',')} WHERE id=?`,[...values,c.id]);
    assert.equal(result.affectedRows,1,`Unexpected update count ${c.table}/${c.id}`);
  }
}
async function prepare() {
  assert.equal(hash(fs.readFileSync(SOURCE)),SOURCE_HASH,'Source workbook changed');
  const analysis=JSON.parse(fs.readFileSync(ANALYSIS,'utf8'));
  return withConnection(async q=>{
    const meta=await metadata(q);
    await q('SET TRANSACTION READ ONLY');
    await q('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    const tables=await readTables(q);
    await q('ROLLBACK');
    const backup={capturedAt:new Date().toISOString(),...meta,tables};
    const changes=buildChanges(analysis,backup);
    const dir=path.join(ROOT,'output/db-migrations',`gk-me-names-${Date.now()}`);
    fs.mkdirSync(dir,{recursive:true});
    const backupText=json(backup),changesText=json(changes);
    durable(path.join(dir,'backup.json'),backupText);
    durable(path.join(dir,'changes.json'),changesText);
    durable(path.join(dir,'manifest.json'),json({version:1,createdAt:backup.capturedAt,sourceFile:SOURCE,sourceSha256:SOURCE_HASH,
      analysisSha256:hash(fs.readFileSync(ANALYSIS)),files:{'backup.json':hash(backupText),'changes.json':hash(changesText)},
      rowCount:changes.length,nameCount:1638,specificationCount:692,allowedColumns:['name','specification']}));
    console.log(json({prepared:true,batch:dir,counts:Object.fromEntries(TABLES.map(t=>[t,tables[t].length])),targetRows:changes.length}));
  });
}
async function rehearse(dir) {
  const {backup,changes,manifest}=loadBatch(dir);
  return withConnection(async q=>{
    const map=Object.fromEntries(TABLES.map((t,i)=>[t,`tmp_gk_me_review_${i}`]));
    for(const table of TABLES) {
      await q(`CREATE TEMPORARY TABLE ${ident(map[table])} LIKE ${ident(table)}`);
      const columns=backup.columns[table];
      const keys=columns.map(c=>c.Field);
      const records=backup.tables[table];
      for(let i=0;i<records.length;i+=100) {
        const chunk=records.slice(i,i+100);
        const values=chunk.flatMap(r=>columns.map(c=>r[c.Field]!==null && /^(datetime|timestamp|date)/.test(c.Type)?new Date(r[c.Field]):r[c.Field]));
        await q(`INSERT INTO ${ident(map[table])} (${keys.map(ident).join(',')}) VALUES ${chunk.map(()=>`(${keys.map(()=>'?').join(',')})`).join(',')}`,values);
      }
    }
    verifyTables(await readTables(q,false,map),backup.tables);
    const expected=expectedTables(backup,changes);
    await q('START TRANSACTION');
    await updateRows(q,changes,false,map);
    verifyTables(await readTables(q,false,map),expected);
    await q('ROLLBACK');
    verifyTables(await readTables(q,false,map),backup.tables);
    await q('START TRANSACTION');
    await updateRows(q,changes,false,map);
    await q('COMMIT');
    verifyTables(await readTables(q,false,map),expected);
    await q('START TRANSACTION');
    await updateRows(q,changes,true,map);
    await q('COMMIT');
    verifyTables(await readTables(q,false,map),backup.tables);
    const result={passed:true,at:new Date().toISOString(),files:manifest.files,backupRestore:true,transactionRollback:true,postCommitCompensation:true,unrelatedFieldsUnchanged:true};
    durable(path.join(dir,'rehearsal.json'),json(result));
    console.log(json(result));
  });
}
async function apply(dir, reverse=false) {
  const {backup,changes,manifest}=loadBatch(dir);
  const resultFile=path.join(dir,reverse?'rollback-result.json':'apply-result.json');
  assert(!fs.existsSync(resultFile),'This operation has already completed');
  if(!reverse) {
    const rehearsal=JSON.parse(fs.readFileSync(path.join(dir,'rehearsal.json'),'utf8'));
    assert(rehearsal.passed);
    assert.deepEqual(rehearsal.files,manifest.files);
    assert.equal(hash(fs.readFileSync(SOURCE)),SOURCE_HASH,'Source workbook changed');
  } else {
    assert(JSON.parse(fs.readFileSync(path.join(dir,'apply-result.json'),'utf8')).committed);
  }
  return withConnection(async q=>{
    const meta=await metadata(q);
    for(const table of TABLES) {
      assert.deepEqual(meta.columns[table],backup.columns[table],`Schema changed ${table}`);
    }
    await q('SET SESSION innodb_lock_wait_timeout=15');
    await q('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await q('START TRANSACTION');
    let commitAttempted=false;
    try {
      const before=await readTables(q,true);
      for(const c of changes) {
        const row=before[c.table].find(r=>r.id===c.id);
        assert(row,`Missing target ${c.table}/${c.id}`);
        for(const [key,value] of Object.entries(c.identity)) assert.equal(row[key],value,`Identity drift ${c.table}/${c.id}/${key}`);
        if(!reverse) sameRow(row,backup.tables[c.table].find(r=>r.id===c.id),`Target changed since backup ${c.table}/${c.id}`);
        for(const [key,value] of Object.entries(c.fields)) assert.equal(row[key],value[reverse?'after':'before'],`Current value conflict ${c.table}/${c.id}/${key}`);
      }
      const expected=expectedTables({tables:before},changes,reverse);
      const checkpoint=json({capturedAt:new Date().toISOString(),...meta,tables:before});
      const prefix=reverse?'rollback':'apply';
      durable(path.join(dir,`${prefix}-prewrite-backup.json`),checkpoint);
      durable(path.join(dir,`${prefix}-intent.json`),json({at:new Date().toISOString(),backupSha256:hash(checkpoint),changesSha256:manifest.files['changes.json'],reverse}));
      await updateRows(q,changes,reverse);
      verifyTables(await readTables(q,true),expected);
      commitAttempted=true;
      await q('COMMIT');
      const result={committed:true,reverse,at:new Date().toISOString(),targetRows:changes.length,nameCount:1638,specificationCount:692,
        fullRowVerificationPassed:true,inputOutputTablesUnchanged:true,otherProductFieldsUnchanged:true,backupSha256:hash(checkpoint)};
      durable(resultFile,json(result));
      console.log(json(result));
    } catch(error) {
      await q('ROLLBACK').catch(()=>{});
      console.error(json({completed:false,commitAttempted,action:commitAttempted?'Check status before any retry':'Transaction rolled back; do not retry automatically'}));
      throw error;
    }
  });
}
async function status(dir) {
  const {changes}=loadBatch(dir);
  return withConnection(async q=>{
    await q('SET TRANSACTION READ ONLY');
    await q('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    const current=await readTables(q);
    await q('ROLLBACK');
    const counts={before:0,after:0,conflict:0};
    for(const c of changes) {
      const r=current[c.table].find(r=>r.id===c.id);
      const identity=r && Object.entries(c.identity).every(([k,v])=>r[k]===v);
      const isBefore=identity && Object.entries(c.fields).every(([k,v])=>r[k]===v.before);
      const isAfter=identity && Object.entries(c.fields).every(([k,v])=>r[k]===v.after);
      counts[isAfter?'after':isBefore?'before':'conflict']++;
    }
    const result={at:new Date().toISOString(),counts,total:changes.length};
    if(fs.existsSync(path.join(dir,'apply-prewrite-backup.json'))) {
      const checkpointText=fs.readFileSync(path.join(dir,'apply-prewrite-backup.json'));
      const intent=JSON.parse(fs.readFileSync(path.join(dir,'apply-intent.json'),'utf8'));
      assert.equal(hash(checkpointText),intent.backupSha256);
      const checkpoint=JSON.parse(checkpointText);
      const expected=expectedTables(checkpoint,changes);
      try {verifyTables(current,expected);result.fullTablesMatchExpected=true;}
      catch {result.fullTablesMatchExpected=false;}
    }
    durable(path.join(dir,`status-${Date.now()}.json`),json(result));
    console.log(json(result));
  });
}
async function main() {
  const [mode,batch]=process.argv.slice(2);
  assert(['prepare','rehearse','apply','status','rollback'].includes(mode),'Use prepare | rehearse | apply | status | rollback [absolute batch directory]');
  if(mode==='prepare') return prepare();
  assert(batch && path.isAbsolute(batch),'An absolute batch directory is required');
  if(mode==='rehearse') return rehearse(batch);
  if(mode==='apply') return apply(batch);
  if(mode==='rollback') return apply(batch,true);
  return status(batch);
}
module.exports={buildChanges,expectedTables,verifyTables};
if(require.main===module) main().catch(error=>{console.error(error.code || error.name,error.message);process.exitCode=1;});
