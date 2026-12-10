import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import GroupedMaterialList from './GroupedMaterialList';

const materials = [
  { material_id: 'a', name: '램프', specification: '10W', material_code: 'A1', unit: 'EA', total_input_quantity: 5 },
  { material_id: 'b', name: '램프', specification: '20W', material_code: 'A2', unit: 'EA', total_input_quantity: 3 },
  { material_id: 'c', name: '전선', specification: '2.5SQ', material_code: 'B1', unit: 'M', total_input_quantity: 9 },
];
let root;
let container;
let props;
const render = async (override = {}) => { props = { ...props, ...override }; await act(async () => root.render(<GroupedMaterialList {...props} />)); };
const click = async selector => act(async () => container.querySelector(selector).click());
const search = async value => act(async () => {
  const input = container.querySelector('input');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  props = { materials, selectedMaterials: [], onSelect: jest.fn(), onRetry: jest.fn(), loading: false, error: '' };
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); delete global.IS_REACT_ACT_ENVIRONMENT; });

test('starts collapsed and expands individual material rows without selecting the group', async () => {
  await render();
  expect(container.querySelectorAll('.output-group-toggle')).toHaveLength(2);
  expect(container.querySelector('tbody')).toBeNull();
  await click('.output-group-toggle');
  expect(container.querySelector('.output-group-toggle').getAttribute('aria-expanded')).toBe('true');
  expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
  expect(props.onSelect).not.toHaveBeenCalled();
  const target = container.querySelector('.output-group-toggle').getAttribute('aria-controls');
  expect(document.getElementById(target).hidden).toBe(false);
  await click('.output-group-toggle');
  expect(container.querySelector('tbody')).toBeNull();
});
test('row or plus button adds a specific ID once and selected status follows the cart', async () => {
  await render(); await click('.output-group-toggle');
  await click('tbody button');
  expect(props.onSelect).toHaveBeenCalledTimes(1);
  expect(props.onSelect).toHaveBeenCalledWith(expect.objectContaining({ material_id: 'a', specification: '10W' }));
  await render({ selectedMaterials: [materials[0]] });
  expect(container.querySelector('tbody button').disabled).toBe(true);
  expect(container.querySelector('.output-group-selected').textContent).toBe('선택 1');
  await click('tbody tr');
  expect(props.onSelect).toHaveBeenCalledTimes(1);
  await render({ selectedMaterials: [] });
  expect(container.querySelector('tbody button').disabled).toBe(false);
});
test('search opens matching specs, allows collapse and resets when the query changes', async () => {
  await render(); await search('20w');
  expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
  expect(container.querySelector('tbody').textContent).toContain('A2');
  await click('.output-group-toggle');
  expect(container.querySelector('tbody')).toBeNull();
  await search('10W');
  expect(container.querySelector('tbody').textContent).toContain('A1');
  await search('');
  expect(container.querySelector('tbody')).toBeNull();
});
test('expand and collapse all work with and without search', async () => {
  await render(); await click('[aria-label="모두 펼치기"]');
  expect(container.querySelectorAll('tbody tr')).toHaveLength(3);
  await click('[aria-label="모두 접기"]');
  expect(container.querySelector('tbody')).toBeNull();
  await search('램프'); await click('[aria-label="모두 접기"]');
  expect(container.querySelector('tbody')).toBeNull();
  await click('[aria-label="모두 펼치기"]');
  expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
});
test('loading, errors, no stock and search misses have distinct states', async () => {
  await render({ loading: true }); expect(container.textContent).toContain('불러오는 중');
  await render({ loading: false, error: '조회 실패' });
  await click('.output-list-empty button'); expect(props.onRetry).toHaveBeenCalledTimes(1);
  await render({ error: '', materials: [] }); expect(container.textContent).toContain('출고 가능한 자재가 없습니다.');
  await search('램프'); expect(container.textContent).toContain('검색 결과가 없습니다.');
});
