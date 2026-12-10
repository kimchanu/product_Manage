import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { jwtDecode } from 'jwt-decode';
import PersonalPortal from './PersonalPortal';

jest.mock('jwt-decode', () => ({ jwtDecode: jest.fn() }));
jest.mock('react-router-dom', () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock('../Statistics/InventorySummary', () => ({ defaultSite }) => <section data-budget-site={defaultSite}>예산 현황</section>);

let container;
let root;
let posts;
let popups;
let failBoard;
const originalFetch = global.fetch;
const render = async (props = {}) => act(async () => root.render(<PersonalPortal {...props} />));

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  posts = [{ id: 9, title: '자재 등록 공지', is_notice: 1, created_at: '2026-11-16T09:00:00' }];
  popups = [];
  failBoard = false;
  jwtDecode.mockReturnValue({ user_id: 7, business_location: 'GK', department: '기전' });
  localStorage.setItem('authToken', 'test-token');
  HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); });
  HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); });
  global.fetch = jest.fn(async (url) => ({
    ok: !(failBoard && url.includes('/api/posts')),
    json: async () => url.includes('/api/posts') ? { posts } : { popups },
  }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
  global.fetch = originalFetch;
  jest.clearAllMocks();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('primary workflows are first and link to existing routes', async () => {
  await render();
  const links = [...container.querySelectorAll('[aria-label="주요 업무"] a')];
  expect(links.map(a => [a.textContent, a.getAttribute('href')])).toEqual([
    ['대시보드', '/dashboard'], ['입고 등록', '/upload'],
    ['출고 등록', '/Mat_output_page'], ['자재목록', '/Mat_list_page'],
  ]);
  expect(container.querySelector('.portal-home').firstElementChild.className).toBe('portal-workspace');
  expect([...container.querySelectorAll('[aria-label="관련 업무"] a')].map(a => a.getAttribute('href')))
    .toEqual(['/statement-approvals', '/Statement_page', '/funding']);
});

test('removed widgets and requests are gone without deleting saved tasks', async () => {
  localStorage.setItem('portal-tasks:7', '[{"text":"보관할 할 일"}]');
  await render();
  expect(container.querySelector('aside')).toBeNull();
  ['내 정보', '달력', '할 일', '내 문서함', '내가 쓴 글'].forEach(label => expect(container.textContent).not.toContain(label));
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([
    expect.stringContaining('/api/posts?limit=5'), expect.stringContaining('/api/admin/popups/active'),
  ]);
  expect(localStorage.getItem('portal-tasks:7')).toContain('보관할 할 일');
});

test('budget summary follows the displayed business location', async () => {
  await render();
  expect(container.querySelector('[data-budget-site]').dataset.budgetSite).toBe('GK사업소');
  await render({ businessLocation: 'CM' });
  expect(container.querySelector('[data-budget-site]').dataset.budgetSite).toBe('천마사업소');
});

test('recent board is limited to five posts and preserves notice and detail links', async () => {
  posts = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, title: `게시글 ${i + 1}`, is_notice: i === 0 ? 1 : 0 }));
  await render();
  expect(container.querySelectorAll('.portal-rows li')).toHaveLength(5);
  expect(container.querySelector('.portal-rows a').getAttribute('href')).toBe('/posts/1');
  expect(container.querySelectorAll('.portal-row-tag')).toHaveLength(1);
});

test('failed board requests can be retried without hiding navigation', async () => {
  failBoard = true;
  await render();
  expect(container.textContent).toContain('게시글을 불러오지 못했습니다.');
  expect(container.querySelectorAll('.portal-primary-links a')).toHaveLength(4);
  failBoard = false;
  await act(async () => container.querySelector('.portal-board button').click());
  expect(container.textContent).toContain('자재 등록 공지');
  expect(container.querySelector('.portal-board button')).toBeNull();
});

test('popups still support hide-today and reject unsafe links', async () => {
  popups = [{ id: 2, title: '운영 공지', content: '점검 예정', updated_at: 'v1', link_url: 'javascript:alert(1)' }];
  await render();
  expect(container.querySelector('dialog')).not.toBeNull();
  expect(container.querySelector('dialog a')).toBeNull();
  await act(async () => container.querySelector('dialog input').click());
  await act(async () => container.querySelector('dialog [aria-label="닫기"]').click());
  expect(container.querySelector('dialog')).toBeNull();
  expect(Number(localStorage.getItem('popup:7:2:v1'))).toBeGreaterThan(Date.now());
});

test('dismissed popups stay hidden and empty board has a clear state', async () => {
  posts = [];
  popups = [{ id: 2, title: '운영 공지', updated_at: 'v1' }];
  localStorage.setItem('popup:7:2:v1', String(Date.now() + 60000));
  await render();
  expect(container.querySelector('dialog')).toBeNull();
  expect(container.textContent).toContain('등록된 게시글이 없습니다.');
});

test('pending requests are aborted on unmount', async () => {
  global.fetch.mockImplementation(() => new Promise(() => {}));
  await render();
  expect(container.textContent).toContain('게시글을 불러오는 중...');
  const signals = global.fetch.mock.calls.map(([, options]) => options.signal);
  await act(async () => root.render(null));
  expect(signals.every(signal => signal.aborted)).toBe(true);
});
