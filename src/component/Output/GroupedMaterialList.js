import React, { useId, useMemo, useState } from 'react';
import { FiCheck, FiChevronDown, FiChevronRight, FiChevronsDown, FiChevronsUp, FiPlus, FiRefreshCw, FiSearch } from 'react-icons/fi';
import { groupOutputMaterials } from './outputMaterialGroups';
import './GroupedMaterialList.css';

export default function GroupedMaterialList({ materials, selectedMaterials, onSelect, loading, error, onRetry }) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('name');
  const [expanded, setExpanded] = useState(new Set());
  const [searchCollapsed, setSearchCollapsed] = useState(new Set());
  const id = useId();
  const groups = useMemo(() => groupOutputMaterials(materials, search, sort), [materials, search, sort]);
  const selectedIds = useMemo(() => new Set(selectedMaterials.map(material => material.material_id)), [selectedMaterials]);
  const searching = Boolean(search.trim());
  const isExpanded = key => searching ? !searchCollapsed.has(key) : expanded.has(key);
  const toggle = key => {
    const update = previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    };
    if (searching) setSearchCollapsed(update); else setExpanded(update);
  };
  const expandAll = () => searching ? setSearchCollapsed(new Set()) : setExpanded(new Set(groups.map(group => group.key)));
  const collapseAll = () => searching ? setSearchCollapsed(new Set(groups.map(group => group.key))) : setExpanded(new Set());

  return <section className="output-grouped-list" aria-labelledby={`${id}-title`}>
    <div className="output-list-heading">
      <h2 id={`${id}-title`}>자재 목록</h2>
      {!loading && !error && <span>{groups.length.toLocaleString()}개 품명 · {groups.reduce((count, group) => count + group.materials.length, 0).toLocaleString()}개 자재</span>}
    </div>
    <div className="output-list-search">
      <FiSearch aria-hidden="true" />
      <input type="search" aria-label="자재 검색" placeholder="품명, 규격, 자재코드 검색" value={search} onChange={event => { setSearch(event.target.value); setSearchCollapsed(new Set()); }} />
    </div>
    <div className="output-list-toolbar">
      <label>정렬<select aria-label="자재 정렬" value={sort} onChange={event => setSort(event.target.value)}>
        <option value="name">품명순</option>
        <option value="stock-desc">재고 많은 순</option>
        <option value="stock-asc">재고 적은 순</option>
        <option value="code-asc">자재코드 오름차순</option>
        <option value="code-desc">자재코드 내림차순</option>
      </select></label>
      <div>
        <button type="button" className="ws-icon" aria-label="모두 펼치기" title="모두 펼치기" disabled={loading || Boolean(error) || !groups.length} onClick={expandAll}><FiChevronsDown /></button>
        <button type="button" className="ws-icon" aria-label="모두 접기" title="모두 접기" disabled={loading || Boolean(error) || !groups.length} onClick={collapseAll}><FiChevronsUp /></button>
      </div>
    </div>
    <div className="output-material-groups" aria-busy={loading}>
      {loading ? <p className="output-list-empty" role="status">자재를 불러오는 중...</p>
        : error ? <div className="output-list-empty" role="alert"><p>{error}</p><button type="button" className="ws-button" onClick={onRetry}><FiRefreshCw />다시 시도</button></div>
          : !groups.length ? <p className="output-list-empty" role="status">{searching ? '검색 결과가 없습니다.' : '출고 가능한 자재가 없습니다.'}</p>
            : groups.map(group => {
              const open = isExpanded(group.key);
              const panelId = `${id}-${encodeURIComponent(group.key)}`;
              const selectedCount = group.materials.filter(material => selectedIds.has(material.material_id)).length;
              return <section className="output-material-group" key={group.key}>
                <h3><button type="button" className="output-group-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => toggle(group.key)}>
                  {open ? <FiChevronDown aria-hidden="true" /> : <FiChevronRight aria-hidden="true" />}
                  <span className="output-group-name">{group.name}</span>
                  <span className="output-group-count">{group.materials.length}개 자재</span>
                  {selectedCount > 0 && <span className="output-group-selected">선택 {selectedCount}</span>}
                </button></h3>
                <div id={panelId} hidden={!open} className="output-group-details">
                  {open && <div className="output-group-scroll" role="region" aria-label={`${group.name} 상세 자재`} tabIndex={0}>
                    <table className="output-group-table">
                      <thead><tr><th scope="col">선택</th><th scope="col">규격</th><th scope="col">재고</th><th scope="col">단위</th><th scope="col">단가</th><th scope="col">자재코드</th><th scope="col">분류</th></tr></thead>
                      <tbody>{group.materials.map(material => {
                        const selected = selectedIds.has(material.material_id);
                        const label = `${group.name} / ${material.specification || '규격 미등록'} / ${material.material_code || '코드 미등록'}`;
                        return <tr key={material.material_id} className={selected ? 'output-detail-selected' : ''} onClick={() => { if (!selected) onSelect(material); }}>
                          <td><button type="button" className="ws-icon" disabled={selected} aria-label={`${label} ${selected ? '선택됨' : '출고 대상 추가'}`} title={selected ? '선택됨' : '출고 대상 추가'} onClick={event => { event.stopPropagation(); onSelect(material); }}>{selected ? <FiCheck /> : <FiPlus />}</button></td>
                          <td className="output-detail-spec">{material.specification || '-'}</td>
                          <td className="output-detail-number">{material.stock.toLocaleString()}</td>
                          <td>{material.unit || '-'}</td>
                          <td className="output-detail-number">{Number(material.price || 0).toLocaleString()}</td>
                          <td>{material.material_code || '-'}</td>
                          <td className="output-detail-category">{[material.big_category, material.category, material.sub_category].filter(Boolean).join(' / ') || '-'}</td>
                        </tr>;
                      })}</tbody>
                    </table>
                  </div>}
                </div>
              </section>;
            })}
    </div>
  </section>;
}
