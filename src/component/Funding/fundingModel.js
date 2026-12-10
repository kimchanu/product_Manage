import { budgetKey, budgetSnapshot, normalizeBudgetSite } from '../Budget/budgetModel';

const defaultCategories = ['잡자재비', '응용소프트웨어 유지관리비', '서버·DB 유지관리비', 'ITS시설물 고장수리비', '계측장비 검교정비', '서버 백신·보안패치', '방화벽 라이선스', 'CAD 라이선스', '임차료'];
export const money = value => value === null || value === undefined ? '-' : `${Number(value).toLocaleString('ko-KR')}원`;
export function selectMaterialBudget(data, year, source) {
  if (Number(data.year) !== year) throw new Error('예산 응답의 연도가 일치하지 않습니다.');
  return budgetSnapshot(data, year)[budgetKey(normalizeBudgetSite(source.businessLocation), source.department)] ?? null;
}

export function summarizeFunding(snapshot, { month = '', category: selectedCategory = '', search = '' } = {}) {
  const rows = snapshot?.rows || [];
  const categories = [...new Set(['잡자재비', ...rows.map(row => row.category)])].sort((a, b) => {
    const rank = name => defaultCategories.includes(name) ? defaultCategories.indexOf(name) : defaultCategories.length;
    return rank(a) - rank(b) || a.localeCompare(b, 'ko');
  });
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    return { month, label: `${month}월`, loaded: !!snapshot?.files.some(file => file.month === month) };
  });
  const query = search.trim().toLowerCase();
  const filtered = rows.filter(row => (!month || row.month === Number(month)) &&
    `${row.description || ''} ${row.vendor || ''} ${row.claimNumber || ''} ${row.note || ''}`.toLowerCase().includes(query));
  const items = categories.filter(category => !selectedCategory || selectedCategory === category).map(category => ({
    category,
    rows: filtered.filter(row => row.category === category).sort((a, b) => a.month - b.month || (a.filename || '').localeCompare(b.filename || '', 'ko') || a.row - b.row),
  }));
  return { categories, items, months, rows: items.flatMap(item => item.rows) };
}
