import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import OutputForm from './Output_out';

jest.mock('./User_info', () => {
  const React = require('react');
  return function UserInfo({ setUser }) {
    React.useEffect(() => { setUser({ name: '테스트', department: '기전', business_location: 'GK사업소', apiBusinessLocation: 'GK' }); }, [setUser]);
    return null;
  };
});
const materials = [
  { material_id: 'lamp-a', name: '램프', specification: '10W', material_code: 'A1', price: 100, total_input_quantity: 5, total_output_quantity: 0 },
  { material_id: 'lamp-b', name: '램프', specification: '20W', material_code: 'A2', price: 200, total_input_quantity: 4, total_output_quantity: 1 },
];
let root;
let container;
const originalFetch = global.fetch;
const originalAlert = window.alert;
const setValue = async (element, value) => act(async () => {
  const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
});
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/output') ? { success: true } : materials }));
  window.alert = jest.fn();
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove();
  global.fetch = originalFetch; window.alert = originalAlert;
  delete global.IS_REACT_ACT_ENVIRONMENT;
});
test('same-name variants remain separate IDs and quantities in the output request', async () => {
  await act(async () => root.render(<OutputForm />));
  expect(container.querySelectorAll('.output-group-toggle')).toHaveLength(1);
  await act(async () => container.querySelector('.output-group-toggle').click());
  const add = container.querySelectorAll('.output-group-table tbody button');
  await act(async () => { add[0].click(); add[1].click(); });
  const quantities = container.querySelectorAll('input[type=number]');
  expect(quantities).toHaveLength(2);
  await setValue(quantities[0], '2'); await setValue(quantities[1], '1');
  await setValue(container.querySelector('textarea'), '유지관리 교체');
  await setValue(container.querySelector('input[type=date]'), '2026-11-16');
  const save = [...container.querySelectorAll('button')].find(button => button.textContent.includes('저장'));
  await act(async () => save.click());
  const calls = global.fetch.mock.calls.filter(([url]) => url.endsWith('/api/materials/output'));
  expect(calls).toHaveLength(1);
  const payload = JSON.parse(calls[0][1].body);
  expect(payload.materials).toEqual([{ material_id: 'lamp-a', outputQty: 2 }, { material_id: 'lamp-b', outputQty: 1 }]);
  expect(payload.business_location).toBe('GK');
  expect(payload.department).toBe('기전');
  expect(container.querySelectorAll('input[type=number]')).toHaveLength(0);
  expect(materials[0].total_input_quantity).toBe(5);
});
