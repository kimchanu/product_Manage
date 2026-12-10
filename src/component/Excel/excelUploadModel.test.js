import * as XLSX from 'xlsx';
import { formatRows, extractDetectedYear, readWorkbookRows, INPUT_COLUMNS, OUTPUT_COLUMNS } from './excelUploadModel';

export const fixture = () => {
  const header = []; header[1] = '자재코드'; header[6] = '품명';
  const row = Array(75).fill('');
  row[1] = 'ITS-26-001'; row[6] = '램프'; row[7] = '20W'; row[11] = '1,000';
  row[12] = 4; row[41] = 1; row[72] = 2;
  INPUT_COLUMNS.forEach((column, i) => { row[column] = i + 1; });
  OUTPUT_COLUMNS.forEach((column, i) => { row[column] = i; });
  return [['2026년 자재현황'], header, row];
};

test('preserves all months, price, carryover and specifications', () => {
  const [row] = formatRows(fixture());
  expect(row).toMatchObject({ 품명: '램프', 규격: '20W', 단가: 1000, inputCarryover: 4, outputCarryover: 1, 적정수량: 2 });
  expect(row.monthlyInputs).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  expect(row.monthlyOutputs).toEqual(Array.from({ length: 12 }, (_, i) => i));
});
test.each(['abc', '#VALUE!', '1,2', -1, 1.5, Infinity, true, 2147483648])('rejects invalid quantity %p instead of zero or rounded value', value => {
  const rows = fixture(); rows[2][13] = value;
  expect(() => formatRows(rows)).toThrow(/3행 1월 입고/);
});
test('excludes repeated headers and total rows without excluding real products', () => {
  const rows = fixture(); const total = []; total[1] = '합 계';
  const subtotal = []; subtotal[6] = '소계';
  rows.push(rows[1], total, subtotal, []);
  expect(formatRows(rows)).toHaveLength(1);
});
test('rejects wrong layout and missing name', () => {
  const rows = fixture(); rows[1][6] = '규격'; expect(() => formatRows(rows)).toThrow(/열 위치/);
  rows[1][6] = '품명'; rows[2][6] = ''; expect(() => formatRows(rows)).toThrow(/품명/);
});
test('blank and accounting dash are zero', () => {
  const rows = fixture(); rows[2][13] = '-'; rows[2][15] = '';
  expect(formatRows(rows)[0].monthlyInputs.slice(0, 2)).toEqual([0, 0]);
});
test('detects title and filename year but not a year-like product code', () => {
  const rows = fixture(); expect(extractDetectedYear(rows, '2025년.xlsx')).toBe(2025);
  expect(extractDetectedYear(rows, '자재현황_20260928.xlsx')).toBe(2026);
  expect(extractDetectedYear(rows, '현황.xlsx')).toBe(2026);
  rows[0] = []; rows[2][1] = '20240101'; expect(extractDetectedYear(rows, '현황.xlsx')).toBeNull();
});
test('workbook rejects missing formula cache and Excel error, keeps valid cached result', () => {
  const sheet = XLSX.utils.aoa_to_sheet(fixture());
  const book = { SheetNames: ['원본'], Sheets: { 원본: sheet } };
  sheet.N3 = { t: 'n', f: '1+1' };
  expect(() => readWorkbookRows(book)).toThrow(/원본!N3/);
  sheet.N3 = { t: 'e', v: 7 }; expect(() => readWorkbookRows(book)).toThrow(/원본!N3/);
  sheet.N3 = { t: 'n', f: '1+1', v: 2 }; expect(formatRows(readWorkbookRows(book))[0].monthlyInputs[0]).toBe(2);
});
