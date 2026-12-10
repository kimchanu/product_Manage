const compareText = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'ko', { numeric: true });

export function groupOutputMaterials(materials, search = '', sort = 'name') {
  const query = search.trim().toLocaleLowerCase();
  const available = materials.map(material => ({
    ...material,
    stock: Number(material.total_input_quantity || 0) - Number(material.total_output_quantity || 0),
  })).filter(material => material.stock >= 1 && ['name', 'material_code', 'specification'].some(
    key => String(material[key] ?? '').toLocaleLowerCase().includes(query)
  ));

  available.sort((a, b) => {
    if (sort === 'stock-desc') return b.stock - a.stock || compareText(a.material_code, b.material_code);
    if (sort === 'stock-asc') return a.stock - b.stock || compareText(a.material_code, b.material_code);
    if (sort === 'code-asc') return compareText(a.material_code, b.material_code);
    if (sort === 'code-desc') return compareText(b.material_code, a.material_code);
    return compareText(String(a.name ?? '').trim(), String(b.name ?? '').trim()) || compareText(a.material_code, b.material_code);
  });

  const groups = new Map();
  for (const material of available) {
    const name = String(material.name ?? '').trim();
    const key = name ? `name:${name}` : 'unnamed';
    if (!groups.has(key)) groups.set(key, { key, name: name || '품명 미등록', materials: [] });
    groups.get(key).materials.push(material);
  }
  return [...groups.values()];
}
