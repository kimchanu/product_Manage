import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/apiFetch';
import { normalizeLocation } from '../../utils/businessLocation';
import { departments } from '../Statistics/statisticsModel';

import { validatedBudgetRows } from './budgetModel';

export default function useReportBudget(site, year, department) {
  const [result, setResult] = useState(null);
  const key = JSON.stringify([site, year, department]);
  useEffect(() => {
    if (!site) return;
    const controller = new AbortController();
    async function load() {
      const response = await apiFetch((process.env.REACT_APP_API_URL || '') + '/api/budget?year=' + year, { signal: controller.signal });
      if (!response.ok) throw new Error();
      const rows = validatedBudgetRows(await response.json(), year).filter(row => normalizeLocation(row.site) === normalizeLocation(site));
      const budgets = Object.fromEntries(rows.map(row => [row.department, row.amount]));
      const parts = department ? [department] : departments;
      const amount = parts.every(part => budgets[part] != null) ? parts.reduce((sum, part) => sum + budgets[part], 0) : null;
      if (!controller.signal.aborted) setResult({ key, amount, budgets });
    }
    load().catch(() => {
      if (!controller.signal.aborted) setResult({ key, error: true, budgets: {} });
    });
    return () => controller.abort();
  }, [site, year, department, key]);
  return result?.key === key ? result : { loading: true, budgets: {} };
}
