// -----------------------------------------------------------------------------
// An in-memory Speedport for the tests: its web interface as the JavaScript of
// the box and the libraries that drive it show it (Andre0512/speedport-api,
// hacki11/ioBroker.speedport), with the real encryption of
// src/speedport/codec.js:
//
//   - data/Status.json, public, encrypted with the fixed key (or plain JSON);
//   - data/Login.json: `getChallenge=1` (fixed key) gives a new challenge,
//     `password=SHA-256(challenge:pw)` encrypted with that challenge opens the
//     session (cookie), a wrong password counts towards the lock
//     (login_locked), a second session is refused while one is open
//     (login_other), `logout=byby` ends it;
//   - the pages give their `_httoken`, a protected file asks for it in `_tn`,
//     a command in its encrypted form; without a session, the login page;
//   - data/DeviceList.json, data/Modules.json (Wi-Fi), data/Reboot.json.
//
// `createNetwork({ host: box })` gives the `request` seam of
// src/speedport/http.js, with the socket errors a real network raises.
// -----------------------------------------------------------------------------

import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DEFAULT_KEY, decrypt, encrypt, loginProof } from '../../src/speedport/codec.js';

export const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/speedport/${name}.json`, import.meta.url), 'utf8'));

const COOKIE = 'SessionID_R3';
const LOGIN_PAGE =
  '<html><head><script>var _httoken = 0;</script></head><body><input type="password" id="router_password"></body></html>';
const page = (token) =>
  `<html><head><script type="text/javascript">var _httoken = ${token};</script></head><body></body></html>`;

const entry = (vartype, varid, varvalue) => ({ vartype, varid, varvalue });

const COMMAND_FIELDS = {
  'data/Modules.json': ['use_wlan'],
  'data/WLANBasic.json': ['wlan_guest_active'],
  'data/Reboot.json': [],
};

export class FakeSpeedport {
  /**
   * @param {object} [options]
   * @param {string} [options.status] a status fixture
   * @param {string} [options.devices] a device-list fixture
   * @param {string} [options.password]
   * @param {number} [options.lockAfter] failed logins before login_locked
   * @param {boolean} [options.plain] serve Status.json in plain JSON
   */
  constructor({
    status = 'status-smart4',
    devices = 'devicelist-smart3-lists',
    password = 'device-pw',
    lockAfter = 3,
    plain = false,
  } = {}) {
    this.status = fixture(status);
    this.devices = fixture(devices);
    this.password = password;
    this.lockAfter = lockAfter;
    this.plain = plain;
    this.offline = false;
    this.hangUpOnReboot = false;
    /** Someone is logged in the web interface: login_other. */
    this.webSession = false;
    this.failedLogins = 0;
    this.lockedSeconds = 0;
    this.pending = null;
    /** The open session: { key, cookie }. */
    this.session = null;
    this.token = 1000;
    this.reboots = 0;
    this.logins = { ok: 0, failed: 0 };
    this.logouts = 0;
    this.commands = [];
    /** Every request: { method, path }. */
    this.calls = [];
  }

  // --- State of the box (test controls) --------------------------------------------

  get(varid) {
    return this.status.find((item) => item.varid === varid)?.varvalue;
  }

  set(varid, value) {
    const item = this.status.find((it) => it.varid === varid);
    if (value === undefined) {
      this.status = this.status.filter((it) => it.varid !== varid);
    } else if (item) {
      item.varvalue = value;
    } else {
      this.status.push(entry('value', varid, value));
    }
  }

  setInternet(online) {
    this.set('onlinestatus', online ? 'online' : 'offline');
    this.set('dsl_link_status', online ? 'online' : 'offline');
  }

  /** Connected or not, a device of the list (MAC as in the fixture: AA-BB-…). */
  setConnected(mac, connected) {
    for (const list of this.devices) {
      if (!Array.isArray(list.varvalue)) {
        continue;
      }
      const fields = Object.fromEntries(list.varvalue.map((it) => [it.varid, it]));
      if (fields.mdevice_mac?.varvalue.toLowerCase() === mac.toLowerCase().replace(/:/g, '-')) {
        fields.mdevice_connected.varvalue = connected ? '1' : '0';
        return;
      }
    }
    throw new Error(`No device ${mac} in the fixture`);
  }

  expireSession() {
    this.session = null;
  }

  // --- HTTP ---------------------------------------------------------------------------

  respond(status, body, headers = {}) {
    return { status, headers: { 'content-type': 'text/html', ...headers }, body };
  }

  cookieOf(headers) {
    const match = String(headers?.cookie ?? '').match(new RegExp(`${COOKIE}=([0-9a-f]+)`));
    return match?.[1] ?? null;
  }

  hasSession(headers) {
    return Boolean(this.session && this.cookieOf(headers) === this.session.cookie);
  }

  async handle(url, { method = 'GET', body, headers = {} } = {}) {
    const target = new URL(url);
    const path = target.pathname.replace(/^\/+/, '');
    this.calls.push({ method, path });
    if (this.offline) {
      const error = new Error('connect ECONNREFUSED');
      error.code = 'ECONNREFUSED';
      throw error;
    }
    if (method === 'GET' && path === 'data/Status.json') {
      const json = JSON.stringify(this.status);
      return this.respond(200, this.plain ? json : encrypt(json, DEFAULT_KEY));
    }
    if (method === 'GET' && path === 'html/login/index.html') {
      return this.respond(200, page(this.token));
    }
    if (method === 'GET' && path.startsWith('html/')) {
      if (!this.hasSession(headers)) {
        return this.respond(302, '', { location: '/html/login/index.html' });
      }
      this.token += 1;
      return this.respond(200, page(this.token));
    }
    if (method === 'GET' && path === 'data/DeviceList.json') {
      if (!this.hasSession(headers) || target.searchParams.get('_tn') !== String(this.token)) {
        return this.respond(200, LOGIN_PAGE);
      }
      return this.respond(200, encrypt(JSON.stringify(this.devices), this.session.key));
    }
    if (method === 'POST' && path === 'data/Login.json') {
      return this.login(String(body ?? ''), headers);
    }
    if (method === 'POST' && Object.keys(COMMAND_FIELDS).includes(path)) {
      return this.command(path, String(body ?? ''), headers);
    }
    return this.respond(404, 'Not Found');
  }

  answer(items, key) {
    return this.respond(200, encrypt(JSON.stringify(items), key), {
      'content-type': 'application/json',
    });
  }

  form(text, key) {
    const plain = this.plain ? text : decrypt(text, key);
    return plain === null ? null : Object.fromEntries(new URLSearchParams(plain));
  }

  login(body, headers) {
    const ok = entry('status', 'status', 'ok');
    const publicForm = this.form(body, DEFAULT_KEY);
    if (publicForm?.getChallenge === '1') {
      const items = [ok];
      if (this.lockedSeconds > 0) {
        items.push(entry('value', 'login_locked', String(this.lockedSeconds)));
      } else if (this.webSession) {
        items.push(entry('value', 'login_other', '192.0.2.50'));
      } else {
        this.pending = randomBytes(32).toString('hex').toUpperCase();
        items.push(entry('value', 'challenge', this.pending));
      }
      return this.answer(items, DEFAULT_KEY);
    }
    if (this.session && this.hasSession(headers)) {
      const form = this.form(body, this.session.key);
      if (form?.logout === 'byby') {
        this.session = null;
        this.logouts += 1;
        return this.answer([ok, entry('status', 'logout', 'byby')], DEFAULT_KEY);
      }
    }
    const form = this.pending ? this.form(body, this.pending) : null;
    if (!form?.password) {
      return this.answer([entry('status', 'status', 'error')], DEFAULT_KEY);
    }
    if (form.httoken !== undefined && form.httoken !== String(this.token)) {
      return this.answer([entry('status', 'status', 'error')], DEFAULT_KEY);
    }
    const challenge = this.pending;
    this.pending = null;
    if (form.password !== loginProof(challenge, this.password)) {
      this.logins.failed += 1;
      this.failedLogins += 1;
      if (this.failedLogins >= this.lockAfter) {
        this.lockedSeconds = 120;
      }
      return this.answer([ok, entry('status', 'login', 'failed')], DEFAULT_KEY);
    }
    this.failedLogins = 0;
    this.logins.ok += 1;
    const cookie = randomBytes(8).toString('hex');
    this.session = { key: challenge, cookie };
    // The real box answers the login with the fixed key (captures-smart3.json).
    return {
      ...this.answer([ok, entry('status', 'login', 'success')], DEFAULT_KEY),
      headers: { 'set-cookie': [`${COOKIE}=${cookie}; path=/; HttpOnly`] },
    };
  }

  command(path, body, headers) {
    if (!this.hasSession(headers)) {
      return this.respond(302, '', { location: '/html/login/index.html' });
    }
    const form = this.form(body, this.session.key);
    if (!form || form.httoken !== String(this.token)) {
      return this.answer([entry('status', 'status', 'error')], this.session.key);
    }
    this.commands.push({ path, form });
    if (path === 'data/Reboot.json') {
      if (form.reboot_device !== 'true') {
        return this.answer([entry('status', 'status', 'error')], this.session.key);
      }
      this.reboots += 1;
      this.session = null;
      if (this.hangUpOnReboot) {
        const error = new Error('socket hang up');
        error.code = 'ECONNRESET';
        throw error;
      }
      return this.answer([entry('status', 'status', 'ok')], DEFAULT_KEY);
    }
    // Each file takes its own field only (speedport-api): the main Wi-Fi on
    // Modules.json, the guest Wi-Fi on WLANBasic.json.
    for (const field of COMMAND_FIELDS[path]) {
      if (form[field] !== undefined) {
        this.set(field, form[field]);
      }
    }
    return this.answer([entry('status', 'status', 'ok')], this.session.key);
  }
}

/** The `request` seam: host → box, an unreachable host elsewhere. */
export function createNetwork(boxes) {
  return {
    boxes,
    async request(url, options) {
      const target = new URL(url);
      const box = boxes[target.hostname];
      if (!box) {
        const error = new Error('connect EHOSTUNREACH');
        error.code = 'EHOSTUNREACH';
        throw error;
      }
      return box.handle(url, options);
    },
  };
}
