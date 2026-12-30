import { validatedBudgetRows } from './Budget/budgetModel';
import { apiFetch } from '../utils/apiFetch';
import { normalizeLocation, reportLocation } from '../utils/businessLocation';
import React, { useState, useEffect } from 'react';

const Budget_Status_Bar = ({ businessLocation, department, requestLocation }) => {
    const [result, setResult] = useState(null);
    const [revision, retry] = useState(0);
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth() + 1;

    const key = JSON.stringify([businessLocation, department, requestLocation, currentYear, currentMonth, revision]);
    const stats = result?.key === key ? result : null;
    useEffect(() => {
        if (!businessLocation || !department) return;
        const controller = new AbortController();
        const load = async () => {
            const categories = department === 'ITS' ? ['TCS', 'FTMS', '전산', '기타', '합 계'] :
                department === '기전' ? ['전기', '기계', '소방', '기타', '합 계'] : ['안전', '장비', '시설보수', '조경', '기타', '합 계'];
            const base = process.env.REACT_APP_API_URL || '';
            const { signal } = controller;
            const [budgetResponse, statementResponse] = await Promise.all([
                apiFetch(base + '/api/budget?year=' + currentYear, { signal }),
                apiFetch(base + '/api/statement', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ businessLocation: requestLocation || reportLocation(businessLocation),
                        department, year: currentYear, month: currentMonth, categories }) }),
            ]);
            if (!budgetResponse.ok || !statementResponse.ok) throw new Error();
            const rows = validatedBudgetRows(await budgetResponse.json(), currentYear);
            const { yearTotalInputAmount: used } = await statementResponse.json();
            if (!Number.isFinite(used)) throw new Error();
            const budget = rows.find(row => normalizeLocation(row.site) === normalizeLocation(businessLocation) && row.department === department)?.amount ?? null;
            if (!signal.aborted) setResult({ key, used, budget, rate: budget > 0 ? used / budget * 100 : null });
        };
        load().catch(() => { if (!controller.signal.aborted) setResult({ key, error: true }); });
        return () => controller.abort();
    }, [key, businessLocation, department, requestLocation, currentYear, currentMonth]);

    if (!businessLocation || !department) return null;

    // Bar Chart Visualization (Custom Progress Bar)
    return (
        <div className="mt-6 mb-10 bg-white p-6 rounded-lg shadow-md border border-gray-200">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">
                {currentYear}년 예산 집행 현황 ({department})
            </h3>

            {!stats ? (
                <div className="animate-pulse flex space-x-4">
                    <div className="h-4 bg-gray-200 rounded w-full"></div>
                </div>
            ) : stats.error ? (
                <div role="alert">예산 집행 현황 조회 실패 <button type="button" className="underline" onClick={() => retry(n => n + 1)}>다시 시도</button></div>
            ) : stats.rate === null ? (
                <div>{stats.budget === null ? "예산 미등록" : "예산 0원 · 집행률 산정 불가"} · 집행액 {stats.used.toLocaleString()}원
                    {stats.budget === 0 && stats.used > 0 && <strong className="text-red-700"> (예산 초과)</strong>}
                </div>
            ) : (
                <div>
                    <div className="flex justify-between mb-1 text-sm font-medium text-gray-700">
                        <span>집행률: {stats.rate.toFixed(1)}%</span>
                        <span>
                            {stats.used.toLocaleString()} / {stats.budget.toLocaleString()} 원
                        </span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-6 dark:bg-gray-700 overflow-hidden relative">
                        <div
                            className={`h-6 rounded-full transition-all duration-500 ease-in-out flex items-center justify-center text-xs font-bold text-white shadow-none ${stats.rate > 100 ? 'bg-red-600' :
                                stats.rate > 80 ? 'bg-orange-500' :
                                    'bg-blue-600'
                                }`}
                            style={{ width: `${Math.min(stats.rate, 100)}%` }}
                        >
                            {stats.rate > 5 && `${stats.rate.toFixed(1)}%`}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Budget_Status_Bar;
