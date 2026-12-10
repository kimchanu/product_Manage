export function apiFetch(url, options = {}) {
  const token = localStorage.getItem('authToken');
  return fetch(url, { ...options, headers: { ...options.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
}
