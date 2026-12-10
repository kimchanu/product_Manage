import React from 'react';
import { money } from './fundingModel';

export default function FundingOverview({ stats, materialBudget }) {
  return <div className="funding-groups">{stats.items.map(item => <section className="funding-group" key={item.category} aria-label={`${item.category} 내역`}>
    <header className="funding-group-heading"><h3>{item.category}<span>{item.rows.length}건</span></h3>
      {item.category === '잡자재비' && <div className="funding-material-budget"><span>연간예산 · 예산 입력 기준</span><strong>{materialBudget.loading ? '조회 중...' : materialBudget.error ? '조회 실패' : materialBudget.amount === null ? '미등록' : money(materialBudget.amount)}</strong></div>}
    </header>
    {item.category === '잡자재비' && materialBudget.error && <p role="alert" className="funding-error">잡자재비 예산: {materialBudget.error}</p>}
    <div className="funding-table-scroll" role="region" tabIndex={0} aria-label={`${item.category} 상세내역 표`}>
      <table className="funding-detail-table"><thead><tr>{['월', '청구번호', '소요내역 / 원본', '거래처', '공급가액', '부가세', '합계', '완료일자(원본)', '비고'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{item.rows.map(row => <tr key={row.id}><td>{row.month}월</td><td>{row.claimNumber || '-'}</td><td>{row.description}<small>{row.filename} · {row.sheet}!{row.row}행</small></td><td>{row.vendor}</td><td>{money(row.supply)}</td><td>{money(row.vat)}</td><td>{money(row.total)}</td><td>{row.completionDate || '-'}</td><td>{row.note || '-'}</td></tr>)}
          {!item.rows.length && <tr><td colSpan={9} className="funding-empty">조회된 내역이 없습니다.</td></tr>}
        </tbody>
      </table>
    </div>
  </section>)}</div>;
}
