import { normalizeUserLocation, normalizeLocation } from '../../utils/businessLocation';
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { jwtDecode } from 'jwt-decode';
import { FiArrowRight, FiBarChart2, FiBox, FiDownload, FiUpload, FiEdit, FiFileText, FiDollarSign, FiChevronRight, FiExternalLink, FiRefreshCw } from 'react-icons/fi';
import WorkspaceDialog from '../WorkspaceDialog';
import InventorySummary from '../Statistics/InventorySummary';
import './PersonalPortal.css';

const workLinks = [
  ['/dashboard', '대시보드', FiBarChart2, 'statistics'],
  ['/upload', '입고 등록', FiDownload, 'input'],
  ['/Mat_output_page', '출고 등록', FiUpload, 'output'],
  ['/Mat_list_page', '자재목록', FiBox, 'materials'],
];
const relatedLinks = [
  ['/statement-approvals', '전자결재', FiEdit],
  ['/Statement_page', '자재수불명세서', FiFileText],
  ['/funding', '소요자금', FiDollarSign],
];
const shortDate = (value) => value ? new Date(value).toLocaleDateString('ko-KR', { month: '2-digit', day: '2-digit' }) : '';
const safeLink = (value) => {
  try {
    const url = new URL(value, window.location.origin);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
};

export default function PersonalPortal({ businessLocation }) {
  const user = useMemo(() => {
    try { return normalizeUserLocation(jwtDecode(localStorage.getItem('authToken'))); }
    catch { return {}; }
  }, []);
  const [data, setData] = useState({});
  const [errors, setErrors] = useState({});
  const [revision, setRevision] = useState(0);
  const [closedPopups, setClosedPopups] = useState([]);
  const [hideToday, setHideToday] = useState(false);
  const location = normalizeLocation(businessLocation || user.business_location);
  const userId = user.user_id || user.id;

  useEffect(() => {
    const controller = new AbortController();
    setData({});
    setErrors({});
    const paths = { board: '/api/posts?limit=5', popups: '/api/admin/popups/active' };
    Object.entries(paths).forEach(async ([key, path]) => {
      try {
        const response = await fetch(`${process.env.REACT_APP_API_URL || ''}${path}`, {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` },
        });
        if (!response.ok) throw new Error('불러오지 못했습니다.');
        const value = await response.json();
        if (!controller.signal.aborted) setData((prev) => ({ ...prev, [key]: value }));
      } catch (error) {
        if (!controller.signal.aborted) setErrors((prev) => ({ ...prev, [key]: error.message }));
      }
    });
    return () => controller.abort();
  }, [userId, revision]);

  const posts = (data.board?.posts || []).slice(0, 5);
  const popup = (data.popups?.popups || []).find((item) => {
    if (closedPopups.includes(item.id)) return false;
    try { return Number(localStorage.getItem(`popup:${userId}:${item.id}:${item.updated_at}`)) <= Date.now(); }
    catch { return true; }
  });
  const closePopup = () => {
    if (!popup) return;
    if (hideToday) {
      const tomorrow = new Date();
      tomorrow.setHours(24, 0, 0, 0);
      try { localStorage.setItem(`popup:${userId}:${popup.id}:${popup.updated_at}`, String(tomorrow.getTime())); }
      catch { /* Closing still works when browser storage is unavailable. */ }
    }
    setClosedPopups((prev) => [...prev, popup.id]);
    setHideToday(false);
  };

  return <>
    <div className="portal-home">
      <section className="portal-workspace" aria-labelledby="portal-work-title">
        <header className="portal-work-heading">
          <h2 id="portal-work-title">업무 바로가기</h2>
          {location && <span>{location}</span>}
        </header>
        <nav className="portal-primary-links" aria-label="주요 업무">
          {workLinks.map(([to, label, Icon, tone]) => <Link key={to} to={to} className={`portal-work-link portal-work-${tone}`}>
            <Icon className="portal-work-icon" aria-hidden="true" />
            <span>{label}</span>
            <FiArrowRight className="portal-work-arrow" aria-hidden="true" />
          </Link>)}
        </nav>
        <nav className="portal-related-links" aria-label="관련 업무">
          {relatedLinks.map(([to, label, Icon]) => <Link key={to} to={to}><Icon aria-hidden="true" />{label}<FiChevronRight aria-hidden="true" /></Link>)}
        </nav>
      </section>

      <InventorySummary defaultSite={location} />

      <section className="portal-section portal-board" aria-labelledby="portal-board-title">
        <header>
          <h2 id="portal-board-title">최근 게시글</h2>
          <Link to="/PostList_page">게시판 전체<FiChevronRight aria-hidden="true" /></Link>
        </header>
        {errors.board ? <div className="portal-empty portal-load-error" role="status">
          <span>게시글을 불러오지 못했습니다.</span>
          <button type="button" className="ws-button" onClick={() => setRevision((value) => value + 1)}><FiRefreshCw aria-hidden="true" />다시 시도</button>
        </div> : !data.board ? <p className="portal-empty" role="status">게시글을 불러오는 중...</p>
          : !posts.length ? <p className="portal-empty" role="status">등록된 게시글이 없습니다.</p>
            : <ul className="portal-rows">{posts.map((post) => <li key={post.id}>
              <Link to={`/posts/${post.id}`} title={post.title}>
                {Number(post.is_notice) > 0 && <span className="portal-row-tag">공지</span>}
                <span className="portal-row-title">{post.title}</span>
                <time dateTime={post.created_at}>{shortDate(post.created_at)}</time>
                <FiChevronRight aria-hidden="true" />
              </Link>
            </li>)}</ul>}
      </section>
    </div>
    {errors.popups && <p className="portal-load-error" role="status">팝업 공지를 불러오지 못했습니다.</p>}
    {popup && <WorkspaceDialog key={popup.id} title={popup.title} onClose={closePopup}>
      <p className="portal-popup-content">{popup.content}</p>
      {popup.link_url && safeLink(popup.link_url) && <a className="ws-button" href={safeLink(popup.link_url)} target="_blank" rel="noreferrer">자세히 보기<FiExternalLink /></a>}
      <div className="ws-dialog-actions">
        <label className="ws-dialog-check"><input type="checkbox" checked={hideToday} onChange={(event) => setHideToday(event.target.checked)} />오늘 보지 않기</label>
        <button type="button" className="ws-button" onClick={closePopup}>닫기</button>
      </div>
    </WorkspaceDialog>}
  </>;
}
