import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CsvUpload from './Csv_Upload_page';

jest.mock('../layout/WorkspaceLayout', () => ({ children }) => <div>{children}</div>);
jest.mock('jwt-decode', () => ({ jwtDecode: () => ({ name: '테스터', business_location: 'GK', department: 'ITS' }) }));
jest.mock('../component/Excel/ExcelUpload', () => ({ setCsvData, onUploadInfo, disabled }) => <button disabled={disabled} onClick={() => { setCsvData([{ id: 'a', 품명: '램프' }]); onUploadInfo({ rowCount: 1 }); }}>시험 파일 선택</button>);
let root, container;
const findButton = label => [...container.querySelectorAll('button')].find(button => button.textContent.includes(label));
beforeEach(async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('authToken', 'test');
  window.confirm = jest.fn(() => true); window.alert = jest.fn(); global.fetch = jest.fn();
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  await act(async () => root.render(<CsvUpload />));
  await act(async () => findButton('시험 파일').click());
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); delete global.IS_REACT_ACT_ENVIRONMENT; });
test('confirmation cancellation does not write', async () => {
  window.confirm.mockReturnValue(false); await act(async () => findButton('데이터 저장').click());
  expect(fetch).not.toHaveBeenCalled(); expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('최초 등록'));
});
test('saving freezes scope and blocks double clicks, then resets on success', async () => {
  let finish; fetch.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  await act(async () => { const button = findButton('데이터 저장'); button.click(); button.click(); });
  expect(fetch).toHaveBeenCalledTimes(1); expect(container.querySelector('fieldset').disabled).toBe(true);
  const options = fetch.mock.calls[0][1]; expect(JSON.parse(options.body)).toMatchObject({ businessLocation: 'GK', department: 'ITS', username: '테스터' });
  expect(options.headers.Authorization).toBe('Bearer test');
  await act(async () => finish({ ok: true, json: async () => ({ message: '완료' }) }));
  expect(container.querySelector('fieldset').disabled).toBe(false); expect(findButton('데이터 저장').disabled).toBe(true);
});
test('failed save retains parsed data for a deliberate retry', async () => {
  fetch.mockResolvedValue({ ok: false, json: async () => ({ message: '이미 등록' }) });
  await act(async () => findButton('데이터 저장').click());
  expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('이미 등록')); expect(findButton('데이터 저장').disabled).toBe(false);
});
