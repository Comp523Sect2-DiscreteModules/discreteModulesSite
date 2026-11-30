import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { api, browser } from './api.js';

function mockFetch(response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const ok = (body) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('api request headers', () => {
  // FU-01
  it('sends JSON and no identity: the server decides who you are', async () => {
    const fetchMock = mockFetch(ok([]));

    await api.getModules();

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/modules');
    expect(options.headers['Content-Type']).toBe('application/json');
    expect(options.headers).not.toHaveProperty('x-user-role');
  });

  it('ignores any role left in storage by the old mock login', async () => {
    localStorage.setItem(
      'dmra_mock_user',
      JSON.stringify({ name: 'Jo', role: 'admin' }),
    );
    const fetchMock = mockFetch(ok([]));

    await api.getModules();

    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty(
      'x-user-role',
    );
  });

  it('sends the dev Onyen header only when one is stored (dev builds)', async () => {
    localStorage.setItem('dmra_dev_onyen', 'someone');
    const fetchMock = mockFetch(ok([]));

    await api.getModules();

    expect(fetchMock.mock.calls[0][1].headers['x-dev-onyen']).toBe('someone');
  });

  it('sends PUT requests with a JSON body', async () => {
    const fetchMock = mockFetch(ok({ id: 2 }));

    await api.updateModule(2, { title: 'T' });

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/modules/2');
    expect(options.method).toBe('PUT');
    expect(options.body).toBe('{"title":"T"}');
  });
});

describe('api endpoints', () => {
  it.each([
    ['getMe', [], 'GET', '/api/auth/me'],
    ['getUsers', [], 'GET', '/api/users'],
    ['addUser', [{ onyen: 'x', role: 'admin' }], 'POST', '/api/users'],
    ['updateUser', [4, { role: 'admin' }], 'PATCH', '/api/users/4'],
  ])('%s calls %s %s', async (name, args, method, url) => {
    const fetchMock = mockFetch(ok({}));

    await api[name](...args);

    const [calledUrl, options] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe(url);
    expect(options.method ?? 'GET').toBe(method);
  });
});

describe('api error handling', () => {
  // FU-02
  it('throws the message from the response body, with the status', async () => {
    mockFetch({
      ok: false,
      status: 400,
      json: async () => ({ error: 'slug and title are required.' }),
    });

    const error = await api.createModule({}).catch((e) => e);

    expect(error.message).toBe('slug and title are required.');
    expect(error.status).toBe(400);
  });

  it('falls back to "Request failed: <status>" when the body is not JSON', async () => {
    mockFetch({
      ok: false,
      status: 500,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    });

    await expect(api.getModule(1)).rejects.toThrow('Request failed: 500');
  });
});

describe('an expired UNC session', () => {
  // When the Shibboleth session lapses, the proxy redirects API calls to the
  // UNC login page, which fetch() surfaces as a network error.
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed')));
    vi.spyOn(browser, 'reload').mockImplementation(() => {});
  });

  it('reloads the page so the person is sent to sign in again', async () => {
    const pending = api.getModules();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(browser.reload).toHaveBeenCalledTimes(1);
    // The abandoned request never settles, so callers don't flash an error.
    const settled = vi.fn();
    pending.then(settled, settled);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).not.toHaveBeenCalled();
  });

  it('does not reload-loop: a second failure right away is reported instead', async () => {
    api.getModules(); // starts the first reload
    await new Promise((resolve) => setTimeout(resolve, 0));

    await expect(api.getModules()).rejects.toThrow(/Couldn't reach the server/);
    expect(browser.reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload while the browser is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    await expect(api.getModules()).rejects.toThrow(/Couldn't reach the server/);
    expect(browser.reload).not.toHaveBeenCalled();
  });
});
