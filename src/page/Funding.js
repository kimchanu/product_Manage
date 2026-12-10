import React, { useEffect, useMemo, useState } from 'react';
import { jwtDecode } from 'jwt-decode';
import { FiRefreshCw, FiFolder, FiDownload, FiCheck, FiSearch, FiDollarSign } from 'react-icons/fi';
import Papa from 'papaparse';
import WorkspaceLayout from '../layout/WorkspaceLayout';
import { money, summarizeFunding } from '../component/Funding/fundingModel';
import FundingOverview from '../component/Funding/FundingOverview';
import useMaterialBudget from '../component/Funding/useMaterialBudget';
import './Funding.css';

const empty = { version: 0, snapshot: null, budgets: {}, basis: 'supply' };
async function api(path, options = {}) {
  const response = await fetch(`${process.env.REACT_APP_FUNDING_API_URL || process.env.REACT_APP_API_URL || ''}/api/funding${path}`, {
    ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('authToken')}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || '소요자금 서버에 연결하지 못했습니다.');
  return data;
}
export default function Funding() {
  const isAdmin = useMemo(() => { try { return Number(jwtDecode(localStorage.getItem('authToken')).admin || 0) >= 1; } catch { return false; } }, []);
  const [sources, setSources] = useState([]), [sourceId, setSourceId] = useState('');
  const [year, setYear] = useState(new Date().getFullYear()), [revision, setRevision] = useState(0);
  const [data, setData] = useState(empty), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const [tab, setTab] = useState('overview'), [preview, setPreview] = useState(null);
  const [month, setMonth] = useState(''), [category, setCategory] = useState(''), [search, setSearch] = useState('');
  const source = sources.find(item => item.id === sourceId);
  const endpoint = `/${sourceId}/${year}`;
  const stats = useMemo(() => summarizeFunding(data.snapshot, { month, category, search }), [data.snapshot, month, category, search]);
  const { rows } = stats;
  const materialBudget = useMaterialBudget(source, year, revision);
  useEffect(() => {
    const controller = new AbortController();
    api('/sources', { signal: controller.signal }).then(result => { setSources(result.sources); setSourceId(value => value || result.sources[0]?.id || ''); if (!result.sources.length) setLoading(false); })
      .catch(err => { if (!controller.signal.aborted) { setError(err.message); setLoading(false); } });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    if (!sourceId) return undefined;
    const controller = new AbortController();
    setLoading(true); setError(''); setMessage(''); setData(empty); setPreview(null); setMonth(''); setCategory(''); setSearch('');
    api(endpoint, { signal: controller.signal }).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [sourceId, year, revision, endpoint]);
  async function scan() {
    setBusy(true); setError(''); setMessage(''); setPreview(null); setTab('import');
    try { setPreview(await api(`${endpoint}/preview`, { method: 'POST' })); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function commit() {
    if (!window.confirm(`${year}년 저장 내역을 검토한 ${preview.rows.length}건으로 교체합니다. 반영하시겠습니까?`)) return;
    setBusy(true); setError('');
    try {
      setData(await api(`${endpoint}/import`, { method: 'POST', body: JSON.stringify({ fingerprint: preview.fingerprint, version: preview.version }) }));
      setPreview(null); setMessage(`${year}년 소요자금 자료를 반영했습니다.`); setMonth(''); setCategory(''); setSearch(''); setTab('overview');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  function download() {
    const csv = Papa.unparse(rows.map(row => ({ 연도: row.year, 월: row.month, 항목: row.category, 원본구분: row.rawCategory, 청구번호: row.claimNumber, 내역: row.description, 거래처: row.vendor,
      공급가액: row.supply, 부가세: row.vat, 합계: row.total, 완료일자_원본: row.completionDate, 비고: row.note, 파일: row.filename, 시트: row.sheet, 행: row.row })), { escapeFormulae: true });
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a'); link.href = url; link.download = `소요자금_${source?.businessLocation}_${source?.department}_${year}.csv`; link.click(); URL.revokeObjectURL(url);
  }
  return <WorkspaceLayout title="소요자금·예산 집행" className="ws-funding-page">
    <div className="funding-toolbar"><div className="funding-title"><FiDollarSign /><div><h2>소요자금 관리</h2><span>{source ? `${source.businessLocation} · ${source.department}` : '부서별 자금 현황'}</span></div></div>
      <div className="funding-actions"><label>사업소·부서<select aria-label="자금 사업소·부서" value={sourceId} disabled={busy} onChange={e => setSourceId(e.target.value)}>{!sources.length && <option value="">등록된 경로 없음</option>}{sources.map(item => <option key={item.id} value={item.id}>{item.businessLocation} · {item.department}</option>)}</select></label>
        <label>연도<select aria-label="자금 연도" value={year} disabled={busy} onChange={e => setYear(Number(e.target.value))}>{Array.from({ length: 101 }, (_, i) => 2100 - i).map(value => <option key={value} value={value}>{value}년</option>)}</select></label>
        <button className="ws-icon" title="새로고침" aria-label="자금 새로고침" disabled={loading || busy} onClick={() => setRevision(value => value + 1)}><FiRefreshCw /></button>
        {isAdmin && <button className="funding-primary" disabled={!source || loading || busy} onClick={scan}><FiFolder />{busy ? '처리 중...' : '폴더 불러오기'}</button>}
      </div>
    </div>
    {error && <p role="alert" className="funding-error">{error}</p>}{message && <p role="status" className="funding-success"><FiCheck />{message}</p>}
    {loading ? <p role="status" className="funding-empty">자료를 불러오는 중...</p> : <>
      <div className="funding-meta"><span>{year}년 · 단위: 원</span><span>{data.snapshot ? `${data.snapshot.files.length}개 파일 · ${data.snapshot.rows.length}건 · 반영 ${new Date(data.importedAt).toLocaleString('ko-KR')}` : '반영된 청구서 없음'}</span></div>
      {isAdmin && <div className="funding-tabs" role="tablist" aria-label="소요자금 보기">{[['overview', '항목별 내역'], ['import', '가져오기 검토']].map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>}
      {tab === 'overview' && <>
        <div className="funding-detail-controls"><label>월<select aria-label="내역 월" value={month} onChange={e => setMonth(e.target.value)}><option value="">전체 월</option>{stats.months.map(item => <option key={item.month} value={item.month}>{item.label}{!item.loaded ? ' · 자료 없음' : ''}</option>)}</select></label><label>비용 항목<select aria-label="내역 항목" value={category} onChange={e => setCategory(e.target.value)}><option value="">전체 항목</option>{stats.categories.map(name => <option key={name}>{name}</option>)}</select></label><label className="funding-search"><FiSearch /><input aria-label="내역 검색" placeholder="내역 · 거래처 · 청구번호" value={search} onChange={e => setSearch(e.target.value)} /></label><button title="조회 내역 CSV 다운로드" disabled={!rows.length} onClick={download}><FiDownload /> 내보내기</button></div>
        <FundingOverview stats={stats} materialBudget={materialBudget} />
      </>}
      {tab === 'import' && <section><div className="funding-section-title"><h3>공유폴더 · {year}년</h3><button disabled={busy || !source} onClick={scan}><FiRefreshCw /> 다시 읽기</button></div><p className="funding-path">{source?.pathTemplate.replace('{year}', year) || '등록된 경로가 없습니다.'}</p>
        {busy && <p role="status">자료를 처리하고 있습니다...</p>}
        {!preview && !busy && <p className="funding-empty">검토 대기</p>}
        {preview && <><div className="funding-review-summary"><strong>{preview.files.length}개 파일 · {preview.rows.length}건</strong><span>기존 {preview.previousCount}건 → 반영 후 {preview.rows.length}건</span><span>{preview.unchanged ? '저장된 원본과 동일' : '새 자료 또는 변경된 자료'}</span></div>
          {preview.errors.map((value, i) => <p key={i} role="alert" className="funding-error">{value}</p>)}
          {preview.removedFiles.length > 0 && <p className="funding-warning">원본에서 삭제됨: {preview.removedFiles.join(', ')} · 재반영 시 해당 내역도 제외됩니다.</p>}
          {preview.warnings.map((value, i) => <p key={i} className="funding-warning">{value}</p>)}
          <div className="funding-table-scroll"><table><thead><tr><th>귀속월</th><th>원본 파일</th><th>상세 건수</th><th>수정 일시</th></tr></thead><tbody>{preview.files.map(file => <tr key={file.name}><td>{file.month}월</td><td>{file.name}</td><td>{file.count}</td><td>{new Date(file.modifiedAt).toLocaleString('ko-KR')}</td></tr>)}</tbody></table></div>
          <details className="funding-preview-rows"><summary>반영 예정 내역 {preview.rows.length}건</summary><div className="funding-table-scroll"><table><thead><tr><th>월</th><th>비용 항목</th><th>소요내역</th><th>거래처</th><th>합계</th></tr></thead><tbody>{preview.rows.map(row => <tr key={row.id}><td>{row.month}월</td><td>{row.category}</td><td>{row.description}</td><td>{row.vendor}</td><td>{money(row.total)}</td></tr>)}</tbody></table></div></details>
          <div className="funding-review-footer"><span>{preview.canImport ? '금액 합계 검증 완료' : '오류 확인 필요 · 반영 불가'}</span><button className="funding-primary" disabled={busy || !preview.canImport || preview.unchanged} onClick={commit}><FiCheck /> {year}년 자료 반영</button></div>
        </>}
      </section>}
    </>}
  </WorkspaceLayout>;
}
