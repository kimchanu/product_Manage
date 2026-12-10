import * as XLSX from 'xlsx';
import { v4 as uuidv4 } from 'uuid';

export const INPUT_COLUMNS = Array.from({ length: 12 }, (_, i) => 13 + i * 2);
export const OUTPUT_COLUMNS = Array.from({ length: 12 }, (_, i) => 42 + i * 2);
const text = value => String(value ?? '').trim();
const compact = value => text(value).replace(/\s+/g, '');
const isHeader = row => compact(row?.[1]) === '자재코드';
const isTotal = value => /^(합계|소계|총계|총합계)$/.test(compact(value));

export function importNumber(value, row, label) {
  if (value == null || text(value) === '' || text(value) === '-') return 0;
  const raw = text(value);
  if (!['string', 'number'].includes(typeof value) ||
      !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)) {
    throw new Error(`${row}행 ${label}: 숫자를 확인해주세요. (${raw})`);
  }
  const number = Number(raw.replace(/,/g, ''));
  if (!Number.isSafeInteger(number) || number > 2147483647) {
    throw new Error(`${row}행 ${label}: 현재 등록 형식은 0~2,147,483,647의 정수만 지원합니다.`);
  }
  return number;
}

export function formatRows(rows) {
  const header = rows.findIndex(isHeader);
  if (header < 0) throw new Error('자재코드 헤더를 찾을 수 없습니다. 자재 원시데이터 양식을 확인해주세요.');
  if (compact(rows[header]?.[6]) !== '품명') {
    throw new Error('자재 원시데이터의 열 위치가 다릅니다. B열 자재코드와 G열 품명을 확인해주세요.');
  }
  const result = [];
  rows.forEach((row, index) => {
    if (index <= header || isHeader(row)) return;
    const code = text(row?.[1]);
    const name = text(row?.[6]);
    if (!code && !name) return;
    if ((isTotal(code) && (!name || isTotal(name))) || (!code && isTotal(name))) return;
    if (!name) throw new Error(`${index + 1}행: 품명이 비어 있습니다.`);
    const number = (column, label) => importNumber(row[column], index + 1, label);
    result.push({
      id: uuidv4(), 자재코드: code, 위치: text(row[2]), 대분류: text(row[3]),
      중분류: text(row[4]), 소분류: text(row[5]), 품명: name, 규격: text(row[7]),
      제조사: text(row[8]), 거래처: text(row[9]), 단위: text(row[10]),
      단가: number(11, '단가'), 적정수량: number(72, '적정수량'),
      inputCarryover: number(12, '이월 입고'), outputCarryover: number(41, '이월 출고'),
      monthlyInputs: INPUT_COLUMNS.map((column, month) => number(column, `${month + 1}월 입고`)),
      monthlyOutputs: OUTPUT_COLUMNS.map((column, month) => number(column, `${month + 1}월 출고`)),
    });
  });
  if (!result.length) throw new Error('업로드할 자재 데이터가 없습니다.');
  return result;
}

export function extractDetectedYear(rows, fileName) {
  const fileMatch = fileName.match(/(?:^|[^\d])(20\d{2})(?=년|[^\d]|$|(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:[^\d]|$))/);
  if (fileMatch) return Number(fileMatch[1]);
  const header = rows.findIndex(isHeader);
  const title = rows.slice(0, Math.max(0, header)).flat().join(' ');
  const match = title.match(/(20\d{2})\s*년/);
  return match ? Number(match[1]) : null;
}

export function readWorkbookRows(workbook) {
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  if (!worksheet) throw new Error('엑셀 시트를 찾을 수 없습니다.');
  const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
  const rows = XLSX.utils.sheet_to_json(worksheet, {
    header: 1, defval: '', raw: true,
    range: { s: { r: 0, c: 0 }, e: { r: range.e.r, c: Math.min(range.e.c, 74) } },
  });
  // Missing formula caches must not become blank cells and silently import as zero.
  const numericColumns = [11, 12, 41, 72, ...INPUT_COLUMNS, ...OUTPUT_COLUMNS];
  const header = rows.findIndex(isHeader);
  rows.forEach((row, index) => {
    if (index <= header || isHeader(row) || !text(row[6]) || isTotal(row[6]) || isTotal(row[1])) return;
    numericColumns.forEach(column => {
      const address = XLSX.utils.encode_cell({ r: index, c: column });
      const cell = worksheet[address];
      if (cell && (cell.t === 'e' || (cell.f && (cell.v == null || cell.v === '')))) {
        throw new Error(`${sheetName}!${address}: 계산 결과가 없거나 오류입니다. 엑셀에서 재계산 후 저장해주세요.`);
      }
    });
  });
  return rows;
}
