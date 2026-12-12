/** REST client (same origin; the session lives in an HttpOnly cookie). */
export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

const TOKEN_KEY = 'gn-token'
/** JWT for signed-in accounts (guests have none and are identified by their cookie). */
export const authToken = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY) } catch { return null } },
  set: (t) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY) } catch { /* private mode */ } },
}

export async function api(path, init = {}) {
  const token = authToken.get()
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status)
  return data
}

const post = (path, body) => api(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })

export const Api = {
  session: () => post('/api/session'),
  updateMe: (body) => api('/api/me', { method: 'PATCH', body: JSON.stringify(body) }),
  register: (body) => post('/api/auth/register', body),
  login: (body) => post('/api/auth/login', body),
  logout: () => post('/api/auth/logout'),
  getPrefs: () => api('/api/me/preferences'),
  putPrefs: (preferences) => api('/api/me/preferences', { method: 'PUT', body: JSON.stringify({ preferences }) }),
  stats: () => api('/api/me/stats'),
  soloResult: (body) => post('/api/me/solo-result', body),
  myRooms: () => api('/api/rooms/mine'),
  roomPreview: (code) => api(`/api/rooms/${encodeURIComponent(code)}`),
}
