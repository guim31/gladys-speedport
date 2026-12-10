// -----------------------------------------------------------------------------
// A client of the Speedport web interface (Speedport Smart 3, Smart 4 and
// their variants), as its own JavaScript speaks to the box:
//
//   - data/Status.json is public: read without login, with the fixed key;
//   - a session starts with two POSTs on data/Login.json: `getChallenge=1`
//     (fixed key) gives the challenge, then `password=SHA-256(challenge:pw)`
//     encrypted with the challenge itself, which stays the key of the session
//     (cookie set by the box);
//   - a protected file is read with the token of its page (`_httoken` in the
//     HTML of the page, sent back as `?_tn=`), a command is posted with it
//     (`httoken=` in the encrypted form);
//   - `logout=byby` ends the session.
//
// The box allows a single web session: the client logs in for each reading of
// the device list or each command and logs out right after, so the web
// interface stays free for the user. A session held by someone else
// (login_other) is the BUSY error, never forced.
//
// The network goes through the `request` seam (src/speedport/http.js in
// production, an in-memory box in the tests).
// (Protocol: Andre0512/speedport-api, hacki11/ioBroker.speedport.)
// -----------------------------------------------------------------------------

import { DEFAULT_KEY, decode, encrypt, formBody, keyBytes, loginProof } from './codec.js';
import { ERROR_KINDS, SpeedportError, networkError } from './errors.js';
import { httpRequest } from './http.js';

export const PATHS = Object.freeze({
  LOGIN_PAGE: 'html/login/index.html',
  LOGIN: 'data/Login.json',
  STATUS: 'data/Status.json',
  DEVICES: 'data/DeviceList.json',
  DEVICES_PAGE: 'html/content/network/devices.html',
  MODULES: 'data/Modules.json',
  WLAN_BASIC: 'data/WLANBasic.json',
  OVERVIEW_PAGE: 'html/content/overview/index.html',
  REBOOT: 'data/Reboot.json',
  REBOOT_PAGE: 'html/content/config/restart.html',
});

// How each Wi-Fi network is switched, as speedport-api does it: the file the
// order is posted to, its field, and the page that gives the token.
export const WIFI_COMMANDS = Object.freeze({
  main: Object.freeze({
    path: 'data/Modules.json',
    field: 'use_wlan',
    page: 'html/content/network/wlan_basic.html',
  }),
  guest: Object.freeze({
    path: 'data/WLANBasic.json',
    field: 'wlan_guest_active',
    page: 'html/content/network/wlan_guest.html',
  }),
});

const HTTOKEN = /_?httoken\s*=\s*["']?(\d+)["']?/;
// The password field of the login form: the pages of a session link to the
// login page too (menu, end-of-session redirect), so its address is no marker.
const LOGIN_FORM = 'id="router_password"';
const LOGIN_REDIRECTS = ['login/index.html', 'login_index_html'];

/** The session ended on the side of the box (timeout, another login). */
class SessionExpired extends Error {}

const looksLikeLoginPage = (response) => {
  if (response.status >= 300 && response.status < 400) {
    return LOGIN_REDIRECTS.some((marker) =>
      String(response.headers?.location ?? '').includes(marker),
    );
  }
  // An undecryptable body stays the safety net of the callers.
  return response.body.includes(LOGIN_FORM);
};

const positive = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

/** login_locked / login_other: the box refuses any login for now. */
function checkLoginGate(doc) {
  const locked = doc.login_locked;
  const seconds = positive(locked);
  if (seconds !== null || locked === true || locked === 'true') {
    throw new SpeedportError(ERROR_KINDS.LOCKED, 'Login locked by the box after failed logins', {
      retryAfterSeconds: seconds,
    });
  }
  // The real name of this field is not known for sure: the login page shows
  // `login_other_ip`, 0.0.0.0 when nobody else is logged in.
  const other = String(doc.login_other ?? doc.login_other_ip ?? '')
    .trim()
    .toLowerCase();
  if (other && !['0', 'false', 'none', 'null', '0.0.0.0', '::'].includes(other)) {
    throw new SpeedportError(ERROR_KINDS.BUSY, 'Another web session is open on the box');
  }
}

const accepted = (doc) =>
  ['ok', 'success', '1', 'true'].includes(
    String(doc?.status ?? '')
      .trim()
      .toLowerCase(),
  );

export class SpeedportClient {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number|null} [options.port]
   * @param {boolean} [options.secure]
   * @param {string} [options.password]
   * @param {Function} [options.request] network seam (src/speedport/http.js)
   * @param {number} [options.timeoutMs]
   */
  constructor({ host, port = null, secure = false, password = '', request, timeoutMs = 15_000 }) {
    const hostPart = host.includes(':') ? `[${host}]` : host;
    this.base = `${secure ? 'https' : 'http'}://${hostPart}${port ? `:${port}` : ''}`;
    this.password = password;
    this.request = request ?? httpRequest;
    this.timeoutMs = timeoutMs;
    /** The challenge of the session: its key. Never logged. */
    this.sessionKey = null;
    this.cookies = new Map();
    /** false once the box answered Status.json in plain JSON: its forms are plain too. */
    this.encrypted = true;
  }

  // --- HTTP ---------------------------------------------------------------------

  async send(method, path, { body, referer, query, timeoutMs = this.timeoutMs } = {}) {
    const url = new URL(`${this.base}/${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, value);
    }
    const headers = {};
    if (this.cookies.size > 0) {
      headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    }
    if (referer) {
      headers.referer = `${this.base}/${referer}`;
    }
    let response;
    try {
      response = await this.request(url.toString(), { method, body, headers, timeoutMs });
    } catch (err) {
      throw networkError(err, `${method} /${path}`);
    }
    const setCookie = response.headers?.['set-cookie'];
    for (const line of Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : []) {
      const [pair] = String(line).split(';');
      const at = pair.indexOf('=');
      if (at > 0) {
        this.cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
      }
    }
    return { ...response, body: typeof response.body === 'string' ? response.body : '' };
  }

  form(fields, key) {
    const body = formBody(fields);
    return this.encrypted ? encrypt(body, key) : body;
  }

  /** The `_httoken` of a page, or null when the page has none. */
  async pageToken(page) {
    const response = await this.send('GET', page);
    if (this.sessionKey && looksLikeLoginPage(response) && page !== PATHS.LOGIN_PAGE) {
      throw new SessionExpired();
    }
    return response.body.match(HTTOKEN)?.[1] ?? null;
  }

  // --- Public status --------------------------------------------------------------

  /** data/Status.json, flattened. */
  async status() {
    const response = await this.send('GET', PATHS.STATUS);
    if (response.status !== 200) {
      throw new SpeedportError(
        ERROR_KINDS.NOT_SPEEDPORT,
        `GET /${PATHS.STATUS}: HTTP ${response.status}`,
      );
    }
    const doc = decode(response.body, [DEFAULT_KEY]);
    if (!doc || Array.isArray(doc)) {
      throw new SpeedportError(
        ERROR_KINDS.NOT_SPEEDPORT,
        `GET /${PATHS.STATUS}: not a Speedport answer`,
      );
    }
    this.encrypted = !response.body.trim().startsWith('[') && !response.body.trim().startsWith('{');
    return doc;
  }

  // --- Session -----------------------------------------------------------------------

  async login() {
    if (!this.password) {
      throw new SpeedportError(ERROR_KINDS.AUTH, 'No password configured');
    }
    this.sessionKey = null;
    this.cookies.clear();
    const token = await this.pageToken(PATHS.LOGIN_PAGE).catch((err) => {
      if (err instanceof SpeedportError && err.kind === ERROR_KINDS.UNREACHABLE) {
        throw err;
      }
      return null;
    });
    const withToken = (fields) => (token ? { ...fields, httoken: token } : fields);

    const first = await this.send('POST', PATHS.LOGIN, {
      body: this.form(withToken({ getChallenge: '1' }), DEFAULT_KEY),
    });
    const challengeDoc = decode(first.body, [DEFAULT_KEY]);
    if (!challengeDoc) {
      throw new SpeedportError(
        ERROR_KINDS.NOT_SPEEDPORT,
        `POST /${PATHS.LOGIN}: HTTP ${first.status}, no challenge`,
      );
    }
    checkLoginGate(challengeDoc);
    const challenge = String(challengeDoc.challenge ?? '').trim();
    if (!keyBytes(challenge)) {
      throw new SpeedportError(ERROR_KINDS.PROTOCOL, 'The box gave no usable login challenge');
    }

    const second = await this.send('POST', PATHS.LOGIN, {
      body: this.form(
        withToken({ password: loginProof(challenge, this.password), showpw: '0' }),
        challenge,
      ),
    });
    const result = decode(second.body, [challenge, DEFAULT_KEY]);
    if (!result) {
      // The password left: the caller must not send it again at once.
      throw new SpeedportError(
        ERROR_KINDS.PROTOCOL,
        `POST /${PATHS.LOGIN}: HTTP ${second.status}, unreadable answer`,
        { afterPassword: true },
      );
    }
    checkLoginGate(result);
    if (
      String(result.login ?? '')
        .trim()
        .toLowerCase() !== 'success'
    ) {
      this.cookies.clear();
      throw new SpeedportError(ERROR_KINDS.AUTH, 'Password refused by the box');
    }
    this.sessionKey = challenge;
  }

  /** End the session, if any. Never throws. */
  async logout() {
    const key = this.sessionKey;
    if (!key) {
      return;
    }
    try {
      const token = await this.pageToken(PATHS.OVERVIEW_PAGE).catch(() => null);
      await this.send('POST', PATHS.LOGIN, {
        body: this.form(token ? { logout: 'byby', httoken: token } : { logout: 'byby' }, key),
        referer: PATHS.OVERVIEW_PAGE,
        timeoutMs: Math.min(this.timeoutMs, 5000),
      });
    } catch {
      // The session times out on its own on the box.
    } finally {
      this.sessionKey = null;
      this.cookies.clear();
    }
  }

  /**
   * Run `fn` in a session: log in, run, log out. A session that ended on the
   * box during `fn` is opened again once.
   */
  async inSession(fn, { logout = true } = {}) {
    try {
      for (let attempt = 0; ; attempt += 1) {
        if (!this.sessionKey) {
          await this.login();
        }
        try {
          return await fn();
        } catch (err) {
          if (!(err instanceof SessionExpired) || attempt > 0) {
            throw err instanceof SessionExpired
              ? new SpeedportError(ERROR_KINDS.PROTOCOL, 'The box ended the session at once')
              : err;
          }
          this.sessionKey = null;
          this.cookies.clear();
        }
      }
    } finally {
      if (logout) {
        await this.logout();
      }
    }
  }

  /** GET a protected file with the token of its page. */
  async readProtected(path, page) {
    const token = await this.pageToken(page);
    const response = await this.send('GET', path, {
      referer: page,
      query: token ? { _tn: token } : undefined,
    });
    if (looksLikeLoginPage(response)) {
      throw new SessionExpired();
    }
    const doc = decode(response.body, [this.sessionKey, DEFAULT_KEY]);
    if (!doc) {
      // A body encrypted with another key: the session is no longer ours.
      throw new SessionExpired();
    }
    return doc;
  }

  /** POST a command with the token of its page; the box must answer status ok. */
  async command(path, fields, page, { timeoutMs, anyAnswer = false } = {}) {
    const token = await this.pageToken(page);
    let response;
    try {
      response = await this.send('POST', path, {
        body: this.form(token ? { ...fields, httoken: token } : fields, this.sessionKey),
        referer: page,
        timeoutMs,
      });
    } catch (err) {
      // The order itself left: the caller may read a hang-up as done (reboot).
      err.phase = 'command';
      throw err;
    }
    if (looksLikeLoginPage(response)) {
      throw new SessionExpired();
    }
    const doc = decode(response.body, [this.sessionKey, DEFAULT_KEY]);
    if (!doc) {
      if (anyAnswer && response.status === 200) {
        // The box answered the order (a reboot): never send it twice.
        return { status: 'ok' };
      }
      throw new SessionExpired();
    }
    if (!accepted(doc)) {
      throw new SpeedportError(
        ERROR_KINDS.PROTOCOL,
        `POST /${path}: refused by the box (status ${String(doc.status ?? 'none').slice(0, 20)})`,
      );
    }
    return doc;
  }

  // --- What the integration does --------------------------------------------------------

  /** data/DeviceList.json, flattened (one session). */
  deviceList() {
    return this.inSession(() => this.readProtected(PATHS.DEVICES, PATHS.DEVICES_PAGE));
  }

  /**
   * Switch a Wi-Fi network on or off (one session).
   * @param {'main'|'guest'} network
   * @param {boolean} enabled
   */
  setWifi(network, enabled) {
    const target = WIFI_COMMANDS[network];
    if (!target) {
      throw new Error(`Unknown Wi-Fi network ${network}`);
    }
    return this.inSession(() =>
      this.command(target.path, { [target.field]: enabled ? '1' : '0' }, target.page),
    );
  }

  /** Restart the box. It may hang up before answering: the caller decides. */
  reboot({ timeoutMs } = {}) {
    // No logout: the session dies with the reboot.
    return this.inSession(
      async () => {
        try {
          return await this.command(PATHS.REBOOT, { reboot_device: 'true' }, PATHS.REBOOT_PAGE, {
            timeoutMs,
            anyAnswer: true,
          });
        } finally {
          this.sessionKey = null;
          this.cookies.clear();
        }
      },
      { logout: false },
    );
  }
}
