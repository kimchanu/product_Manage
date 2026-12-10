import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import FundingOverview from './FundingOverview';
import { summarizeFunding } from './fundingModel';

let container, root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); delete global.IS_REACT_ACT_ENVIRONMENT;
});
test('shows category months without cumulative totals and drills down to the exact category/month', async () => {
  const stats = summarizeFunding({ files: [{ month: 2 }, { month: 3 }], rows: [{ category: '잡자재비', month: 2, supply: 1000, vat: 100, total: 1100 }] });
  const onDetails = jest.fn();
  await act(async () => root.render(<FundingOverview stats={stats} basisLabel="공급가액" onDetails={onDetails} />));
  expect(container.querySelectorAll('thead th')).toHaveLength(14);
  expect(container.textContent).not.toMatch(/누적|합계|잔액|청구율/);
  expect(container.textContent).toContain('미등록');
  expect(container.textContent).toContain('자료 없음');
  expect(container.textContent).toContain('0원');
  await act(async () => container.querySelector('[aria-label="잡자재비 2월 상세 내역"]').click());
  expect(onDetails).toHaveBeenLastCalledWith('잡자재비', '2');
  await act(async () => container.querySelector('tbody th button').click());
  expect(onDetails).toHaveBeenLastCalledWith('잡자재비', '');
});
test('empty data does not fabricate expense entries', async () => {
  await act(async () => root.render(<FundingOverview stats={summarizeFunding(null)} basisLabel="공급가액" onDetails={jest.fn()} />));
  expect(container.textContent).toContain('등록된 비용 항목이 없습니다.');
  expect(container.querySelectorAll('tbody button')).toHaveLength(0);
});
