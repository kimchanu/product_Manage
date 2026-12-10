import { summarizeFunding } from './fundingModel';
const snapshot = { files: [{ month: 2 }, { month: 3 }], rows: [
  { category: '잡자재비', month: 2, supply: 1000, vat: 100, total: 1100 },
  { category: '잡자재비', month: 2, supply: 500, vat: 50, total: 550 },
  { category: 'ITS시설물 고장수리비', month: 2, supply: 3000, vat: 300, total: 3300 },
] };
test('monthly amounts stay separate by category without global totals', () => {
  const stats = summarizeFunding(snapshot);
  expect(stats.items[0].category).toBe('잡자재비');
  expect(stats.items[0].months[1].amount).toBe(1500);
  expect(stats.items[0].months[1].count).toBe(2);
  expect(stats.items[1].months[1].amount).toBe(3000);
  expect(Object.keys(stats).sort()).toEqual(['items', 'months']);
  expect(stats.months[1]).not.toHaveProperty('total');
});
test('missing source is distinct from a loaded month with no claims', () => {
  const { items } = summarizeFunding(snapshot);
  expect(items[0].months[0].amount).toBeNull();
  expect(items[0].months[2].amount).toBe(0);
  expect(summarizeFunding(null, { 잡자재비: 10000 }).items[0].months.every(period => period.amount === null)).toBe(true);
});
test('basis, unregistered budgets, zero budgets and budget-only categories are preserved', () => {
  expect(summarizeFunding(snapshot).items[0].budget).toBeNull();
  const { items } = summarizeFunding(snapshot, { 잡자재비: 0, 외주비: 10000 }, 'total');
  expect(items[0].budget).toBe(0);
  expect(items[0].months[1].amount).toBe(1650);
  const budgetOnly = items.find(item => item.category === '외주비');
  expect(budgetOnly.budget).toBe(10000);
  expect(budgetOnly.months[1].amount).toBe(0);
  expect(budgetOnly.months[0].amount).toBeNull();
});
