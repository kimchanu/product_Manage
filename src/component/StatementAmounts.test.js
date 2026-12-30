import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { apiFetch } from '../utils/apiFetch';
import Statement from './Statement';
import YearlyStatement from './YearlyStatement';

let mockType;
jest.mock('react-router-dom', () => ({ useSearchParams: () => [{ get: () => mockType }, jest.fn()] }), { virtual: true });
jest.mock('../utils/apiFetch');
jest.mock('./User_info', () => function MockUser({ setUser }) {
  require('react').useEffect(() => setUser({ business_location: 'GK', department: 'ITS' }), [setUser]);
  return null;
});
jest.mock('./Selector/DateSelector', () => () => null);
jest.mock('./Excel/ExcelStatementReport', () => props => <span data-balance={props.remainingAmount} />);
jest.mock('./Excel/ExcelYearlyStatementReport', () => props => <span data-balance={props.remainingAmount} />);
let container, root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); apiFetch.mockReset(); });
const ok = data => ({ ok: true, json: async () => data });
const row = { prevStock: 0, input: 10, output: 3, remaining: 7 };
const monthly = {
  byCategory: Object.fromEntries(['TCS', 'FTMS', '전산', '기타', '합 계'].map(cat => [cat, row])),
  yearTotalInputAmount: 120,
};
const yearly = {
  monthlyData: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, { '합 계': row }])),
  yearlyTotals: { '합 계': { input: 120, output: 36, remaining: 84 } },
};
test.each(['monthly', 'partYearly'])('%s keeps a real zero budget and deducts purchases in the export', async type => {
  mockType = type;
  apiFetch.mockImplementation(async url => url.includes('/budget?') ? ok({ budget: [{ site: 'GK', department: 'ITS', amount: 0 }] }) : ok(type === 'monthly' ? monthly : yearly));
  await act(async () => root.render(type === 'monthly' ? <Statement /> : <YearlyStatement />));
  expect(container.querySelector('[data-balance]').dataset.balance).toBe('-120');
  expect(container.textContent).not.toContain('미등록');
});
test('no partial annual export when one office department fails', async () => {
  mockType = 'allPartYearly';
  apiFetch.mockImplementation(async (url, options) => {
    if (url.includes('/budget?')) return ok({ budget: [] });
    return JSON.parse(options.body).department === '시설' ? { ok: false } : ok(yearly);
  });
  await act(async () => root.render(<YearlyStatement />));
  expect(container.textContent).toContain('수불 내역 조회 실패');
  expect(container.querySelector('[data-balance]')).toBeNull();
});
