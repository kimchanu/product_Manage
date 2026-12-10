import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Dashboard from './Dashboard';
import useInventoryTrend from './Statistics/useInventoryTrend';
import { normalizeTrend } from './Statistics/statisticsModel';

jest.mock('./Statistics/useInventoryTrend');
jest.mock('react-router-dom', () => ({ Link: ({ to, children }) => <a href={to}>{children}</a> }), { virtual: true });
jest.mock('./Statistics/InventoryCharts', () => ({ FlowChart: () => null, CompareChart: () => null, DepartmentChart: () => null }));
let container, root;
beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date(2026, 11, 4, 12));
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  useInventoryTrend.mockReturnValue({ loading: false, error: '', budgetError: '', previousError: '', refresh: jest.fn(),
    current: normalizeTrend([{ month: 11, byDept: { 시설: { input: 35141978 } } }, { month: 12, byDept: { 시설: { input: 2051000 } } }]),
    previous: normalizeTrend([]), budget: [{ department: '시설', amount: 36940000 }, { department: 'ITS', amount: 100000 }, { department: '기전', amount: 200000 }] });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); jest.useRealTimers(); jest.clearAllMocks(); delete global.IS_REACT_ACT_ENVIRONMENT; });
const render = async () => { await act(async () => root.render(<Dashboard businessLocation="GK사업소" onSiteChange={jest.fn()} />)); };
const facility = async () => { await act(async () => [...container.querySelectorAll('nav button')].find(b => b.textContent === '시설').click()); };
const balance = () => [...container.querySelectorAll('.stats-kpi')].find(e => e.querySelector('h3').textContent === '잔여 예산').querySelector('strong').textContent;

test('defaults to current month and facility balance includes December purchases without clamping negatives', async () => {
  await render(); await facility();
  expect(container.querySelector('[aria-label="집계 종료월"]').value).toBe('12');
  expect(balance()).toBe('-252,978원');
  expect(container.querySelector('tbody tr .stats-remaining').textContent).toBe('-252,978원');
});
test('historical month filter remains available and clearly yields that period balance', async () => {
  await render(); await facility();
  await act(async () => { const select=container.querySelector('[aria-label="집계 종료월"]'); select.value='11'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(balance()).toBe('1,798,022원');
});
test('January defaults to the current year and January rather than the previous year', async () => {
  jest.setSystemTime(new Date(2027, 0, 4, 12));
  await render();
  expect(container.querySelector('[aria-label="통계 연도"]').value).toBe('2027');
  expect(container.querySelector('[aria-label="집계 종료월"]').value).toBe('1');
});
