import { groupOutputMaterials } from './outputMaterialGroups';

const rows = [
  { material_id: 'a', name: '램프', specification: '10W', material_code: '2', unit: 'EA', price: 100, total_input_quantity: 10, total_output_quantity: 3 },
  { material_id: 'b', name: '램프 ', specification: '20W', material_code: '10', unit: 'BOX', price: 900, total_input_quantity: 4, total_output_quantity: 1 },
  { material_id: 'c', name: '전선', material_code: 11, specification: null, total_input_quantity: '8', total_output_quantity: '2' },
  { material_id: 'd', name: '램프', total_input_quantity: 1, total_output_quantity: 1 },
];
test('same names group without combining IDs, units, prices or stock', () => {
  const original = JSON.stringify(rows);
  const groups = groupOutputMaterials(rows);
  const lamps = groups.find(group => group.name === '램프');
  expect(lamps.materials.map(row => [row.material_id, row.stock, row.unit, row.price])).toEqual([
    ['a', 7, 'EA', 100], ['b', 3, 'BOX', 900],
  ]);
  expect(lamps.stock).toBeUndefined();
  expect(groups).toHaveLength(2);
  expect(JSON.stringify(rows)).toBe(original);
});
test('name, spec and numeric code searches retain only matching in-stock rows', () => {
  expect(groupOutputMaterials(rows, ' 램프 ')[0].materials).toHaveLength(2);
  expect(groupOutputMaterials(rows, '20w')[0].materials.map(row => row.material_id)).toEqual(['b']);
  expect(groupOutputMaterials(rows, '11')[0].materials[0].material_id).toBe('c');
  expect(groupOutputMaterials(rows, '없는 자재')).toEqual([]);
});
test('stock and code ordering work within grouped rows', () => {
  expect(groupOutputMaterials(rows, '', 'stock-asc')[0].materials.map(row => row.material_id)).toEqual(['b', 'a']);
  expect(groupOutputMaterials(rows, '', 'stock-desc')[0].materials.map(row => row.material_id)).toEqual(['a', 'b']);
  expect(groupOutputMaterials(rows, '램프', 'code-desc')[0].materials.map(row => row.material_id)).toEqual(['b', 'a']);
});
test('blank names do not collide with a real name equal to the fallback label', () => {
  const source = [null, '', '품명 미등록'].map((name, i) => ({ material_id: i, name, total_input_quantity: 1 }));
  const groups = groupOutputMaterials(source);
  expect(groups).toHaveLength(2);
  expect(new Set(groups.map(group => group.key)).size).toBe(2);
});
