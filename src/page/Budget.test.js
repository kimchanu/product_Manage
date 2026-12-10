import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Budget from './Budget';
jest.mock('../layout/WorkspaceLayout', () => ({ children }) => <div>{children}</div>);
let root, container;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('authToken', 'test-token');
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); delete global.IS_REACT_ACT_ENVIRONMENT; });
test('budget reads are authenticated and only server-authorized sites are editable', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ budget: [], editableSites: ['천마사업소'] }) });
  await act(async () => root.render(<Budget />));
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer test-token');
  expect(container.querySelector('input[aria-label="천마사업소 ITS 예산액"]').disabled).toBe(false);
  expect(container.querySelector('input[aria-label="GK사업소 ITS 예산액"]').disabled).toBe(true);
  expect(container.querySelector('input[aria-label="을숙도사업소 ITS 예산액"]').disabled).toBe(true);
});
test('missing permissions fail closed while amounts remain visible', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ budget: [{ site: 'GK사업소', department: 'ITS', amount: 12345 }] }) });
  await act(async () => root.render(<Budget />));
  const input = container.querySelector('input[aria-label="GK사업소 ITS 예산액"]');
  expect(input.disabled).toBe(true); expect(input.value).toBe('12,345');
});
