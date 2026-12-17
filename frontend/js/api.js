// Separated API service layer for Board Game Night Planner.
// Keeps all HTTP requests, JWT handling, and error normalization out of UI components.

export const API_BASE = '/api';
const TOKEN_KEY = 'bgn_auth_token';

class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function request(path, options = {}) {
  const token = getToken();
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new ApiError('Could not reach the API. Is the backend running?', 0);
  }

  if (res.status === 204) return null;

  let body = null;
  const text = await res.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!res.ok) {
    const message = body?.error || body?.message || `Request failed (${res.status})`;
    throw new ApiError(message, res.status, body?.details);
  }

  return body;
}

function toQuery(params) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') {
      q.set(key, String(value));
    }
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

export async function checkHealth() {
  const res = await fetch(`${API_BASE.replace(/\/api$/, '')}/health`);
  if (!res.ok) throw new ApiError('API reported unhealthy', res.status);
  return res.json();
}

export const AuthApi = {
  signup: (data) => request('/auth/signup', { method: 'POST', body: JSON.stringify(data) }),
  login: (data) => request('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),
  updateMe: (data) => request('/auth/me', { method: 'PATCH', body: JSON.stringify(data) }),
};

export const GamesApi = {
  list: (filters) => request(`/games${toQuery(filters)}`),
  get: (id) => request(`/games/${id}`),
  create: (data) => request('/games', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) => request(`/games/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id) => request(`/games/${id}`, { method: 'DELETE' }),
};

export const SessionsApi = {
  list: (filters) => request(`/sessions${toQuery(filters)}`),
  get: (id) => request(`/sessions/${id}`),
  create: (data) => request('/sessions', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) => request(`/sessions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id) => request(`/sessions/${id}`, { method: 'DELETE' }),
  listRsvps: (id) => request(`/sessions/${id}/rsvps`),
  setRsvp: (id, status) => request(`/sessions/${id}/rsvp`, { method: 'POST', body: JSON.stringify({ status }) }),
  removeRsvp: (id) => request(`/sessions/${id}/rsvp`, { method: 'DELETE' }),
};

export { ApiError };
