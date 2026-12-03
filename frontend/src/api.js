// Who you are is decided by the server, never by this file: the UNC Shibboleth
// proxy signs people in, and the backend looks up their role. So requests
// carry no identity at all, only (in `npm run dev`) an optional dev Onyen.

const RELOAD_KEY = 'dmra_signin_reload_at';
const RELOAD_COOLDOWN_MS = 30_000;

// The one browser action this file takes, behind an object so tests can swap it.
export const browser = { reload: () => window.location.reload() };

// Local development has no Shibboleth, so the backend's AUTH_MODE=dev signs in
// as DEV_ONYEN. In the browser console, localStorage.setItem('dmra_dev_onyen',
// 'someone') switches account. This branch is compiled out of production builds.
function devHeaders() {
  if (!import.meta.env.DEV) return {};
  try {
    const onyen = localStorage.getItem('dmra_dev_onyen');
    return onyen ? { 'x-dev-onyen': onyen } : {};
  } catch {
    return {};
  }
}

// When the UNC login session expires, the proxy answers API calls with a
// redirect to sso.unc.edu, which the browser refuses to follow for fetch().
// That surfaces as a network error. Reloading the page goes through the proxy
// as a normal navigation and sends the person to sign in again. Returns true
// if a reload was started. A cooldown stops a real outage from reload-looping.
function reloadToSignIn() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_COOLDOWN_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  browser.reload();
  return true;
}

// Sends the request and returns the Response once it is known to be a success.
// Failures become an Error carrying the server's message and `status`.
async function send(path, options = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...devHeaders(),
        ...options.headers,
      },
    });
  } catch {
    // The page is about to reload, so never settle: callers shouldn't flash an
    // error for a request that is being abandoned.
    if (reloadToSignIn()) return new Promise(() => {});
    throw new Error(
      "Couldn't reach the server. Check your connection and try again.",
    );
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const error = new Error(body.error || `Request failed: ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return res;
}

async function request(path, options = {}) {
  const res = await send(path, options);
  return res.status === 204 ? null : res.json();
}

const json = (method, data) => ({ method, body: JSON.stringify(data) });

export const api = {
  getMe: () => request('/auth/me'),

  getModules: () => request('/modules'),
  getModule: (id) => request(`/modules/${id}`),
  createModule: (data) => request('/modules', json('POST', data)),
  updateModule: (id, data) => request(`/modules/${id}`, json('PUT', data)),
  deleteModule: (id) => request(`/modules/${id}`, { method: 'DELETE' }),
  deleteLesson: (id) => request(`/lessons/${id}`, { method: 'DELETE' }),
  reorderModules: (ids) => request('/modules/reorder', json('PUT', { ids })),
  updateLesson: (id, data) => request(`/lessons/${id}`, json('PUT', data)),
  createLesson: (data) => request('/lessons', json('POST', data)),
  // `sections` lists 'video', 'text' and 'documents' in the order students see them.
  reorderLessonSections: (id, sections) =>
    request(`/lessons/${id}/order`, json('PUT', { sections })),
  reorderAttachments: (lessonId, ids) =>
    request(`/lessons/${lessonId}/attachments/order`, json('PUT', { ids })),

  // Lesson documents. The file is sent as the raw request body (the name goes
  // in the URL), and PowerPoints are converted to PDF by the server.
  uploadAttachment: (lessonId, file) =>
    request(
      `/lessons/${lessonId}/attachments?name=${encodeURIComponent(file.name)}`,
      {
        method: 'POST',
        body: file,
        headers: { 'Content-Type': 'application/octet-stream' },
      },
    ),
  renameAttachment: (id, title) =>
    request(`/attachments/${id}`, json('PATCH', { title })),
  deleteAttachment: (id) => request(`/attachments/${id}`, { method: 'DELETE' }),
  // The PDF's bytes, ready for the viewer.
  getAttachmentFile: async (id) =>
    (await send(`/attachments/${id}/file`)).arrayBuffer(),

  // Super admin only.
  getUsers: () => request('/users'),
  addUser: (data) => request('/users', json('POST', data)),
  updateUser: (id, data) => request(`/users/${id}`, json('PATCH', data)),
  deleteUser: (id) => request(`/users/${id}`, { method: 'DELETE' }),
};
