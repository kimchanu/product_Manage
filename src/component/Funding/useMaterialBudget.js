import { useEffect, useState } from 'react';
import { selectMaterialBudget } from './fundingModel';

export default function useMaterialBudget(source, year, revision) {
  const site = source?.businessLocation, department = source?.department;
  const key = `${site}:${department}:${year}:${revision}`;
  const [state, setState] = useState({ key: '', amount: null, loading: true, error: '' });
  useEffect(() => {
    if (!site || !department) return undefined;
    const controller = new AbortController();
    setState({ key, amount: null, loading: true, error: '' });
    async function load() {
      try {
        const response = await fetch(`${process.env.REACT_APP_API_URL || ''}/api/budget?year=${year}`, {
          signal: controller.signal, headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` },
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || '예산 조회에 실패했습니다.');
        const amount = selectMaterialBudget(data, year, { businessLocation: site, department });
        if (!controller.signal.aborted) setState({ key, amount, loading: false, error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setState({ key, amount: null, loading: false, error: error.message || '예산 조회에 실패했습니다.' });
      }
    }
    load();
    return () => controller.abort();
  }, [site, department, year, revision, key]);
  return state.key === key ? state : { amount: null, loading: true, error: '' };
}
