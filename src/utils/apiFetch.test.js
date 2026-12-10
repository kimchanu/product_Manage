import { apiFetch } from './apiFetch';
afterEach(() => localStorage.clear());
test('uses the current login token for GET and edit requests without losing headers', () => {
  global.fetch = jest.fn(); localStorage.setItem('authToken', 'first');
  apiFetch('/api/budget');
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer first');
  localStorage.setItem('authToken', 'second');
  apiFetch('/api/materials/input/m1/1', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: '{}', headers: { Authorization: 'Bearer second', 'Content-Type': 'application/json' } });
});
