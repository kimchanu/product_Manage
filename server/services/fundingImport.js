const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const ExcelJS = require('exceljs');

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const yearValue = value => {
  if (!/^\d{4}$/.test(String(value)) || Number(value) < 2000 || Number(value) > 2100) fail(400, '연도를 확인해 주세요.');
  return Number(value);
};
const cellValue = cell => {
  const value = cell.value;
  if (value && typeof value === 'object') {
    if ('formula' in value || 'sharedFormula' in value) return value.result;
    if (value.richText) return value.richText.map(part => part.text).join('');
    if (value.error) return undefined;
    if (value.text) return value.text;
  }
  return value;
};
const text = cell => String(cellValue(cell) ?? '').trim();
function amount(cell) {
  const value = cellValue(cell);
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Number(String(value).replace(/[,\s₩원]/g, ''));
  return Number.isFinite(number) && Number.isSafeInteger(number) ? number : NaN;
}
function category(raw, description) {
  if (/고장수리/.test(raw)) return 'ITS시설물 고장수리비';
  if (/검교정/.test(raw + description)) return '계측장비 검교정비';
  if (/잡자재/.test(raw)) return '잡자재비';
  if (/응용.*(소프트|Software)/i.test(description)) return '응용소프트웨어 유지관리비';
  if (/서버.*(하드웨어|Hardware|DB)/i.test(description)) return '서버·DB 유지관리비';
  if (/백신|보안패치/.test(description)) return '서버 백신·보안패치';
  if (/방화벽/.test(description)) return '방화벽 라이선스';
  if (/CAD/i.test(description)) return 'CAD 라이선스';
  return raw || '미분류';
}
async function parseWorkbook(buffer, filename, source, year) {
  const match = /^소요자금청구서\((\d{1,2})월\s*([^)]*)\)\.xlsx$/i.exec(filename);
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 12) fail(422, '파일명에서 월을 확인할 수 없습니다.');
  if (match[2].trim() !== source.department) fail(422, '파일명의 부서가 설정된 부서와 다릅니다.');
  const month = Number(match[1]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const rows = [], warnings = [];
  let recognized = 0;
  for (const sheet of workbook.worksheets) {
    if (!sheet.actualRowCount) continue;
    if (sheet.rowCount > 5000 || sheet.columnCount > 100) fail(422, '청구서 크기가 허용 범위를 초과했습니다.');
    let header = 0;
    for (let r = 1; r <= Math.min(20, sheet.rowCount); r++) {
      if (text(sheet.getCell(r, 3)).replace(/\s/g, '') === '소요내역' && text(sheet.getCell(r, 4)) === '거래처') { header = r; break; }
    }
    if (!header) { warnings.push(`${filename} · ${sheet.name}: 청구서가 아닌 시트 제외`); continue; }
    if (text(sheet.getCell(header + 1, 5)) !== '공급가액' || text(sheet.getCell(header + 1, 6)) !== '부가세') fail(422, '금액 열 구성이 표준 청구서와 다릅니다.');
    recognized++;
    const titleMonth = /(\d{1,2})\s*\)\s*월/.exec(text(sheet.getCell('B1')));
    if (titleMonth && Number(titleMonth[1]) !== month) warnings.push(`${filename}: 내부 제목 ${titleMonth[1]}월, 파일명 ${month}월로 반영`);
    let totalRow = null;
    const sheetRows = [];
    for (let r = header + 2; r <= sheet.rowCount; r++) {
      const c = n => sheet.getCell(r, n);
      const rawCategory = text(c(2));
      if (/^(계|합계|총계)$/.test(rawCategory.replace(/\s/g, ''))) { totalRow = r; break; }
      const description = text(c(3)), vendor = text(c(4));
      if (!description && !vendor && !rawCategory && [5, 6, 7].every(col => amount(c(col)) === null || amount(c(col)) === 0)) continue;
      if (!description || !vendor) fail(422, `${sheet.name} ${r}행: 내역 또는 거래처가 없습니다.`);
      const department = text(c(1));
      if (department && department !== source.department) fail(422, `${sheet.name} ${r}행: 파트명이 다릅니다.`);
      const supply = amount(c(5)), vat = amount(c(6)), total = amount(c(7));
      if ([supply, vat, total].some(value => value === null || !Number.isFinite(value))) fail(422, `${sheet.name} ${r}행: 금액 또는 수식 계산값을 확인해 주세요.`);
      if (supply + vat !== total) fail(422, `${sheet.name} ${r}행: 공급가액·부가세와 합계가 일치하지 않습니다.`);
      const date = cellValue(c(8));
      sheetRows.push({ id: `${filename}:${sheet.name}:${r}`, filename, sheet: sheet.name, row: r, year, month,
        department: source.department, rawCategory, category: category(rawCategory, description), description, vendor,
        claimNumber: /(?:ITS\s*\d{2}-\d+|GK사업소-\d{4}-\d+)/.exec(description)?.[0] || '',
        supply, vat, total, completionDate: date instanceof Date ? date.toISOString().slice(0, 10) : String(date ?? ''), note: text(c(9)) });
    }
    if (!totalRow) fail(422, `${sheet.name}: 합계 행이 없습니다.`);
    for (const [col, key] of [[5, 'supply'], [6, 'vat'], [7, 'total']]) {
      const expected = amount(sheet.getCell(totalRow, col));
      if (expected === null || !Number.isFinite(expected) || expected !== sheetRows.reduce((sum, row) => sum + row[key], 0)) fail(422, `${sheet.name}: 상세 내역과 ${key} 합계가 다릅니다.`);
    }
    rows.push(...sheetRows);
  }
  if (!recognized) fail(422, '인식 가능한 소요자금청구서 시트가 없습니다.');
  return { month, rows, warnings };
}

async function scanFolder(source, inputYear) {
  const year = yearValue(inputYear);
  const directory = path.join(source.basePath, `${year}년`);
  let entries;
  try { entries = await fs.readdir(directory, { withFileTypes: true }); }
  catch (error) { fail(error.code === 'ENOENT' ? 404 : 503, error.code === 'ENOENT' ? `${year}년 폴더가 없습니다.` : '공유폴더에 접근할 수 없습니다. 서버의 네트워크·읽기 권한을 확인해 주세요.'); }
  const files = [], rows = [], warnings = [], errors = [];
  const candidates = entries.filter(entry => entry.isFile() && !entry.name.startsWith('~$') && /^소요자금청구서.*\.xlsx$/i.test(entry.name)).sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
  if (candidates.length > 200) fail(422, '연도 폴더의 청구서가 200개를 초과합니다.');
  for (const entry of candidates) {
    try {
      const filePath = path.join(directory, entry.name);
      const stat = await fs.stat(filePath);
      if (stat.size > 20 * 1024 * 1024) fail(422, '파일 크기가 20MB를 초과합니다.');
      const buffer = await fs.readFile(filePath);
      const result = await parseWorkbook(buffer, entry.name, source, year);
      const hash = crypto.createHash('sha256').update(buffer).digest('hex');
      if (files.some(file => file.month === result.month)) errors.push(`${result.month}월 파일이 중복됩니다. 원본 폴더에서 최종본을 구분해 주세요.`);
      files.push({ name: entry.name, month: result.month, hash, count: result.rows.length, modifiedAt: stat.mtime.toISOString() });
      rows.push(...result.rows); warnings.push(...result.warnings);
    } catch (error) { errors.push(`${entry.name}: ${error.status ? error.message : '파일을 읽지 못했습니다. 잠금·파일 형식을 확인해 주세요.'}`); }
  }
  if (!candidates.length) errors.push('가져올 소요자금청구서가 없습니다.');
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify(files.map(({ name, hash }) => [name, hash]))).digest('hex');
  return { sourceId: source.id, year, files, rows, warnings, errors, fingerprint, scannedAt: new Date().toISOString(), canImport: errors.length === 0 };
}
module.exports = { fail, yearValue, category, parseWorkbook, scanFolder };
