import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import * as XLSX from 'xlsx';
import ExcelUpload from './ExcelUpload';

let root, container, props;
const workbook = () => {
  const header = []; header[1] = '자재코드'; header[6] = '품명';
  const row = []; row[1] = 'A'; row[6] = '램프'; row[11] = 100;
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([header, row]), '자료');
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' });
};
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); props = { setCsvData: jest.fn(), onUploadInfo: jest.fn(), onDetectedYear: jest.fn() }; });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); delete global.IS_REACT_ACT_ENVIRONMENT; });
const render = async () => act(async () => root.render(<ExcelUpload {...props} />));
const select = async file => act(async () => { const input = container.querySelector('input'); Object.defineProperty(input, 'files', { configurable: true, value: [file] }); input.dispatchEvent(new Event('change', { bubbles: true })); });
test('reads an XLSX and allows selecting the same file again', async () => {
  await render(); const file = { name: '2026.xlsx', arrayBuffer: async () => workbook() };
  await select(file); expect(container.textContent).toContain('램프');
  expect(props.onDetectedYear).toHaveBeenCalledWith(2026);
  await select(file); expect(props.onUploadInfo.mock.calls.filter(([value]) => value)).toHaveLength(2);
});
test('reset/unmount ignores a previous in-flight workbook read', async () => {
  await render(); let finish;
  await select({ name: 'old.xlsx', arrayBuffer: () => new Promise(resolve => { finish = resolve; }) });
  await act(async () => root.render(<ExcelUpload key="new" {...props} />));
  props.setCsvData.mockClear();
  await act(async () => finish(workbook()));
  expect(props.setCsvData).not.toHaveBeenCalled();
  expect(container.textContent).not.toContain('램프');
});
test('external saving state disables file changes', async () => {
  props.disabled = true; await render(); expect(container.querySelector('input').disabled).toBe(true);
  expect(container.querySelector('button').disabled).toBe(true);
});
