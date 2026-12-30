import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import BudgetBar from './Budget_Status_Bar';
import { apiFetch } from '../utils/apiFetch';

jest.mock('../utils/apiFetch');
let root, container;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); apiFetch.mockReset(); });

const response = (data, ok = true) => ({ ok, json: async () => data });
function setup(amount, statement) {
  apiFetch.mockResolvedValueOnce(response({ budget: amount == null ? [] : [{ site: 'GK사업소', department: 'ITS', amount }] }))
    .mockResolvedValueOnce(statement);
}
const render = () => act(async () => root.render(<BudgetBar businessLocation="GK" department="ITS" />));

test.each([response({}, false), response({}), response({ yearTotalInputAmount: null })])('failed or incomplete results never show a zero and can retry', async failure => {
  setup(100, failure);
  await render();
  expect(container.textContent).toContain('조회 실패');
  expect(container.textContent).not.toContain('0%');
  setup(100, response({ yearTotalInputAmount: 0 }));
  await act(async () => container.querySelector('button').click());
  expect(container.textContent).toContain('0.0%');
});
test.each([[null, '예산 미등록'], [0, '예산 0원'], [100, '120.0%']])('budget %s remains distinct', async (amount, label) => {
  setup(amount, response({ yearTotalInputAmount: 120 }));
  await render();
  expect(container.textContent).toContain(label);
  expect(container.textContent).toContain('120');
});
